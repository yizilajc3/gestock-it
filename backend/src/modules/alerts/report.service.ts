import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { consumptionByOrg, topArticles } from '../analytics/analytics.service';
import { localDate, resolvePeriod } from '../analytics/period';
import { configuredRecipients, emailLayout, emailTable, sendMail } from '../mail/mail.service';
import { notifyUsersWith } from '../notifications/notifications.service';
import { toPdf } from '../reports/export';
import { periodicReportSheets } from '../reports/periodic.sheets';
import { getSetting } from '../settings/settings.service';
import { stringList } from '../../utils/json';

export interface PeriodicReport {
  period: { from: string; to: string; days: number };
  totals: { quantity: number; movements: number };
  topArticles: { code: string; designation: string; unit: string; quantity: number; movements: number }[];
  departments: { name: string; quantity: number; movements: number }[];
  lowStock: StockLine[];
  outOfStock: StockLine[];
  recommendations: (StockLine & { consumedInPeriod: number; suggestedQuantity: number })[];
  generatedAt: string;
}
interface StockLine { articleId: string; code: string; designation: string; unit: string; available: number; minThreshold: number }

/**
 * Rapport de consommation sur les 15 jours écoulés (hier inclus) :
 * articles les plus sortis, quantités, départements, stock faible, ruptures et
 * recommandations de réapprovisionnement.
 *
 * Recommandation : commander de quoi revenir au double du seuil minimum, ou couvrir
 * 30 jours au rythme de consommation observé si c'est davantage.
 */
export async function buildReport(days = 15, now = new Date()): Promise<PeriodicReport> {
  const tz = String(await getSetting('app.timezone'));
  const yesterday = new Date(`${localDate(tz, now)}T12:00:00Z`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  const start = new Date(yesterday);
  start.setUTCDate(start.getUTCDate() - (days - 1));
  const period = resolvePeriod({ period: 'custom', from: start.toISOString().slice(0, 10), to: yesterday.toISOString().slice(0, 10) }, tz, now);

  const [top, departments, [totals], stock, consumed] = await Promise.all([
    topArticles(period, { limit: 10 }),
    consumptionByOrg(period, 'department', 20),
    prisma.$queryRaw<{ quantity: bigint | null; movements: bigint }[]>`
      SELECT COALESCE(SUM(i.quantity), 0) AS quantity, count(DISTINCT m.id) AS movements
        FROM stock_movements m JOIN stock_movement_items i ON i.movement_id = m.id
       WHERE m.type = 'SORTIE' AND m.status = 'VALIDE' AND m.movement_date BETWEEN ${period.from} AND ${period.to}`,
    prisma.$queryRaw<{ article_id: string; code: string; designation: string; unit_abbreviation: string; available_quantity: number; min_threshold: number }[]>`
      SELECT article_id, code, designation, unit_abbreviation, available_quantity, min_threshold
        FROM v_stock_state WHERE status = 'ACTIF' AND available_quantity <= min_threshold ORDER BY available_quantity, designation`,
    prisma.$queryRaw<{ article_id: string; quantity: bigint }[]>`
      SELECT i.article_id, SUM(i.quantity) AS quantity
        FROM stock_movements m JOIN stock_movement_items i ON i.movement_id = m.id
       WHERE m.type = 'SORTIE' AND m.status = 'VALIDE' AND m.movement_date BETWEEN ${period.from} AND ${period.to}
       GROUP BY i.article_id`,
  ]);

  const line = (s: (typeof stock)[number]): StockLine => ({
    articleId: s.article_id, code: s.code, designation: s.designation, unit: s.unit_abbreviation,
    available: s.available_quantity, minThreshold: s.min_threshold,
  });
  const consumedOf = new Map(consumed.map((c) => [c.article_id, Number(c.quantity)]));

  return {
    period: { from: period.fromDate, to: period.toDate, days: period.days },
    totals: { quantity: Number(totals.quantity ?? 0), movements: Number(totals.movements) },
    topArticles: top.map((t) => ({ code: t.code, designation: t.designation, unit: t.unit, quantity: t.quantity, movements: t.movements })),
    departments: departments.map((d) => ({ name: d.name, quantity: d.quantity, movements: d.movements })),
    lowStock: stock.filter((s) => s.available_quantity > 0).map(line),
    outOfStock: stock.filter((s) => s.available_quantity <= 0).map(line),
    recommendations: stock.map((s) => {
      const consumedInPeriod = consumedOf.get(s.article_id) ?? 0;
      const monthly = Math.ceil((consumedInPeriod / period.days) * 30);
      const target = Math.max(s.min_threshold * 2, monthly, 1);
      return { ...line(s), consumedInPeriod, suggestedQuantity: Math.max(target - s.available_quantity, 1) };
    }),
    generatedAt: new Date().toISOString(),
  };
}

/**
 * Génère et diffuse le rapport périodique (une seule fois par période : anti-doublon
 * sur la clé RAPPORT:<début>_<fin>). Renvoie le journal créé, ou celui qui existait déjà.
 */
export async function generatePeriodicReport(opts: { now?: Date; force?: boolean } = {}) {
  const rule = await prisma.alertRule.findUnique({ where: { type: 'RAPPORT_PERIODIQUE' } });
  if (rule?.enabled === false && !opts.force) return { created: false, reason: 'Règle désactivée', log: null };

  const days = Number((rule?.parameters as { periodDays?: number })?.periodDays ?? 15);
  const report = await buildReport(days, opts.now);
  const dedupKey = `RAPPORT:${report.period.from}_${report.period.to}`;
  const existing = await prisma.alertLog.findFirst({ where: { dedupKey } });
  if (existing) return { created: false, reason: 'Rapport déjà généré pour cette période', log: existing };

  const title = `Rapport de consommation du ${fr(report.period.from)} au ${fr(report.period.to)}`;
  const log = await prisma.alertLog.create({
    data: {
      ruleId: rule?.id, type: 'RAPPORT_PERIODIQUE', status: 'RESOLUE', resolvedAt: new Date(), dedupKey, title,
      message: `${report.totals.quantity} unités sorties (${report.totals.movements} bons), ${report.outOfStock.length} rupture(s), ${report.lowStock.length} article(s) en stock faible.`,
      payload: report as unknown as object,
    },
  });

  if (rule?.notifyInApp !== false) {
    await notifyUsersWith({ level: 'INFO', title, message: log.message, link: `/rapports/periodiques?id=${log.id}`, alertType: 'RAPPORT_PERIODIQUE' });
  }
  if (rule?.notifyEmail !== false) {
    const org = String(await getSetting('organization.name'));
    const to = await configuredRecipients(stringList(rule?.emailRecipients));
    // Le rapport complet est joint en PDF
    const pdf = await toPdf(periodicReportSheets(report));
    const result = await sendMail({
      to, subject: `[GESTOCK IT] ${title}`, html: emailLayout(title, reportHtml(report), org), text: reportText(report, title),
      attachments: [{ filename: `rapport-consommation-${report.period.from}-au-${report.period.to}.pdf`, content: pdf, contentType: 'application/pdf' }],
    });
    await prisma.alertLog.update({ where: { id: log.id }, data: result.sent ? { emailSentAt: new Date() } : { emailError: result.reason } });
  }
  return { created: true, reason: null, log };
}

const fr = (ymd: string) => ymd.split('-').reverse().join('/');

function reportHtml(r: PeriodicReport) {
  const section = (t: string) => `<h2 style="font-size:15px;margin:20px 0 4px;color:#1e3a8a">${t}</h2>`;
  return [
    `<p style="margin:0">${r.totals.quantity} unités sorties au total, ${r.totals.movements} bons de sortie.</p>`,
    section('Articles les plus sortis'),
    r.topArticles.length ? emailTable(['Code', 'Désignation', 'Quantité', 'Bons'], r.topArticles.map((a) => [a.code, a.designation, `${a.quantity} ${a.unit}`, a.movements])) : '<p>Aucune sortie.</p>',
    section('Départements concernés'),
    r.departments.length ? emailTable(['Département', 'Quantité', 'Bons'], r.departments.map((d) => [d.name, d.quantity, d.movements])) : '<p>Aucun.</p>',
    section(`Articles en rupture (${r.outOfStock.length})`),
    r.outOfStock.length ? emailTable(['Code', 'Désignation', 'Seuil minimum'], r.outOfStock.map((s) => [s.code, s.designation, s.minThreshold])) : '<p>Aucun.</p>',
    section(`Articles en stock faible (${r.lowStock.length})`),
    r.lowStock.length ? emailTable(['Code', 'Désignation', 'Disponible', 'Seuil minimum'], r.lowStock.map((s) => [s.code, s.designation, `${s.available} ${s.unit}`, s.minThreshold])) : '<p>Aucun.</p>',
    section('Recommandations de réapprovisionnement'),
    r.recommendations.length
      ? emailTable(['Code', 'Désignation', 'Disponible', 'Consommé (période)', 'Quantité conseillée'], r.recommendations.map((s) => [s.code, s.designation, s.available, s.consumedInPeriod, `${s.suggestedQuantity} ${s.unit}`]))
      : '<p>Aucun réapprovisionnement nécessaire.</p>',
    `<p><a href="${env.APP_URL}/rapports/periodiques" style="color:#1e3a8a">Consulter le rapport dans GESTOCK IT</a></p>`,
  ].join('');
}

function reportText(r: PeriodicReport, title: string) {
  return [
    title, '',
    `Sorties : ${r.totals.quantity} unités, ${r.totals.movements} bons.`,
    '', 'Articles les plus sortis :', ...r.topArticles.map((a) => `- ${a.code} ${a.designation} : ${a.quantity} ${a.unit} (${a.movements} bons)`),
    '', `Ruptures : ${r.outOfStock.map((s) => s.code).join(', ') || 'aucune'}`,
    `Stock faible : ${r.lowStock.map((s) => `${s.code} (${s.available})`).join(', ') || 'aucun'}`,
    '', 'Réapprovisionnement conseillé :', ...r.recommendations.map((s) => `- ${s.code} ${s.designation} : ${s.suggestedQuantity} ${s.unit}`),
  ].join('\n');
}
