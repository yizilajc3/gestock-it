import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import type { Period } from './period';

const num = (v: unknown) => Number(v ?? 0);

/** Sorties validées de la période (base de toutes les statistiques de consommation). */
const exitsCte = (p: Period) => Prisma.sql`
  exits AS (
    SELECT m.id AS movement_id, m.movement_date, m.beneficiary_id, m.department_id, m.direction_id, m.unit_id, m.service_id,
           i.article_id, i.quantity
      FROM stock_movements m
      JOIN stock_movement_items i ON i.movement_id = m.id
     WHERE m.type = 'SORTIE' AND m.status = 'VALIDE'
       AND m.movement_date BETWEEN ${p.from} AND ${p.to}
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
             count(*) FILTER (WHERE stock_state = 'RUPTURE') AS rupture,
             count(*) FILTER (WHERE stock_state IN ('CRITIQUE', 'FAIBLE')) AS low,
             count(*) FILTER (WHERE available_quantity <= min_threshold) AS reorder,
             (SELECT count(*) FROM categories WHERE status = 'ACTIF') AS categories
        FROM v_stock_state WHERE status = 'ACTIF'`,
    prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT count(DISTINCT m.id) FILTER (WHERE m.type = 'ENTREE') AS entry_vouchers,
             COALESCE(SUM(i.quantity) FILTER (WHERE m.type = 'ENTREE'), 0) AS entry_quantity,
             count(DISTINCT m.id) FILTER (WHERE m.type = 'SORTIE') AS exit_vouchers,
             COALESCE(SUM(i.quantity) FILTER (WHERE m.type = 'SORTIE'), 0) AS exit_quantity
        FROM stock_movements m JOIN stock_movement_items i ON i.movement_id = m.id
       WHERE m.status = 'VALIDE' AND m.movement_date BETWEEN ${p.from} AND ${p.to}`,
  ]);
  return {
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
  const step = bucket === 'week' ? Prisma.sql`interval '7 day'` : Prisma.sql`interval '1 day'`;
  const unit = Prisma.raw(`'${bucket}'`);
  const rows = await prisma.$queryRaw<{ bucket: string; entries: unknown; exits: unknown; entry_vouchers: unknown; exit_vouchers: unknown }[]>`
    WITH buckets AS (
      SELECT generate_series(
        date_trunc(${unit}, ${p.from}::timestamptz AT TIME ZONE ${p.timezone}),
        date_trunc(${unit}, ${p.to}::timestamptz AT TIME ZONE ${p.timezone}),
        ${step}) AS b
    ),
    mv AS (
      SELECT date_trunc(${unit}, m.movement_date AT TIME ZONE ${p.timezone}) AS b, m.type, m.id, i.quantity
        FROM stock_movements m JOIN stock_movement_items i ON i.movement_id = m.id
       WHERE m.status = 'VALIDE' AND m.type IN ('ENTREE', 'SORTIE') AND m.movement_date BETWEEN ${p.from} AND ${p.to}
    )
    SELECT to_char(buckets.b, 'YYYY-MM-DD') AS bucket,
           COALESCE(SUM(mv.quantity) FILTER (WHERE mv.type = 'ENTREE'), 0) AS entries,
           COALESCE(SUM(mv.quantity) FILTER (WHERE mv.type = 'SORTIE'), 0) AS exits,
           count(DISTINCT mv.id) FILTER (WHERE mv.type = 'ENTREE') AS entry_vouchers,
           count(DISTINCT mv.id) FILTER (WHERE mv.type = 'SORTIE') AS exit_vouchers
      FROM buckets LEFT JOIN mv ON mv.b = buckets.b
     GROUP BY buckets.b ORDER BY buckets.b`;
  return {
    bucket,
    points: rows.map((r) => ({
      date: r.bucket,
      entries: num(r.entries),
      exits: num(r.exits),
      entryVouchers: num(r.entry_vouchers),
      exitVouchers: num(r.exit_vouchers),
    })),
  };
}

/**
 * Articles les plus consommés : quantité totale sortie ET nombre de bons de sortie,
 * deux indicateurs distincts (un bon de 50 rames ≠ 50 bons d'une rame).
 */
export async function topArticles(p: Period, opts: { limit?: number; by?: 'quantity' | 'movements'; nature?: 'CONSOMMABLE' | 'DURABLE' } = {}) {
  const order = opts.by === 'movements' ? Prisma.sql`movements DESC, quantity DESC` : Prisma.sql`quantity DESC, movements DESC`;
  const rows = await prisma.$queryRaw<Record<string, unknown>[]>`
    WITH ${exitsCte(p)}
    SELECT a.id, a.code, a.designation, a.nature::text AS nature, u.abbreviation AS unit,
           SUM(e.quantity) AS quantity, count(DISTINCT e.movement_id) AS movements,
           count(DISTINCT e.beneficiary_id) AS beneficiaries
      FROM exits e
      JOIN articles a ON a.id = e.article_id
      JOIN units_of_measure u ON u.id = a.unit_of_measure_id
     ${opts.nature ? Prisma.sql`WHERE a.nature = ${opts.nature}::"ArticleNature"` : Prisma.empty}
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
export async function stockByCategory() {
  const rows = await prisma.$queryRaw<Record<string, unknown>[]>`
    SELECT category_id, category_name, count(*) AS articles, COALESCE(SUM(available_quantity), 0) AS quantity,
           count(*) FILTER (WHERE available_quantity <= min_threshold) AS to_reorder
      FROM v_stock_state WHERE status = 'ACTIF'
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
    consumptionByOrg(p, 'unit'), consumptionByOrg(p, 'service'), stockByCategory(),
  ]);
  return {
    period: { preset: p.preset, from: p.fromDate, to: p.toDate, label: p.label, days: p.days },
    kpis: k,
    series,
    topArticles: top,
    consumption: { department: byDepartment, direction: byDirection, unit: byUnit, service: byService },
    stockByCategory: byCategory,
  };
}
