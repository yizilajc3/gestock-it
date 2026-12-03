import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { addDays, localDate, type Period } from './period';
import { stockValue } from '../stock/valuation';

const num = (v: unknown) => Number(v ?? 0);

/** Restreint une colonne article_id aux articles du budget de la période (si filtré). */
const inBudget = (p: Pick<Period, 'budget'>, column: Prisma.Sql = Prisma.sql`i.article_id`) =>
  p.budget ? Prisma.sql`AND ${column} IN (SELECT id FROM articles WHERE budget = ${p.budget})` : Prisma.empty;
/** Filtre de la vue v_stock_state */
const viewBudget = (p: Pick<Period, 'budget'>) => (p.budget ? Prisma.sql`AND budget = ${p.budget}` : Prisma.empty);

/** Sorties validées de la période (base de toutes les statistiques de consommation). */
const exitsCte = (p: Period) => Prisma.sql`
  exits AS (
    SELECT m.id AS movement_id, m.movement_date, m.beneficiary_id, m.department_id, m.direction_id, m.unit_id, m.service_id,
           i.article_id, i.quantity
      FROM stock_movements m
      JOIN stock_movement_items i ON i.movement_id = m.id
     WHERE m.type = 'SORTIE' AND m.status = 'VALIDE'
       AND m.movement_date BETWEEN ${p.from} AND ${p.to}
       ${inBudget(p)}
  )`;

export type OrgLevel = 'department' | 'direction' | 'unit' | 'service';
const ORG_TABLE: Record<OrgLevel, { table: Prisma.Sql; column: Prisma.Sql }> = {
  department: { table: Prisma.sql`departments`, column: Prisma.sql`department_id` },
  direction: { table: Prisma.sql`directions`, column: Prisma.sql`direction_id` },
  unit: { table: Prisma.sql`units`, column: Prisma.sql`unit_id` },
  service: { table: Prisma.sql`services`, column: Prisma.sql`service_id` },
};

/** Indicateurs du tableau de bord. */
export async function kpis(p: Period) {
  const [[stock], [flows]] = await Promise.all([
    prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT count(*) AS articles,
             COALESCE(SUM(available_quantity), 0) AS quantity,
             SUM(stock_state = 'RUPTURE') AS rupture,
             SUM(stock_state IN ('CRITIQUE', 'FAIBLE')) AS low,
             SUM(available_quantity <= min_threshold) AS reorder,
             ${p.budget ? Prisma.sql`COUNT(DISTINCT category_id)` : Prisma.sql`(SELECT count(*) FROM categories WHERE status = 'ACTIF')`} AS categories
        FROM v_stock_state WHERE status = 'ACTIF' ${viewBudget(p)}`,
    prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT COUNT(DISTINCT CASE WHEN m.type = 'ENTREE' THEN m.id END) AS entry_vouchers,
             COALESCE(SUM(CASE WHEN m.type = 'ENTREE' THEN i.quantity END), 0) AS entry_quantity,
             COUNT(DISTINCT CASE WHEN m.type = 'SORTIE' THEN m.id END) AS exit_vouchers,
             COALESCE(SUM(CASE WHEN m.type = 'SORTIE' THEN i.quantity END), 0) AS exit_quantity
        FROM stock_movements m JOIN stock_movement_items i ON i.movement_id = m.id
       WHERE m.status = 'VALIDE' AND m.movement_date BETWEEN ${p.from} AND ${p.to} ${inBudget(p)}`,
  ]);
  const valuation = await stockValue(p.budget);
  return {
    stockValue: valuation.value,
    unvaluedArticles: valuation.unvalued,
    totalArticles: num(stock.articles),
    totalQuantity: num(stock.quantity),
    categories: num(stock.categories),
    outOfStock: num(stock.rupture),
    lowStock: num(stock.low),
    toReorder: num(stock.reorder),
    entries: { vouchers: num(flows.entry_vouchers), quantity: num(flows.entry_quantity) },
    exits: { vouchers: num(flows.exit_vouchers), quantity: num(flows.exit_quantity) },
  };
}

/**
 * Évolution des entrées et sorties (quantités) par jour, ou par semaine au-delà de 62 jours.
 * Les jours sans mouvement apparaissent à zéro (série continue).
 */
export async function flowSeries(p: Period) {
  const bucket = p.days > 62 ? 'week' : 'day';
  // Regroupement par jour LOCAL (fuseau de l'organisation) fait en TypeScript :
  // indépendant des tables de fuseaux horaires du serveur MariaDB.
  const rows = await prisma.$queryRaw<{ id: string; type: 'ENTREE' | 'SORTIE'; movement_date: Date; quantity: unknown }[]>`
    SELECT m.id, m.type, m.movement_date, SUM(i.quantity) AS quantity
      FROM stock_movements m JOIN stock_movement_items i ON i.movement_id = m.id
     WHERE m.status = 'VALIDE' AND m.type IN ('ENTREE', 'SORTIE') AND m.movement_date BETWEEN ${p.from} AND ${p.to}
       ${inBudget(p)}
     GROUP BY m.id, m.type, m.movement_date`;

  /** Début du seau (jour, ou lundi de la semaine) d'une date locale AAAA-MM-JJ. */
  const bucketOf = (ymd: string) => {
    if (bucket === 'day') return ymd;
    const dow = new Date(`${ymd}T12:00:00Z`).getUTCDay(); // 0 = dimanche
    return addDays(ymd, -((dow + 6) % 7));
  };
  const points = new Map<string, { entries: number; exits: number; entryVouchers: number; exitVouchers: number }>();
  const last = bucketOf(p.toDate);
  for (let b = bucketOf(p.fromDate); b <= last; b = addDays(b, bucket === 'week' ? 7 : 1)) {
    points.set(b, { entries: 0, exits: 0, entryVouchers: 0, exitVouchers: 0 });
  }
  for (const r of rows) {
    const point = points.get(bucketOf(localDate(p.timezone, new Date(r.movement_date))));
    if (!point) continue;
    if (r.type === 'ENTREE') { point.entries += num(r.quantity); point.entryVouchers += 1; }
    else { point.exits += num(r.quantity); point.exitVouchers += 1; }
  }
  return { bucket, points: [...points].map(([date, v]) => ({ date, ...v })) };
}

/**
 * Articles les plus consommés : quantité totale sortie ET nombre de bons de sortie,
 * deux indicateurs distincts (un bon de 50 rames ≠ 50 bons d'une rame).
 */
export async function topArticles(p: Period, opts: { limit?: number; by?: 'quantity' | 'movements'; nature?: 'CONSOMMABLE' | 'DURABLE' } = {}) {
  const order = opts.by === 'movements' ? Prisma.sql`movements DESC, quantity DESC` : Prisma.sql`quantity DESC, movements DESC`;
  const rows = await prisma.$queryRaw<Record<string, unknown>[]>`
    WITH ${exitsCte(p)}
    SELECT a.id, a.code, a.designation, a.nature AS nature, u.abbreviation AS unit,
           SUM(e.quantity) AS quantity, count(DISTINCT e.movement_id) AS movements,
           count(DISTINCT e.beneficiary_id) AS beneficiaries
      FROM exits e
      JOIN articles a ON a.id = e.article_id
      JOIN units_of_measure u ON u.id = a.unit_of_measure_id
     ${opts.nature ? Prisma.sql`WHERE a.nature = ${opts.nature}` : Prisma.empty}
     GROUP BY a.id, a.code, a.designation, a.nature, u.abbreviation
     ORDER BY ${order}, a.designation
     LIMIT ${opts.limit ?? 10}`;
  return rows.map((r) => ({
    articleId: String(r.id), code: String(r.code), designation: String(r.designation), nature: String(r.nature),
    unit: String(r.unit), quantity: num(r.quantity), movements: num(r.movements), beneficiaries: num(r.beneficiaries),
  }));
}

/** Consommation par niveau de l'organisation (quantité sortie et nombre de bons). */
export async function consumptionByOrg(p: Period, level: OrgLevel, limit = 10) {
  const { table, column } = ORG_TABLE[level];
  const rows = await prisma.$queryRaw<Record<string, unknown>[]>`
    WITH ${exitsCte(p)}
    SELECT o.id, o.code, o.name, SUM(e.quantity) AS quantity, count(DISTINCT e.movement_id) AS movements,
           count(DISTINCT e.article_id) AS articles, count(DISTINCT e.beneficiary_id) AS beneficiaries
      FROM exits e JOIN ${table} o ON o.id = e.${column}
     GROUP BY o.id, o.code, o.name
     ORDER BY quantity DESC, o.name
     LIMIT ${limit}`;
  return rows.map((r) => ({
    id: String(r.id), code: String(r.code), name: String(r.name), quantity: num(r.quantity),
    movements: num(r.movements), articles: num(r.articles), beneficiaries: num(r.beneficiaries),
  }));
}

/** Répartition du stock disponible par catégorie (articles actifs). */
export async function stockByCategory(p: Pick<Period, 'budget'> = {}) {
  const rows = await prisma.$queryRaw<Record<string, unknown>[]>`
    SELECT category_id, category_name, count(*) AS articles, COALESCE(SUM(available_quantity), 0) AS quantity,
           SUM(available_quantity <= min_threshold) AS to_reorder
      FROM v_stock_state WHERE status = 'ACTIF' ${viewBudget(p)}
     GROUP BY category_id, category_name
     ORDER BY quantity DESC`;
  return rows.map((r) => ({
    categoryId: String(r.category_id), name: String(r.category_name), articles: num(r.articles),
    quantity: num(r.quantity), toReorder: num(r.to_reorder),
  }));
}

/** Tout le tableau de bord en un appel. */
export async function dashboard(p: Period) {
  const [k, series, top, byDepartment, byDirection, byUnit, byService, byCategory] = await Promise.all([
    kpis(p), flowSeries(p), topArticles(p), consumptionByOrg(p, 'department'), consumptionByOrg(p, 'direction'),
    consumptionByOrg(p, 'unit'), consumptionByOrg(p, 'service'), stockByCategory(p),
  ]);
  return {
    period: { preset: p.preset, from: p.fromDate, to: p.toDate, label: p.label, days: p.days, budget: p.budget ?? null },
    kpis: k,
    series,
    topArticles: top,
    consumption: { department: byDepartment, direction: byDirection, unit: byUnit, service: byService },
    stockByCategory: byCategory,
  };
}

// ---------------------------------------------------------------------------
// Analyse des consommations (phase 10)
// ---------------------------------------------------------------------------

/** Période précédente de même durée (base de comparaison des hausses). */
export function previousPeriod(p: Period): Period {
  const length = p.to.getTime() - p.from.getTime() + 1;
  const to = new Date(p.from.getTime() - 1);
  const from = new Date(p.from.getTime() - length);
  return { ...p, from, to, fromDate: from.toISOString().slice(0, 10), toDate: to.toISOString().slice(0, 10), label: 'Période précédente' };
}

/** Bénéficiaires ayant reçu le plus d'articles (quantité) sur la période. */
export async function topBeneficiaries(p: Period, limit = 10) {
  const rows = await prisma.$queryRaw<Record<string, unknown>[]>`
    WITH ${exitsCte(p)}
    SELECT b.id, b.matricule, b.last_name, b.middle_name, b.first_name, s.name AS service,
           SUM(e.quantity) AS quantity, count(DISTINCT e.movement_id) AS movements, count(DISTINCT e.article_id) AS articles
      FROM exits e
      JOIN beneficiaries b ON b.id = e.beneficiary_id
      JOIN services s ON s.id = b.service_id
     GROUP BY b.id, b.matricule, b.last_name, b.middle_name, b.first_name, s.name
     ORDER BY quantity DESC, movements DESC, b.last_name
     LIMIT ${limit}`;
  return rows.map((r) => ({
    id: String(r.id), matricule: String(r.matricule),
    name: [r.last_name, r.middle_name, r.first_name].filter(Boolean).join(' '),
    service: String(r.service), quantity: num(r.quantity), movements: num(r.movements), articles: num(r.articles),
  }));
}

export interface RisingParams { increasePercent: number; minQuantity: number }

/**
 * Consommables dont la consommation augmente rapidement : quantité sortie sur la période
 * comparée à la période précédente de même durée.
 *  - hausse ≥ increasePercent % et quantité ≥ minQuantity ;
 *  - un article sans consommation antérieure est signalé dès minQuantity (« nouveau »).
 */
export async function risingConsumption(p: Period, params: RisingParams, limit = 20) {
  const prev = previousPeriod(p);
  const rows = await prisma.$queryRaw<Record<string, unknown>[]>`
    WITH q AS (
      SELECT i.article_id,
             COALESCE(SUM(CASE WHEN m.movement_date BETWEEN ${p.from} AND ${p.to} THEN i.quantity END), 0) AS current_qty,
             COALESCE(SUM(CASE WHEN m.movement_date BETWEEN ${prev.from} AND ${prev.to} THEN i.quantity END), 0) AS previous_qty,
             COUNT(DISTINCT CASE WHEN m.movement_date BETWEEN ${p.from} AND ${p.to} THEN m.id END) AS current_movements
        FROM stock_movement_items i
        JOIN stock_movements m ON m.id = i.movement_id
       WHERE m.type = 'SORTIE' AND m.status = 'VALIDE' AND m.movement_date BETWEEN ${prev.from} AND ${p.to}
         ${inBudget(p)}
       GROUP BY i.article_id
    )
    SELECT a.id, a.code, a.designation, u.abbreviation AS unit, b.quantity AS available,
           q.current_qty, q.previous_qty, q.current_movements
      FROM q
      JOIN articles a ON a.id = q.article_id AND a.nature = 'CONSOMMABLE' AND a.status = 'ACTIF'
      JOIN units_of_measure u ON u.id = a.unit_of_measure_id
      JOIN stock_balances b ON b.article_id = a.id
     WHERE q.current_qty >= ${params.minQuantity}
       AND (q.previous_qty = 0 OR (q.current_qty - q.previous_qty) * 100.0 / q.previous_qty >= ${params.increasePercent})
     ORDER BY CASE WHEN q.previous_qty = 0 THEN 1e9 ELSE (q.current_qty - q.previous_qty) * 1.0 / q.previous_qty END DESC, q.current_qty DESC
     LIMIT ${limit}`;
  const dailyDays = Math.max(1, p.days);
  return rows.map((r) => {
    const current = num(r.current_qty);
    const previous = num(r.previous_qty);
    const perDay = current / dailyDays;
    return {
      articleId: String(r.id), code: String(r.code), designation: String(r.designation), unit: String(r.unit),
      currentQuantity: current, previousQuantity: previous, movements: num(r.current_movements),
      increasePercent: previous === 0 ? null : Math.round(((current - previous) * 100) / previous),
      available: num(r.available),
      /** Couverture estimée au rythme actuel (jours), null si aucune consommation */
      coverageDays: perDay > 0 ? Math.floor(num(r.available) / perDay) : null,
    };
  });
}

/** Paramètres de la règle « forte consommation » (configurables en phase 11). */
export async function risingParams(): Promise<RisingParams & { periodDays: number }> {
  const rule = await prisma.alertRule.findUnique({ where: { type: 'FORTE_CONSOMMATION' } });
  const p = (rule?.parameters ?? {}) as Partial<RisingParams & { periodDays: number }>;
  return { periodDays: p.periodDays ?? 15, increasePercent: p.increasePercent ?? 50, minQuantity: p.minQuantity ?? 10 };
}

/** Analyse complète des consommations de la période. */
export async function consumption(p: Period, last15: Period) {
  const params = await risingParams();
  const [[totals], byQuantity, byMovements, consumables, departments, directions, units, services, beneficiaries, evolution, rising] = await Promise.all([
    prisma.$queryRaw<Record<string, unknown>[]>`
      WITH ${exitsCte(p)}
      SELECT COALESCE(SUM(quantity), 0) AS quantity, count(DISTINCT movement_id) AS movements,
             count(DISTINCT article_id) AS articles, count(DISTINCT beneficiary_id) AS beneficiaries
        FROM exits`,
    topArticles(p, { limit: 10, by: 'quantity' }),
    topArticles(p, { limit: 10, by: 'movements' }),
    topArticles(p, { limit: 10, by: 'movements', nature: 'CONSOMMABLE' }),
    consumptionByOrg(p, 'department', 20),
    consumptionByOrg(p, 'direction', 20),
    consumptionByOrg(p, 'unit', 20),
    consumptionByOrg(p, 'service', 20),
    topBeneficiaries(p, 10),
    flowSeries(last15),
    risingConsumption(p, params),
  ]);
  return {
    period: { preset: p.preset, from: p.fromDate, to: p.toDate, label: p.label, days: p.days, budget: p.budget ?? null },
    totals: { quantity: num(totals.quantity), movements: num(totals.movements), articles: num(totals.articles), beneficiaries: num(totals.beneficiaries) },
    topArticles: { byQuantity, byMovements },
    topConsumables: consumables,
    byOrg: { department: departments, direction: directions, unit: units, service: services },
    topBeneficiaries: beneficiaries,
    evolution15d: evolution.points.map((pt) => ({ date: pt.date, quantity: pt.exits, movements: pt.exitVouchers })),
    rising: { params, items: rising },
  };
}
