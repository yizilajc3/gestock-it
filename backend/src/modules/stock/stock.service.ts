import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { AppError } from '../../utils/AppError';
import { pageMeta, paginationSchema, searchParam } from '../../utils/pagination';
import { optionalUuid } from '../../utils/schemas';
import { STOCK_STATES, type StockState } from '../articles/articles.schemas';

export const stockStateQuery = paginationSchema.extend({
  search: searchParam,
  categoryId: optionalUuid,
  nature: z.enum(['CONSOMMABLE', 'DURABLE']).optional(),
  stockState: z.enum(STOCK_STATES).optional(),
  status: z.enum(['ACTIF', 'INACTIF', 'TOUS']).default('ACTIF'),
  from: z.coerce.date({ message: 'Date de début invalide' }).optional(),
  to: z.coerce.date({ message: 'Date de fin invalide' }).optional(),
  sort: z.enum(['code', 'designation', 'category', 'available']).default('designation'),
  order: z.enum(['asc', 'desc']).default('asc'),
  pageSize: z.coerce.number().int().min(1).max(1000).default(50),
});
export type StockStateQuery = z.infer<typeof stockStateQuery>;

export interface StockStateRow {
  articleId: string;
  code: string;
  designation: string;
  nature: 'CONSOMMABLE' | 'DURABLE';
  status: 'ACTIF' | 'INACTIF';
  categoryName: string;
  unit: string;
  initialStock: number;
  /** Stock au début de la période (= stock initial sans période) */
  openingStock: number;
  totalEntries: number;
  totalExits: number;
  totalAdjustments: number;
  /** Stock disponible à la fin de la période (actuel sans période) */
  availableStock: number;
  minThreshold: number;
  criticalThreshold: number;
  stockState: StockState;
}

/** Fin de journée incluse pour une date sans heure (« au 31/12 » = jusqu'à 23:59:59). */
function endOfDay(d: Date) {
  return d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 ? new Date(d.getTime() + 86_400_000 - 1) : d;
}

/**
 * État du stock calculé directement depuis les mouvements VALIDÉS (les annulés sont exclus) :
 *
 *   Stock disponible = Stock initial + Entrées − Sorties ± Ajustements
 *
 * Avec une période [from, to] :
 *   - stock d'ouverture = stock initial + mouvements antérieurs à `from`
 *   - entrées / sorties / ajustements = mouvements de la période
 *   - stock disponible = stock à la fin de la période
 * Requête SQL paramétrée (aucune concaténation de valeurs saisies).
 */
export async function stockState(q: StockStateQuery) {
  const from = q.from ?? new Date(0);
  const to = q.to ? endOfDay(q.to) : new Date('9999-12-31T00:00:00Z');
  if (from > to) throw AppError.badRequest('La date de début doit précéder la date de fin');

  const search = q.search ? `%${q.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
  const conditions = [
    // Article existant à la fin de la période, ou ayant déjà des mouvements (saisies antidatées)
    Prisma.sql`(a.created_at <= ${to} OR g.article_id IS NOT NULL)`,
    q.status !== 'TOUS' ? Prisma.sql`a.status = ${q.status}::"RecordStatus"` : Prisma.empty,
    q.categoryId ? Prisma.sql`a.category_id = ${q.categoryId}::uuid` : Prisma.empty,
    q.nature ? Prisma.sql`a.nature = ${q.nature}::"ArticleNature"` : Prisma.empty,
    search ? Prisma.sql`(a.code ILIKE ${search} OR a.designation ILIKE ${search} OR a.reference ILIKE ${search})` : Prisma.empty,
  ].filter((c) => c !== Prisma.empty);

  const orderColumn = {
    code: Prisma.sql`code`,
    designation: Prisma.sql`designation`,
    category: Prisma.sql`category_name`,
    available: Prisma.sql`available_stock`,
  }[q.sort];
  const direction = q.order === 'desc' ? Prisma.sql`DESC` : Prisma.sql`ASC`;

  const base = Prisma.sql`
    WITH mv AS (
      SELECT i.article_id,
             m.movement_date,
             m.type,
             CASE WHEN i.direction = 'ENTRANT' THEN i.quantity ELSE -i.quantity END AS delta,
             i.quantity
        FROM stock_movement_items i
        JOIN stock_movements m ON m.id = i.movement_id
       WHERE m.status = 'VALIDE' AND m.movement_date <= ${to}
    ),
    agg AS (
      SELECT article_id,
             COALESCE(SUM(delta) FILTER (WHERE movement_date < ${from}), 0)::int AS before_period,
             COALESCE(SUM(quantity) FILTER (WHERE movement_date >= ${from} AND type = 'ENTREE'), 0)::int AS entries,
             COALESCE(SUM(quantity) FILTER (WHERE movement_date >= ${from} AND type = 'SORTIE'), 0)::int AS exits,
             COALESCE(SUM(delta) FILTER (WHERE movement_date >= ${from} AND type = 'REGULARISATION'), 0)::int AS adjustments
        FROM mv GROUP BY article_id
    ),
    rows AS (
      SELECT a.id AS article_id, a.code, a.designation, a.nature::text AS nature, a.status::text AS status,
             c.name AS category_name, u.abbreviation AS unit,
             a.initial_stock, a.min_threshold, a.critical_threshold,
             (a.initial_stock + COALESCE(g.before_period, 0))::int AS opening_stock,
             COALESCE(g.entries, 0) AS total_entries,
             COALESCE(g.exits, 0) AS total_exits,
             COALESCE(g.adjustments, 0) AS total_adjustments,
             (a.initial_stock + COALESCE(g.before_period, 0) + COALESCE(g.entries, 0) - COALESCE(g.exits, 0) + COALESCE(g.adjustments, 0))::int AS available_stock
        FROM articles a
        JOIN categories c ON c.id = a.category_id
        JOIN units_of_measure u ON u.id = a.unit_of_measure_id
        LEFT JOIN agg g ON g.article_id = a.id
       ${conditions.length ? Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}` : Prisma.empty}
    ),
    stated AS (
      SELECT rows.*,
             CASE WHEN available_stock <= 0 THEN 'RUPTURE'
                  WHEN available_stock <= critical_threshold THEN 'CRITIQUE'
                  WHEN available_stock <= min_threshold THEN 'FAIBLE'
                  ELSE 'NORMAL' END AS stock_state
        FROM rows
    )`;
  const stateFilter = q.stockState ? Prisma.sql`WHERE stock_state = ${q.stockState}` : Prisma.empty;

  const [rows, [totals]] = await Promise.all([
    prisma.$queryRaw<Record<string, unknown>[]>`
      ${base}
      SELECT * FROM stated ${stateFilter}
      ORDER BY ${orderColumn} ${direction}, code ASC
      LIMIT ${q.pageSize} OFFSET ${(q.page - 1) * q.pageSize}`,
    prisma.$queryRaw<Record<string, bigint | number | null>[]>`
      ${base}
      SELECT count(*) AS n,
             COALESCE(SUM(initial_stock), 0) AS initial_stock,
             COALESCE(SUM(opening_stock), 0) AS opening_stock,
             COALESCE(SUM(total_entries), 0) AS total_entries,
             COALESCE(SUM(total_exits), 0) AS total_exits,
             COALESCE(SUM(total_adjustments), 0) AS total_adjustments,
             COALESCE(SUM(available_stock), 0) AS available_stock,
             count(*) FILTER (WHERE stock_state = 'RUPTURE') AS rupture,
             count(*) FILTER (WHERE stock_state = 'CRITIQUE') AS critique,
             count(*) FILTER (WHERE stock_state = 'FAIBLE') AS faible,
             count(*) FILTER (WHERE stock_state = 'NORMAL') AS normal
        FROM stated ${stateFilter}`,
  ]);

  const n = (v: unknown) => Number(v ?? 0);
  const data: StockStateRow[] = rows.map((r) => ({
    articleId: String(r.article_id),
    code: String(r.code),
    designation: String(r.designation),
    nature: r.nature as StockStateRow['nature'],
    status: r.status as StockStateRow['status'],
    categoryName: String(r.category_name),
    unit: String(r.unit),
    initialStock: n(r.initial_stock),
    openingStock: n(r.opening_stock),
    totalEntries: n(r.total_entries),
    totalExits: n(r.total_exits),
    totalAdjustments: n(r.total_adjustments),
    availableStock: n(r.available_stock),
    minThreshold: n(r.min_threshold),
    criticalThreshold: n(r.critical_threshold),
    stockState: r.stock_state as StockState,
  }));

  return {
    data,
    meta: pageMeta(q.page, q.pageSize, n(totals.n)),
    totals: {
      initialStock: n(totals.initial_stock),
      openingStock: n(totals.opening_stock),
      totalEntries: n(totals.total_entries),
      totalExits: n(totals.total_exits),
      totalAdjustments: n(totals.total_adjustments),
      availableStock: n(totals.available_stock),
      byState: { RUPTURE: n(totals.rupture), CRITIQUE: n(totals.critique), FAIBLE: n(totals.faible), NORMAL: n(totals.normal) },
    },
    period: q.from || q.to ? { from: q.from ?? null, to: q.to ? endOfDay(q.to) : null } : null,
  };
}

/**
 * Contrôle de cohérence : solde maintenu par les triggers vs recalcul complet
 * depuis les mouvements. Toute ligne renvoyée signale une anomalie.
 */
export async function integrityCheck() {
  const anomalies = await prisma.$queryRaw<{ article_id: string; code: string; designation: string; available_quantity: number; computed_quantity: number; ecart: number }[]>`
    SELECT article_id, code, designation, available_quantity, computed_quantity, ecart
      FROM v_stock_state WHERE ecart <> 0 ORDER BY code`;
  const [{ n }] = await prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM v_stock_state`;
  return { checkedArticles: Number(n), anomalies, ok: anomalies.length === 0, checkedAt: new Date() };
}
