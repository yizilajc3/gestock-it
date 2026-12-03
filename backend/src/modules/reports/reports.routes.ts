import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import type { PermissionCode } from '../../config/permissions';
import { prisma } from '../../config/prisma';
import { requirePermission } from '../../middlewares/authorize';
import { AppError } from '../../utils/AppError';
import { clientInfo, currentUser } from '../../utils/request';
import { idParam } from '../../utils/schemas';
import type { PeriodicReport } from '../alerts/report.service';
import * as analytics from '../analytics/analytics.service';
import { localDate, periodQuery, resolvePeriod } from '../analytics/period';
import { ACTION_LABELS, CATEGORY_LABELS, auditInclude, auditQuery, auditWhere } from '../audit/audit.routes';
import { writeAudit } from '../audit/audit.service';
import { listMovementsQuery } from '../movements/movements.schemas';
import { movementInclude, movementWhere } from '../movements/movements.service';
import { getSetting } from '../settings/settings.service';
import { stockState, stockStateQuery } from '../stock/stock.service';
import { toExcel, toPdf, type Sheet } from './export';
import { BUDGET_LABELS, budgetFileTag } from '../../utils/budget';
import { allocationIndicator, allocationQuery } from '../allocations/allocations.service';
import { listLicenses, listLicensesQuery } from '../licenses/licenses.service';
import {
  articleCard, articleCardQuery, entriesSituation, entriesSituationQuery, exitsSituation, exitsSituationQuery,
} from '../situations/situations.service';
import { periodicReportSheets } from './periodic.sheets';
import { exitDestination, RETURN_LABEL } from '../movements/targets';

/**
 * Exports Excel (.xlsx) et PDF des rapports. Mêmes filtres que les écrans ;
 * chaque export est tracé dans le journal d'audit (action EXPORT).
 */
export const reportsRouter = Router();

const MAX_ROWS = 20_000;
const formatParam = z.object({ format: z.enum(['xlsx', 'pdf'], { message: 'Format attendu : xlsx ou pdf' }) });
const STATE_LABELS: Record<string, string> = { RUPTURE: 'Rupture', CRITIQUE: 'Critique', FAIBLE: 'Stock faible', NORMAL: 'Normal' };
const TYPE_LABELS: Record<string, string> = { ENTREE: 'Entrée', SORTIE: 'Sortie', REGULARISATION: 'Régularisation' };
const fr = (d: Date | string) =>
  typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d.split('-').reverse().join('/') : new Date(d).toLocaleDateString('fr-FR', { timeZone: 'Africa/Kinshasa' });
/** Période saisie (journées locales AAAA-MM-JJ) en toutes lettres pour les sous-titres */
const period = (from?: string, to?: string) =>
  from && to && from.slice(0, 4) === to.slice(0, 4) && from.endsWith('-01-01') && to.endsWith('-12-31') ? `exercice ${from.slice(0, 4)}`
  : from && to ? `du ${fr(from)} au ${fr(to)}` : from ? `depuis le ${fr(from)}` : to ? `jusqu'au ${fr(to)}` : null;
/** Rôles en clair, version courte pour les colonnes */
const AUDIT_ROLES: Record<string, string> = { SUPER_ADMIN: 'Super Administrateur', ADMIN: 'Administrateur', GESMAT: 'GESMAT' };
/** Date du jour (AAAA-MM-JJ) dans le fuseau de l'organisation, pour les noms de fichiers */
const today = async () => localDate(String(await getSetting('app.timezone')), new Date());

/** stampName : ajoute la date de génération au nom du fichier (inutile quand le nom porte déjà la période). */
async function send(req: Request, res: Response, sheets: Sheet[], baseName: string, description: string, stampName = true) {
  const { format } = formatParam.parse(req.params);
  const rows = sheets.reduce((n, s) => n + s.rows.length, 0);
  const buffer = format === 'xlsx' ? await toExcel(sheets) : await toPdf(sheets);
  await writeAudit({
    actor: currentUser(req), client: clientInfo(req), action: 'EXPORT', category: 'RAPPORT',
    description: `Export ${format.toUpperCase()} : ${description} (${rows} ligne(s))`,
    newData: { query: JSON.parse(JSON.stringify(req.query)) },
  });
  res.setHeader('Content-Type', format === 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${stampName ? `${baseName}-${await today()}` : baseName}.${format}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(buffer);
}

const exportRoute = (path: string, permissions: PermissionCode[], handler: (req: Request, res: Response) => Promise<void>) =>
  reportsRouter.get(`${path}.:format`, requirePermission(...permissions, 'reports.export'), handler);

// ---------------------------------------------------------------------------
// État du stock
// ---------------------------------------------------------------------------
exportRoute('/stock-state', ['stock.view'], async (req, res) => {
  const q = stockStateQuery.parse({ ...req.query, page: 1, pageSize: 1000 });
  const result = await stockState({ ...q, pageSize: MAX_ROWS });
  const withPeriod = !!result.period;
  const year = result.year;
  /** Exercice du budget d'investissement : acquisitions de l'année et reliquat antérieur séparés */
  const biYear = !!year && q.budget === 'INVESTISSEMENT';
  const when = year
    ? `Exercice ${year} (du 01/01/${year} au 31/12/${year})`
    : withPeriod
      ? `Période du ${result.period!.from ? fr(result.period!.from) : 'début'} au ${result.period!.to ? fr(result.period!.to) : "aujourd'hui"}`
      : `Situation au ${fr(new Date())}`;
  const subtitle = q.budget ? `${BUDGET_LABELS[q.budget]} - ${when.charAt(0).toLowerCase()}${when.slice(1)}` : when;
  const tag = await budgetFileTag(q.budget);
  const t = result.totals;
  const openingHeader = !withPeriod ? 'Stock initial' : biYear ? 'Reliquat antérieur' : year ? `Report au 01/01/${year}` : 'Stock début';
  await send(req, res, [{
    name: 'Situation du stock',
    title: year ? `Situation du stock - exercice ${year}` : 'Situation du stock',
    subtitle,
    columns: [
      { header: 'Code', key: 'code', width: 12 },
      { header: 'Désignation', key: 'designation', width: 34 },
      { header: 'Catégorie', key: 'category', width: 22 },
      { header: 'Unité', key: 'unit', width: 8 },
      { header: openingHeader, key: 'initial', width: 13, type: 'int' },
      { header: biYear ? `Acquisitions ${year}` : 'Entrées', key: 'entries', width: 13, type: 'int' },
      { header: 'Sorties', key: 'exits', width: 10, type: 'int' },
      { header: 'Ajustements', key: 'adjustments', width: 12, type: 'int' },
      { header: year ? `Stock au 31/12/${year}` : 'Disponible', key: 'available', width: 14, type: 'int' },
      ...(biYear
        ? [
            { header: `Reste de l'exercice ${year}`, key: 'remainder', width: 16, type: 'int' as const },
            { header: 'Reliquat restant', key: 'carry', width: 14, type: 'int' as const },
          ]
        : []),
      { header: 'Seuil min.', key: 'min', width: 10, type: 'int' },
      { header: 'Coût moyen', key: 'cost', width: 12, type: 'money' },
      { header: 'Valeur', key: 'value', width: 14, type: 'money' },
      { header: 'État', key: 'state', width: 12 },
    ],
    rows: result.data.map((r) => ({
      cost: r.unitCost, value: r.stockValue,
      code: r.code, designation: r.designation, category: r.categoryName, unit: r.unit,
      initial: withPeriod ? r.openingStock : r.initialStock, entries: r.totalEntries, exits: r.totalExits,
      adjustments: r.totalAdjustments, available: r.availableStock, remainder: r.periodRemainder, carry: r.carryOverLeft,
      min: r.minThreshold, state: STATE_LABELS[r.stockState],
    })),
    totals: {
      code: 'TOTAL', designation: `${result.meta.total} article(s)`, initial: withPeriod ? t.openingStock : t.initialStock,
      entries: t.totalEntries, exits: t.totalExits, adjustments: t.totalAdjustments, available: t.availableStock,
      remainder: t.periodRemainder, carry: t.carryOverLeft, value: t.stockValue,
    },
  }],
  year
    ? `situation-du-stock${tag}-exercice-${year}`
    : withPeriod ? `situation-du-stock${tag}-${result.period!.from ?? 'debut'}-au-${result.period!.to ?? await today()}` : `situation-du-stock${tag}`,
  `situation du stock (${subtitle.charAt(0).toLowerCase()}${subtitle.slice(1)})`, !withPeriod);
});

// ---------------------------------------------------------------------------
// Historique des mouvements (une ligne par article de chaque bon)
// ---------------------------------------------------------------------------
exportRoute('/movements', ['movements.view'], async (req, res) => {
  const q = listMovementsQuery.parse({ ...req.query, page: 1, pageSize: 1 });
  const movements = await prisma.stockMovement.findMany({
    where: await movementWhere(q),
    include: movementInclude,
    orderBy: [{ movementDate: q.order }, { number: q.order }],
    take: MAX_ROWS,
  });
  const rows = movements.flatMap((m) => m.items.map((i) => ({
    number: m.number, date: m.movementDate, type: TYPE_LABELS[m.type], status: m.status === 'VALIDE' ? 'Validé' : 'Annulé',
    party: m.type === 'ENTREE' ? m.supplier?.name ?? RETURN_LABEL : m.type === 'SORTIE' ? exitDestination(m) : m.reason,
    service: m.service?.name ?? '', code: i.article.code, designation: i.article.designation,
    quantity: i.direction === 'ENTRANT' ? i.quantity : -i.quantity, unit: i.article.unitOfMeasure.abbreviation,
    price: i.unitPrice !== null ? Number(i.unitPrice) : null, before: i.stockBefore, after: i.stockAfter,
    user: `${m.createdBy.firstName} ${m.createdBy.lastName}`,
  })));
  // Le type figure déjà dans le titre ; le sous-titre décrit les autres filtres
  const title = q.type ? `Historique des ${TYPE_LABELS[q.type].toLowerCase()}s` : 'Historique des mouvements';
  const parts = [
    q.budget && BUDGET_LABELS[q.budget].toLowerCase(),
    q.status && `${q.status === 'VALIDE' ? 'validé' : 'annulé'}${q.type ? 'e' : ''}s uniquement`, period(q.from, q.to), q.search && `recherche « ${q.search} »`,
  ].filter(Boolean) as string[];
  const filters = parts.join(', ');
  const base = `${q.type ? `${q.type.toLowerCase()}s` : 'mouvements'}${await budgetFileTag(q.budget)}`;
  await send(req, res, [{
    name: 'Mouvements',
    title,
    subtitle: filters ? filters.charAt(0).toUpperCase() + filters.slice(1) : q.type ? `Toutes les ${TYPE_LABELS[q.type].toLowerCase()}s` : 'Tous les mouvements',
    columns: [
      { header: 'N° de bon', key: 'number', width: 15 },
      { header: 'Date', key: 'date', width: 15, type: 'datetime' },
      { header: 'Type', key: 'type', width: 12 },
      { header: 'Statut', key: 'status', width: 8 },
      { header: 'Fournisseur / bénéficiaire / motif', key: 'party', width: 30 },
      { header: 'Service', key: 'service', width: 20 },
      { header: 'Code', key: 'code', width: 11 },
      { header: 'Article', key: 'designation', width: 28 },
      { header: 'Quantité', key: 'quantity', width: 9, type: 'int' },
      { header: 'Unité', key: 'unit', width: 7 },
      { header: 'P.U.', key: 'price', width: 10, type: 'money' },
      { header: 'Stock avant', key: 'before', width: 10, type: 'int' },
      { header: 'Stock après', key: 'after', width: 10, type: 'int' },
      { header: 'Gestionnaire', key: 'user', width: 18 },
    ],
    rows,
  }],
  // Avec une période, le nom porte la période (comme l'état du stock) plutôt que la date de génération
  q.from || q.to ? `${base}-${q.from ?? 'debut'}-au-${q.to ?? await today()}` : base,
  `${title.toLowerCase()}${filters ? ` (${filters})` : ''}`, !(q.from || q.to));
});

// ---------------------------------------------------------------------------
// Journal d'audit
// ---------------------------------------------------------------------------
exportRoute('/audit', ['audit.view'], async (req, res) => {
  const q = auditQuery.parse({ ...req.query, page: 1, pageSize: 1 });
  const logs = await prisma.auditLog.findMany({ where: await auditWhere(q), include: auditInclude, orderBy: [{ createdAt: q.order }, { id: q.order }], take: MAX_ROWS });
  const title = { operations: 'Journal des opérations', connexions: 'Historique des connexions', modifications: 'Historique des modifications' }[q.view];
  const filters = [
    period(q.from, q.to),
    q.action && `actions : ${q.action.map((a) => ACTION_LABELS[a]).join(', ')}`,
    q.category && `types : ${q.category.map((c) => CATEGORY_LABELS[c]).join(', ')}`,
    q.movementRef && `référence ${q.movementRef}`, q.ip && `adresse IP ${q.ip}`, q.search && `recherche « ${q.search} »`,
  ].filter(Boolean).join(', ');
  await send(req, res, [{
    name: 'Audit',
    title,
    subtitle: filters ? filters.charAt(0).toUpperCase() + filters.slice(1) : undefined,
    columns: [
      { header: 'Date et heure', key: 'date', width: 16, type: 'datetime' },
      { header: 'Utilisateur', key: 'user', width: 20 },
      { header: 'Rôle', key: 'role', width: 20 },
      { header: 'Action', key: 'action', width: 18 },
      { header: 'Type', key: 'category', width: 14 },
      { header: 'Description', key: 'description', width: 50 },
      { header: 'Article', key: 'article', width: 12 },
      { header: 'Avant', key: 'before', width: 8, type: 'int' },
      { header: 'Après', key: 'after', width: 8, type: 'int' },
      { header: 'Référence', key: 'ref', width: 15 },
      { header: 'Motif', key: 'reason', width: 24 },
      { header: 'Adresse IP', key: 'ip', width: 14 },
    ],
    rows: logs.map((l) => ({
      date: l.createdAt, user: l.userName ?? l.userEmail ?? 'Système', role: l.userRole ? AUDIT_ROLES[l.userRole] ?? l.userRole : '',
      action: ACTION_LABELS[l.action], category: CATEGORY_LABELS[l.category],
      description: l.description, article: l.article?.code ?? '', before: l.quantityBefore, after: l.quantityAfter,
      ref: l.movementRef ?? '', reason: l.reason ?? '', ip: l.ipAddress ?? '',
    })),
  }],
  q.from || q.to ? `audit-${q.view}-${q.from ?? 'debut'}-au-${q.to ?? await today()}` : `audit-${q.view}`,
  `${title.toLowerCase()}${filters ? ` (${filters})` : ''}`, !(q.from || q.to));
});

// ---------------------------------------------------------------------------
// Analyse des consommations (plusieurs feuilles)
// ---------------------------------------------------------------------------
exportRoute('/consumption', ['statistics.view'], async (req, res) => {
  const p = resolvePeriod(periodQuery.parse(req.query), String(await getSetting('app.timezone')));
  const subtitle = `${p.budget ? `${BUDGET_LABELS[p.budget]} - ` : ''}${p.label} (${fr(p.from)} - ${fr(p.to)})`;
  const [byQuantity, byOrgDep, byOrgService, beneficiaries, rising] = await Promise.all([
    analytics.topArticles(p, { limit: 50 }),
    analytics.consumptionByOrg(p, 'department', 100),
    analytics.consumptionByOrg(p, 'service', 200),
    analytics.topBeneficiaries(p, 100),
    analytics.risingConsumption(p, await analytics.risingParams(), 100),
  ]);
  const orgColumns = (label: string) => [
    { header: label, key: 'name', width: 34 },
    { header: 'Quantité sortie', key: 'quantity', width: 14, type: 'int' as const },
    { header: 'Nombre de sorties', key: 'movements', width: 16, type: 'int' as const },
    { header: 'Articles différents', key: 'articles', width: 16, type: 'int' as const },
    { header: 'Bénéficiaires', key: 'beneficiaries', width: 14, type: 'int' as const },
  ];
  await send(req, res, [
    {
      name: 'Articles', title: 'Articles les plus consommés', subtitle,
      columns: [
        { header: 'Rang', key: 'rank', width: 6, type: 'int' }, { header: 'Code', key: 'code', width: 12 },
        { header: 'Article', key: 'designation', width: 36 }, { header: 'Unité', key: 'unit', width: 8 },
        { header: 'Quantité sortie', key: 'quantity', width: 14, type: 'int' }, { header: 'Nombre de sorties', key: 'movements', width: 16, type: 'int' },
        { header: 'Bénéficiaires', key: 'beneficiaries', width: 14, type: 'int' },
      ],
      rows: byQuantity.map((a, i) => ({ rank: i + 1, ...a })),
    },
    { name: 'Départements', title: 'Consommation par département', subtitle, columns: orgColumns('Département'), rows: byOrgDep },
    { name: 'Services', title: 'Consommation par service', subtitle, columns: orgColumns('Service'), rows: byOrgService },
    {
      name: 'Bénéficiaires', title: "Bénéficiaires ayant reçu le plus d'articles", subtitle,
      columns: [
        { header: 'Matricule', key: 'matricule', width: 12 }, { header: 'Bénéficiaire', key: 'name', width: 30 },
        { header: 'Service', key: 'service', width: 28 }, { header: 'Quantité reçue', key: 'quantity', width: 14, type: 'int' },
        { header: 'Sorties', key: 'movements', width: 10, type: 'int' }, { header: 'Articles différents', key: 'articles', width: 16, type: 'int' },
      ],
      rows: beneficiaries,
    },
    {
      name: 'Forte hausse', title: 'Consommables en forte hausse', subtitle,
      columns: [
        { header: 'Code', key: 'code', width: 12 }, { header: 'Article', key: 'designation', width: 34 },
        { header: 'Période précédente', key: 'previousQuantity', width: 16, type: 'int' }, { header: 'Période', key: 'currentQuantity', width: 10, type: 'int' },
        { header: 'Évolution', key: 'evolution', width: 14 }, { header: 'Disponible', key: 'available', width: 11, type: 'int' },
        { header: 'Couverture (jours)', key: 'coverageDays', width: 16, type: 'int' },
      ],
      rows: rising.map((r) => ({ ...r, evolution: r.increasePercent === null ? 'nouvelle demande' : `+${r.increasePercent} %` })),
    },
  ], `consommation${await budgetFileTag(p.budget)}`, `analyse des consommations (${subtitle})`);
});

// ---------------------------------------------------------------------------
// Rapport périodique
// ---------------------------------------------------------------------------
exportRoute('/periodic/:id', ['reports.view'], async (req, res) => {
  const { id } = idParam.parse({ id: req.params.id });
  const log = await prisma.alertLog.findFirst({ where: { id, type: 'RAPPORT_PERIODIQUE' } });
  if (!log?.payload) throw AppError.notFound('Rapport introuvable');
  const report = log.payload as unknown as PeriodicReport;
  // Même nom que la pièce jointe de l'email (la période identifie le rapport)
  await send(req, res, periodicReportSheets(report), `rapport-consommation-${report.period.from}-au-${report.period.to}`, log.title, false);
});

// ---------------------------------------------------------------------------
// Situations d'état (par budget)
// ---------------------------------------------------------------------------
type BudgetKey = keyof typeof BUDGET_LABELS;
/** Sous-titre commun : budget et période */
const situationSubtitle = (budget: BudgetKey | undefined, from?: string, to?: string) => {
  const parts = [budget && BUDGET_LABELS[budget], period(from, to) ?? 'toutes périodes'].filter(Boolean).join(', ');
  return parts.charAt(0).toUpperCase() + parts.slice(1);
};
const situationFile = async (base: string, budget: BudgetKey | undefined, from?: string, to?: string) =>
  `${base}${await budgetFileTag(budget)}${from || to ? `-${from ?? 'debut'}-au-${to ?? await today()}` : ''}`;
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

exportRoute('/situations/entries', ['stock.view'], async (req, res) => {
  const q = entriesSituationQuery.parse(req.query);
  const s = await entriesSituation(q);
  const subtitle = situationSubtitle(q.budget, q.from, q.to);
  const t = s.totals;
  await send(req, res, [
    {
      name: 'Par article', title: 'Situation des entrées par article', subtitle,
      columns: [
        { header: 'Code', key: 'code', width: 12 }, { header: 'Article', key: 'designation', width: 34 },
        { header: 'Catégorie', key: 'category', width: 20 }, { header: 'Unité', key: 'unit', width: 8 },
        { header: 'Quantité reçue', key: 'quantity', width: 14, type: 'int' }, { header: 'Bons', key: 'vouchers', width: 8, type: 'int' },
        { header: 'Prix moyen', key: 'averagePrice', width: 12, type: 'money' }, { header: 'Montant', key: 'amount', width: 14, type: 'money' },
      ],
      rows: s.byArticle,
      totals: { code: 'TOTAL', designation: `${t.articles} article(s)`, quantity: t.quantity, vouchers: t.vouchers, amount: t.amount },
    },
    {
      name: 'Par fournisseur', title: 'Situation des entrées par fournisseur', subtitle,
      columns: [
        { header: 'Fournisseur', key: 'supplier', width: 34 }, { header: 'Bons', key: 'vouchers', width: 8, type: 'int' },
        { header: 'Articles différents', key: 'articles', width: 16, type: 'int' }, { header: 'Quantité reçue', key: 'quantity', width: 14, type: 'int' },
        { header: 'Montant', key: 'amount', width: 14, type: 'money' },
      ],
      rows: s.bySupplier,
      totals: { supplier: `TOTAL (${t.suppliers} fournisseur(s))`, vouchers: t.vouchers, quantity: t.quantity, amount: t.amount },
    },
    {
      name: 'Détail', title: 'Détail des réceptions', subtitle,
      columns: [
        { header: 'Date', key: 'date', width: 15, type: 'datetime' }, { header: 'N° de bon', key: 'number', width: 17 },
        { header: 'Fournisseur', key: 'supplier', width: 24 }, { header: 'Facture', key: 'invoice', width: 14 },
        { header: 'Code', key: 'code', width: 11 }, { header: 'Article', key: 'designation', width: 30 },
        { header: 'Quantité', key: 'quantity', width: 9, type: 'int' }, { header: 'Unité', key: 'unit', width: 7 },
        { header: 'P.U.', key: 'unitPrice', width: 11, type: 'money' }, { header: 'Montant', key: 'amount', width: 13, type: 'money' },
      ],
      rows: s.lines,
      totals: { date: 'TOTAL', quantity: t.quantity, amount: t.amount },
    },
  ], await situationFile('situation-des-entrees', q.budget, q.from, q.to), `situation des entrées (${lower(subtitle)})`, false);
});

exportRoute('/situations/exits', ['stock.view'], async (req, res) => {
  const q = exitsSituationQuery.parse(req.query);
  const s = await exitsSituation(q);
  const subtitle = situationSubtitle(q.budget, q.from, q.to);
  const t = s.totals;
  const orgColumns = (label: string) => [
    { header: label, key: 'name', width: 34 }, { header: 'Quantité sortie', key: 'quantity', width: 14, type: 'int' as const },
    { header: 'Bons', key: 'vouchers', width: 8, type: 'int' as const }, { header: 'Articles différents', key: 'articles', width: 16, type: 'int' as const },
    { header: 'Bénéficiaires', key: 'beneficiaries', width: 13, type: 'int' as const },
  ];
  await send(req, res, [
    {
      name: 'Par article', title: 'Situation des sorties par article', subtitle,
      columns: [
        { header: 'Code', key: 'code', width: 12 }, { header: 'Article', key: 'designation', width: 34 },
        { header: 'Catégorie', key: 'category', width: 20 }, { header: 'Unité', key: 'unit', width: 8 },
        { header: 'Quantité sortie', key: 'quantity', width: 14, type: 'int' }, { header: 'Bons', key: 'vouchers', width: 8, type: 'int' },
        { header: 'Bénéficiaires', key: 'beneficiaries', width: 13, type: 'int' },
      ],
      rows: s.byArticle,
      totals: { code: 'TOTAL', designation: `${t.articles} article(s)`, quantity: t.quantity, vouchers: t.vouchers, beneficiaries: t.beneficiaries },
    },
    { name: 'Par direction', title: 'Situation des sorties par direction', subtitle, columns: orgColumns('Direction'), rows: s.byDirection, totals: { name: 'TOTAL', quantity: t.quantity, vouchers: t.vouchers } },
    { name: 'Par service', title: 'Situation des sorties par service', subtitle, columns: orgColumns('Service'), rows: s.byService, totals: { name: 'TOTAL', quantity: t.quantity, vouchers: t.vouchers } },
    {
      name: 'Par bénéficiaire', title: 'Situation des sorties par bénéficiaire', subtitle,
      columns: [
        { header: 'Matricule', key: 'matricule', width: 12 }, { header: 'Bénéficiaire', key: 'name', width: 30 },
        { header: 'Service', key: 'service', width: 26 }, { header: 'Quantité reçue', key: 'quantity', width: 14, type: 'int' },
        { header: 'Bons', key: 'vouchers', width: 8, type: 'int' }, { header: 'Articles différents', key: 'articles', width: 16, type: 'int' },
      ],
      rows: s.byBeneficiary,
      totals: { matricule: 'TOTAL', name: `${t.beneficiaries} bénéficiaire(s)`, quantity: t.quantity, vouchers: t.vouchers },
    },
    {
      name: 'Détail', title: 'Détail des sorties', subtitle,
      columns: [
        { header: 'Date', key: 'date', width: 15, type: 'datetime' }, { header: 'N° de bon', key: 'number', width: 17 },
        { header: 'Bénéficiaire', key: 'beneficiary', width: 26 }, { header: 'Matricule', key: 'matricule', width: 11 },
        { header: 'Direction', key: 'direction', width: 22 }, { header: 'Service', key: 'service', width: 22 },
        { header: 'Code', key: 'code', width: 11 }, { header: 'Article', key: 'designation', width: 28 },
        { header: 'Quantité', key: 'quantity', width: 9, type: 'int' }, { header: 'Unité', key: 'unit', width: 7 },
        { header: 'Motif', key: 'reason', width: 26 },
      ],
      rows: s.lines,
      totals: { date: 'TOTAL', quantity: t.quantity },
    },
  ], await situationFile('situation-des-sorties', q.budget, q.from, q.to), `situation des sorties (${lower(subtitle)})`, false);
});

exportRoute('/situations/article/:id', ['stock.view'], async (req, res) => {
  const { id } = idParam.parse({ id: req.params.id });
  const q = articleCardQuery.parse(req.query);
  const c = await articleCard(id, q);
  const a = c.article;
  const subtitle = [`${a.code} - ${a.designation} (${a.unit})`, BUDGET_LABELS[a.budget], period(q.from, q.to) ?? 'depuis la création'].join(', ');
  await send(req, res, [{
    name: 'Fiche de stock',
    title: 'Fiche de stock',
    subtitle,
    columns: [
      { header: 'Date', key: 'date', width: 15, type: 'datetime' }, { header: 'N° de bon', key: 'number', width: 17 },
      { header: 'Type', key: 'typeLabel', width: 14 }, { header: 'Fournisseur / bénéficiaire / motif', key: 'party', width: 40 },
      { header: 'Entrée', key: 'entry', width: 9, type: 'int' }, { header: 'Sortie', key: 'exit', width: 9, type: 'int' },
      { header: 'Stock', key: 'balance', width: 9, type: 'int' },
    ],
    rows: [{ party: c.period?.from ? 'Stock au début de la période' : 'Stock initial', balance: c.opening }, ...c.rows],
    totals: { party: 'Stock en fin de période', balance: c.closing },
  }], await situationFile(`fiche-de-stock-${a.code.toLowerCase()}`, undefined, q.from, q.to), `fiche de stock ${a.code}`, false);
});

// ---------------------------------------------------------------------------
// Indicateur des affectations : prévu / fait par direction
// ---------------------------------------------------------------------------
exportRoute('/allocations', ['stock.view'], async (req, res) => {
  const q = allocationQuery.parse(req.query);
  const s = await allocationIndicator(q);
  const subtitle = [q.budget && BUDGET_LABELS[q.budget], `exercice ${q.year}`, `taux de réalisation ${s.totals.rate ?? 0} %`].filter(Boolean).join(', ');
  const sub = subtitle.charAt(0).toUpperCase() + subtitle.slice(1);
  const pct = (r: number | null) => (r === null ? '' : `${String(r).replace('.', ',')} %`);
  const t = s.totals;
  await send(req, res, [
    {
      name: 'Par direction', title: `Affectations prévues et faites - exercice ${q.year}`, subtitle: sub,
      columns: [
        { header: 'Direction', key: 'name', width: 32 }, { header: 'Département', key: 'department', width: 24 },
        { header: 'Prévu', key: 'planned', width: 9, type: 'int' }, { header: 'Fait', key: 'done', width: 9, type: 'int' },
        { header: 'Reste à affecter', key: 'remaining', width: 14, type: 'int' }, { header: 'Réalisation', key: 'rate', width: 12, align: 'right' },
        { header: 'Hors plan', key: 'outOfPlan', width: 10, type: 'int' },
      ],
      rows: s.byDirection.map((d) => ({ ...d, rate: pct(d.rate) })),
      totals: { name: 'TOTAL', planned: t.planned, done: t.done, remaining: t.remaining, rate: pct(t.rate), outOfPlan: t.outOfPlan },
    },
    {
      name: 'Détail', title: 'Détail du plan d’affectation', subtitle: sub,
      columns: [
        { header: 'Direction', key: 'direction', width: 28 }, { header: 'Code', key: 'code', width: 11 },
        { header: 'Article', key: 'designation', width: 32 }, { header: 'Unité', key: 'unit', width: 7 },
        { header: 'Prévu', key: 'planned', width: 9, type: 'int' }, { header: 'Fait', key: 'done', width: 9, type: 'int' },
        { header: 'Reste', key: 'remaining', width: 9, type: 'int' }, { header: 'Dépassement', key: 'excess', width: 12, type: 'int' },
        { header: 'Réalisation', key: 'rate', width: 12, align: 'right' }, { header: 'Observation', key: 'observation', width: 24 },
      ],
      rows: s.byDirection.flatMap((d) => d.items.map((l) => ({ ...l, rate: pct(l.rate), observation: l.observation ?? '' }))),
    },
    {
      name: 'Hors plan', title: 'Sorties hors plan d’affectation', subtitle: sub,
      columns: [
        { header: 'Direction', key: 'direction', width: 30 }, { header: 'Code', key: 'code', width: 11 },
        { header: 'Article', key: 'designation', width: 34 }, { header: 'Unité', key: 'unit', width: 7 },
        { header: 'Quantité sortie', key: 'done', width: 14, type: 'int' }, { header: 'Bons', key: 'vouchers', width: 8, type: 'int' },
      ],
      rows: s.outOfPlan,
    },
  ], `affectations${await budgetFileTag(q.budget)}-exercice-${q.year}`, `affectations prévues et faites (${sub.charAt(0).toLowerCase()}${sub.slice(1)})`, false);
});

// ---------------------------------------------------------------------------
// Registre des licences (et attributions en cours)
// ---------------------------------------------------------------------------
exportRoute('/licenses', ['licenses.view'], async (req, res) => {
  const q = listLicensesQuery.parse({ ...req.query, page: 1, pageSize: 500 });
  const result = await listLicenses(q);
  const ids = result.data.map((l) => l.id);
  const assignments = await prisma.licenseAssignment.findMany({
    where: { licenseId: { in: ids }, releasedAt: null },
    include: {
      license: { select: { code: true, software: true } },
      beneficiary: { select: { matricule: true, lastName: true, firstName: true } },
      direction: { select: { name: true } }, service: { select: { name: true } },
    },
    orderBy: [{ license: { software: 'asc' } }, { assignedAt: 'asc' }],
  });
  const ECHEANCE: Record<string, string> = { PERPETUELLE: 'Perpétuelle', EN_COURS: 'En cours', PROCHE: 'À renouveler', EXPIREE: 'Expirée' };
  const TARGET: Record<string, string> = { AGENT: 'Agent', DIRECTION: 'Direction', SERVICE: 'Service', POSTE: 'Poste' };
  const filters = [
    q.budget && BUDGET_LABELS[q.budget],
    q.echeance === 'proche' ? `à renouveler (${result.summary.daysBefore} jours)` : q.echeance === 'expiree' ? 'expirées' : null,
    q.type && (q.type === 'ABONNEMENT' ? 'abonnements' : 'perpétuelles'),
    q.status === 'INACTIF' ? 'désactivées' : q.status === 'TOUS' ? 'actives et désactivées' : null,
    q.search && `recherche « ${q.search} »`,
  ].filter(Boolean).join(', ');
  const subtitle = filters ? filters.charAt(0).toUpperCase() + filters.slice(1) : 'Toutes les licences actives';
  await send(req, res, [
    {
      name: 'Licences', title: 'Registre des licences', subtitle,
      columns: [
        { header: 'Code', key: 'code', width: 10 }, { header: 'Logiciel', key: 'software', width: 26 },
        { header: 'Éditeur', key: 'publisher', width: 16 }, { header: 'Version', key: 'version', width: 9 },
        { header: 'Type', key: 'type', width: 12 }, { header: 'Postes', key: 'seats', width: 8, type: 'int' },
        { header: 'Attribués', key: 'usedSeats', width: 10, type: 'int' }, { header: 'Échéance', key: 'expiry', width: 11, type: 'date' },
        { header: 'État', key: 'state', width: 13 }, { header: 'Fournisseur', key: 'supplier', width: 20 },
        { header: 'Coût', key: 'cost', width: 12, type: 'money' }, { header: 'Contrat', key: 'contractRef', width: 14 },
      ],
      rows: result.data.map((l) => ({
        ...l, type: l.type === 'ABONNEMENT' ? 'Abonnement' : 'Perpétuelle', expiry: l.expiryDate ? new Date(`${l.expiryDate}T12:00:00Z`) : null,
        state: ECHEANCE[l.expiryState] + (l.status === 'INACTIF' ? ' (désactivée)' : ''), supplier: l.supplier?.name ?? '',
      })),
      totals: { code: 'TOTAL', software: `${result.meta.total} licence(s)`, seats: result.data.reduce((n, l) => n + l.seats, 0), usedSeats: result.data.reduce((n, l) => n + l.usedSeats, 0), cost: result.data.reduce((n, l) => n + (l.cost ?? 0), 0) },
    },
    {
      name: 'Attributions', title: 'Attributions en cours', subtitle,
      columns: [
        { header: 'Licence', key: 'license', width: 30 }, { header: 'Attribuée à', key: 'kind', width: 11 },
        { header: 'Bénéficiaire', key: 'to', width: 34 }, { header: 'Postes', key: 'seats', width: 8, type: 'int' },
        { header: 'Depuis le', key: 'assignedAt', width: 15, type: 'datetime' }, { header: 'Note', key: 'note', width: 26 },
      ],
      rows: assignments.map((a) => ({
        license: `${a.license.code} - ${a.license.software}`, kind: TARGET[a.target],
        to: a.beneficiary ? `${a.beneficiary.lastName} ${a.beneficiary.firstName} (${a.beneficiary.matricule})` : a.direction?.name ?? a.service?.name ?? a.device ?? '',
        seats: a.seats, assignedAt: a.assignedAt, note: a.note ?? '',
      })),
    },
  ], `licences${await budgetFileTag(q.budget)}`, `registre des licences (${subtitle.charAt(0).toLowerCase()}${subtitle.slice(1)})`);
});
