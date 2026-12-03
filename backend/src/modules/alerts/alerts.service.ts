import { Prisma, type AlertRule, type AlertType, type Budget } from '@prisma/client';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { risingConsumption, risingParams } from '../analytics/analytics.service';
import { localDate, resolvePeriod } from '../analytics/period';
import { configuredRecipients, emailLayout, emailTable, sendMail } from '../mail/mail.service';
import { notifyUsersWith } from '../notifications/notifications.service';
import { getSetting } from '../settings/settings.service';
import { stringList } from '../../utils/json';

const LABELS: Record<AlertType, { one: string; many: (n: number) => string; link: string; level: 'AVERTISSEMENT' | 'CRITIQUE' | 'INFO' }> = {
  STOCK_FAIBLE: { one: 'Stock faible', many: (n) => `${n} articles en stock faible`, link: '/alertes/stock-faible', level: 'AVERTISSEMENT' },
  RUPTURE: { one: 'Rupture de stock', many: (n) => `${n} articles en rupture de stock`, link: '/alertes/ruptures', level: 'CRITIQUE' },
  FORTE_CONSOMMATION: { one: 'Forte consommation', many: (n) => `${n} consommables en forte consommation`, link: '/alertes/forte-consommation', level: 'AVERTISSEMENT' },
  RAPPORT_PERIODIQUE: { one: 'Rapport périodique', many: () => 'Rapport périodique', link: '/rapports/periodiques', level: 'INFO' },
  LICENCE_EXPIRATION: { one: 'Licence à renouveler', many: (n) => `${n} licences à renouveler`, link: '/licences?echeance=proche', level: 'AVERTISSEMENT' },
};

type NewAlert = Prisma.AlertLogGetPayload<{ include: { article: { select: { code: true; designation: true; budget: true } } } }>;

async function rulesByType() {
  const rules = await prisma.alertRule.findMany();
  return new Map(rules.map((r) => [r.type, r]));
}

/**
 * Diffuse les nouvelles alertes d'un type : une notification dans l'application
 * (regroupée s'il y en a plusieurs) et un email récapitulatif si la règle le prévoit.
 * L'email part en arrière-plan : un serveur SMTP lent ne bloque jamais l'utilisateur.
 */
async function broadcast(type: AlertType, rule: AlertRule | undefined, created: NewAlert[], rows: (string | number)[][], headers: string[]) {
  if (!created.length) return;
  const l = LABELS[type];
  // Alerte d'article : code et désignation ; autre alerte (licence) : son propre titre
  const subject = (c: NewAlert) => (c.article ? `${c.article.code} ${c.article.designation}` : c.title);
  const title = created.length === 1 ? `${l.one} : ${subject(created[0])}` : l.many(created.length);
  const message = created.length === 1 ? created[0].message : created.map((c) => c.title).slice(0, 5).join(' ; ') + (created.length > 5 ? '…' : '');

  if (rule?.notifyInApp !== false) {
    // Seuls les utilisateurs ayant accès au budget des alertes sont notifiés
    const budgets = [...new Set(created.map((c) => c.article?.budget ?? (c.payload as { budget?: Budget } | null)?.budget).filter((b): b is Budget => !!b))];
    await notifyUsersWith({ level: l.level, title, message, link: l.link, alertType: type, budgets });
  }
  if (rule?.notifyEmail) {
    void (async () => {
      // Délai de stabilisation : une alerte résolue entre-temps (annulations en série, entrée
      // saisie juste après) ne doit pas partir par email. Seules les alertes encore ACTIVES sont envoyées.
      await new Promise((r) => setTimeout(r, env.ALERT_EMAIL_DELAY_MS));
      const ids = created.map((c) => c.id);
      const active = new Set((await prisma.alertLog.findMany({ where: { id: { in: ids }, status: 'ACTIVE' }, select: { id: true } })).map((a) => a.id));
      const resolvedMeanwhile = ids.filter((id) => !active.has(id));
      if (resolvedMeanwhile.length) {
        await prisma.alertLog.updateMany({ where: { id: { in: resolvedMeanwhile } }, data: { emailError: "Alerte résolue avant l'envoi : email non envoyé" } });
      }
      const kept = created.map((c, i) => ({ c, row: rows[i] })).filter(({ c }) => active.has(c.id));
      if (!kept.length) return;

      const mailTitle = kept.length === created.length ? title
        : kept.length === 1 ? `${l.one} : ${subject(kept[0].c)}` : l.many(kept.length);
      const mailRows = kept.map((k) => k.row);
      const org = String(await getSetting('organization.name'));
      const to = await configuredRecipients(stringList(rule.emailRecipients));
      const html = emailLayout(mailTitle, `<p style="margin:0 0 8px">Les alertes suivantes viennent d'être déclenchées :</p>${emailTable(headers, mailRows)}<p><a href="${env.APP_URL}${l.link}" style="color:#1e3a8a">Voir les alertes dans GESTOCK IT</a></p>`, org);
      const text = `${mailTitle}\n\n${mailRows.map((r) => r.join(' | ')).join('\n')}\n\n${env.APP_URL}${l.link}`;
      const result = await sendMail({ to, subject: `[GESTOCK IT] ${mailTitle}`, html, text });
      await prisma.alertLog.updateMany({
        where: { id: { in: kept.map((k) => k.c.id) } },
        data: result.sent ? { emailSentAt: new Date(), emailError: null } : { emailError: result.reason },
      });
    })().catch((e) => console.error('[ALERTES] Envoi email impossible', e));
  }
}

/** Crée une alerte si aucune alerte identique n'est déjà ouverte (unicité de open_key). */
async function openAlert(data: Prisma.AlertLogUncheckedCreateInput): Promise<NewAlert | null> {
  try {
    return await prisma.alertLog.create({ data: { ...data, openKey: data.dedupKey }, include: { article: { select: { code: true, designation: true, budget: true } } } });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return null; // déjà ouverte (anti-doublon)
    throw e;
  }
}

async function resolveAlerts(ids: string[]) {
  if (!ids.length) return 0;
  const { count } = await prisma.alertLog.updateMany({ where: { id: { in: ids }, status: 'ACTIVE' }, data: { status: 'RESOLUE', resolvedAt: new Date(), openKey: null } });
  return count;
}

// ---------------------------------------------------------------------------
// A & B. Stock faible et rupture
// ---------------------------------------------------------------------------

/**
 * Contrôle des seuils (après chaque mouvement et périodiquement) :
 *  - RUPTURE : disponible = 0 ;
 *  - STOCK_FAIBLE : 0 < disponible ≤ seuil minimum ;
 * une alerte reste ouverte tant que la condition dure (aucun renvoi), puis est résolue
 * automatiquement ; elle pourra être redéclenchée si la situation se reproduit.
 */
export async function checkStockAlerts(articleIds?: string[]) {
  const rules = await rulesByType();
  const rows = await prisma.$queryRaw<{ article_id: string; code: string; designation: string; unit_abbreviation: string; available_quantity: number; min_threshold: number; status: string }[]>`
    SELECT article_id, code, designation, unit_abbreviation, available_quantity, min_threshold, status
      FROM v_stock_state
     ${articleIds ? (articleIds.length ? Prisma.sql`WHERE article_id IN (${Prisma.join(articleIds)})` : Prisma.sql`WHERE 1 = 0`) : Prisma.empty}`;

  const active = await prisma.alertLog.findMany({
    where: { status: 'ACTIVE', type: { in: ['RUPTURE', 'STOCK_FAIBLE'] }, ...(articleIds ? { articleId: { in: articleIds } } : {}) },
    select: { id: true, type: true, articleId: true },
  });
  const isOpen = (type: AlertType, articleId: string) => active.some((a) => a.type === type && a.articleId === articleId);

  const created: Record<'RUPTURE' | 'STOCK_FAIBLE', NewAlert[]> = { RUPTURE: [], STOCK_FAIBLE: [] };
  const toResolve: string[] = [];

  for (const r of rows) {
    const enabledActive = r.status === 'ACTIF';
    const conditions = {
      RUPTURE: enabledActive && rules.get('RUPTURE')?.enabled !== false && r.available_quantity <= 0,
      STOCK_FAIBLE: enabledActive && rules.get('STOCK_FAIBLE')?.enabled !== false && r.available_quantity > 0 && r.available_quantity <= r.min_threshold,
    };
    for (const type of ['RUPTURE', 'STOCK_FAIBLE'] as const) {
      if (conditions[type] && !isOpen(type, r.article_id)) {
        const alert = await openAlert({
          ruleId: rules.get(type)?.id,
          type,
          articleId: r.article_id,
          dedupKey: `${type}:${r.article_id}`,
          title: `${r.code} - ${r.designation}`,
          message: type === 'RUPTURE'
            ? `${r.code} - ${r.designation} est en rupture de stock (0 ${r.unit_abbreviation}).`
            : `${r.code} - ${r.designation} : ${r.available_quantity} ${r.unit_abbreviation} disponible(s), seuil minimum ${r.min_threshold}.`,
          quantityAtTrigger: r.available_quantity,
          payload: { minThreshold: r.min_threshold, unit: r.unit_abbreviation },
        });
        if (alert) created[type].push(alert);
      }
      if (!conditions[type]) {
        toResolve.push(...active.filter((a) => a.type === type && a.articleId === r.article_id).map((a) => a.id));
      }
    }
  }
  const resolved = await resolveAlerts(toResolve);

  const headers = ['Code', 'Désignation', 'Disponible', 'Seuil minimum'];
  const tableRows = (list: NewAlert[]) =>
    list.map((a) => [a.article?.code ?? '', a.article?.designation ?? '', a.quantityAtTrigger ?? 0, (a.payload as { minThreshold?: number })?.minThreshold ?? '']);
  await broadcast('RUPTURE', rules.get('RUPTURE'), created.RUPTURE, tableRows(created.RUPTURE), headers);
  await broadcast('STOCK_FAIBLE', rules.get('STOCK_FAIBLE'), created.STOCK_FAIBLE, tableRows(created.STOCK_FAIBLE), headers);

  return { opened: created.RUPTURE.length + created.STOCK_FAIBLE.length, resolved };
}

/** Appelé après chaque mouvement : une erreur d'alerte ne doit jamais annuler le mouvement. */
export async function afterMovement(articleIds: string[]) {
  try {
    await checkStockAlerts(articleIds);
  } catch (e) {
    console.error('[ALERTES] Contrôle des seuils impossible', e);
  }
}

// ---------------------------------------------------------------------------
// C. Forte consommation
// ---------------------------------------------------------------------------

export async function checkHighConsumption(now = new Date()) {
  const rules = await rulesByType();
  const rule = rules.get('FORTE_CONSOMMATION');
  const active = await prisma.alertLog.findMany({ where: { status: 'ACTIVE', type: 'FORTE_CONSOMMATION' }, select: { id: true, articleId: true } });
  if (rule?.enabled === false) return { opened: 0, resolved: await resolveAlerts(active.map((a) => a.id)) };

  const params = await risingParams();
  const tz = String(await getSetting('app.timezone'));
  const today = localDate(tz, now);
  const start = new Date(`${today}T12:00:00Z`);
  start.setUTCDate(start.getUTCDate() - (params.periodDays - 1));
  const period = resolvePeriod({ period: 'custom', from: start.toISOString().slice(0, 10), to: today }, tz, now);
  const items = await risingConsumption(period, params, 100);

  const created: NewAlert[] = [];
  for (const it of items) {
    if (active.some((a) => a.articleId === it.articleId)) continue;
    const evolution = it.increasePercent === null ? 'nouvelle demande' : `+${it.increasePercent} %`;
    const alert = await openAlert({
      ruleId: rule?.id,
      type: 'FORTE_CONSOMMATION',
      articleId: it.articleId,
      dedupKey: `FORTE_CONSOMMATION:${it.articleId}`,
      title: `${it.code} - ${it.designation}`,
      // « quantité sortie » : accord correct quelle que soit l'unité (rouleau, rame, boîte...)
      message: `${it.code} - ${it.designation} — quantité sortie en ${params.periodDays} jours : ${it.currentQuantity} ${it.unit}, contre ${it.previousQuantity} la période précédente (${evolution}).`,
      quantityAtTrigger: it.available,
      payload: { ...it, periodDays: params.periodDays, from: period.fromDate, to: period.toDate },
    });
    if (alert) created.push(alert);
  }
  const stillRising = new Set(items.map((i) => i.articleId));
  const resolved = await resolveAlerts(active.filter((a) => !a.articleId || !stillRising.has(a.articleId)).map((a) => a.id));

  await broadcast(
    'FORTE_CONSOMMATION', rule, created,
    created.map((c) => {
      const p = c.payload as { currentQuantity: number; previousQuantity: number; increasePercent: number | null; available: number };
      return [c.article?.code ?? '', c.article?.designation ?? '', p.previousQuantity, p.currentQuantity, p.increasePercent === null ? 'nouvelle' : `+${p.increasePercent} %`, p.available];
    }),
    ['Code', 'Désignation', 'Période précédente', 'Période', 'Évolution', 'Disponible'],
  );
  return { opened: created.length, resolved };
}

// ---------------------------------------------------------------------------
// D. Licences à renouveler
// ---------------------------------------------------------------------------

/** Nombre de jours entre deux dates AAAA-MM-JJ (b - a). */
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const frDay = (ymd: string) => ymd.split('-').reverse().join('/');

/**
 * Abonnements actifs dont l'échéance tombe dans les `daysBefore` jours (90 par défaut),
 * ou est déjà dépassée. Une alerte par licence et par date d'échéance : un renouvellement
 * (nouvelle date hors fenêtre) la résout ; une licence désactivée aussi.
 */
export async function checkLicenseExpiry(now = new Date()) {
  const rules = await rulesByType();
  const rule = rules.get('LICENCE_EXPIRATION');
  const active = await prisma.alertLog.findMany({ where: { status: 'ACTIVE', type: 'LICENCE_EXPIRATION' }, select: { id: true, dedupKey: true } });
  if (rule?.enabled === false) return { opened: 0, resolved: await resolveAlerts(active.map((a) => a.id)) };

  const daysBefore = Number((rule?.parameters as { daysBefore?: number } | null)?.daysBefore ?? 90);
  const today = localDate(String(await getSetting('app.timezone')), now);
  const limit = new Date(`${today}T00:00:00Z`);
  limit.setUTCDate(limit.getUTCDate() + daysBefore);
  const licenses = await prisma.softwareLicense.findMany({
    where: { status: 'ACTIF', type: 'ABONNEMENT', expiryDate: { lte: limit } },
    include: { assignments: { where: { releasedAt: null }, select: { seats: true } } },
    orderBy: { expiryDate: 'asc' },
  });

  const wanted = new Set<string>();
  const created: NewAlert[] = [];
  const rows: (string | number)[][] = [];
  for (const lic of licenses) {
    const expiry = lic.expiryDate!.toISOString().slice(0, 10);
    const left = daysBetween(today, expiry);
    const used = lic.assignments.reduce((n, a) => n + a.seats, 0);
    const key = `LICENCE_EXPIRATION:${lic.id}:${expiry}`;
    wanted.add(key);
    const when = left < 0 ? `expirée depuis le ${frDay(expiry)}` : left === 0 ? `expire aujourd'hui (${frDay(expiry)})` : `expire le ${frDay(expiry)}, dans ${left} jour(s)`;
    const label = `${lic.code} - ${lic.software}${lic.version ? ` ${lic.version}` : ''}`;
    const alert = await openAlert({
      ruleId: rule?.id,
      type: 'LICENCE_EXPIRATION',
      licenseId: lic.id,
      dedupKey: key,
      title: label,
      message: `${label} ${when}. ${used} poste(s) attribué(s) sur ${lic.seats}.`,
      payload: { licenseId: lic.id, code: lic.code, software: lic.software, expiryDate: expiry, daysLeft: left, seats: lic.seats, used, budget: lic.budget },
    });
    if (alert) {
      created.push(alert);
      rows.push([lic.code, `${lic.software}${lic.version ? ` ${lic.version}` : ''}`, frDay(expiry), left < 0 ? `expirée (${-left} j)` : `${left} j`, `${used} / ${lic.seats}`]);
    }
  }
  const resolved = await resolveAlerts(active.filter((a) => !wanted.has(a.dedupKey)).map((a) => a.id));
  await broadcast('LICENCE_EXPIRATION', rule, created, rows, ['Code', 'Logiciel', 'Échéance', 'Reste', 'Postes attribués']);
  return { opened: created.length, resolved };
}

/** Après une saisie de licence : une erreur d'alerte ne doit jamais annuler l'enregistrement. */
export async function afterLicenseChange() {
  try {
    await checkLicenseExpiry();
  } catch (e) {
    console.error('[ALERTES] Contrôle des licences impossible', e);
  }
}
