import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { pageMeta, paginationSchema, searchParam } from '../../utils/pagination';
import { optionalUuid } from '../../utils/schemas';
import { STOCK_STATES, type StockState } from '../articles/articles.schemas';
import { localDateParam, localDayRange } from '../../utils/localDays';
import { budgetParam } from '../../utils/budget';
import { unitCosts, valueOf } from './valuation';

export const stockStateQuery = paginationSchema.extend({
  search: searchParam,
  categoryId: optionalUuid,
  budget: budgetParam,
  nature: z.enum(['CONSOMMABLE', 'DURABLE']).optional(),
  stockState: z.enum(STOCK_STATES).optional(),
  status: z.enum(['ACTIF', 'INACTIF', 'TOUS']).default('ACTIF'),
  /** Journées locales de l'organisation, bornes incluses */
  from: localDateParam('début'),
  to: localDateParam('fin'),
  /** Exercice (année civile) : remplace from / to par le 1er janvier et le 31 décembre */
  year: z.coerce.number().int().min(2000, 'Exercice invalide').max(2100, 'Exercice invalide').optional(),
  sort: z.enum(['designation', 'category', 'available']).default('designation'),
  order: z.enum(['asc', 'desc']).default('asc'),
  pageSize: z.coerce.number().int().min(1).max(1000).default(50),
});
export type StockStateQuery = z.infer<typeof stockStateQuery>;

export interface StockStateRow {
  articleId: string;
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
  /**
   * Répartition du stock de clôture (lecture « exercice » du budget d'investissement) :
   * les sorties consomment d'abord le reliquat des exercices antérieurs (stock d'ouverture).
   */
  carryOverLeft: number;
  /** Reste des acquisitions de la période (stock de clôture − reliquat restant) */
  periodRemainder: number;
  minThreshold: number;
  criticalThreshold: number;
  stockState: StockState;
  /** Coût moyen pondéré des acquisitions (null : article non valorisé) */
  unitCost: number | null;
  /** Valeur du stock disponible au coût moyen */
  stockValue: number | null;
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
  // Journées LOCALES de l'organisation : « au 15/11 » = jusqu'au 15/11 à 23:59:59 heure locale
  if (q.year) q = { ...q, from: `${q.year}-01-01`, to: `${q.year}-12-31` };
  const range = await localDayRange(q.from, q.to);
  const from = range?.gte ?? new Date(0);
  const to = range?.lte ?? new Date('9999-12-31T00:00:00Z');

  const search = q.search ? `%${q.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
  const conditions = [
    // Article existant à la fin de la période, ou ayant déjà des mouvements (saisies antidatées)
    Prisma.sql`(a.created_at <= ${to} OR g.article_id IS NOT NULL)`,
    q.status !== 'TOUS' ? Prisma.sql`a.status = ${q.status}` : Prisma.empty,
    q.categoryId ? Prisma.sql`a.category_id = ${q.categoryId}` : Prisma.empty,
    q.nature ? Prisma.sql`a.nature = ${q.nature}` : Prisma.empty,
    q.budget ? Prisma.sql`a.budget = ${q.budget}` : Prisma.empty,
    // Collation utf8mb4_unicode_ci : recherche insensible à la casse et aux accents
    search ? Prisma.sql`(a.designation LIKE ${search} OR a.reference LIKE ${search})` : Prisma.empty,
  ].filter((c) => c !== Prisma.empty);

  const orderColumn = {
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
             COALESCE(SUM(CASE WHEN movement_date < ${from} THEN delta END), 0) AS before_period,
             COALESCE(SUM(CASE WHEN movement_date >= ${from} AND type = 'ENTREE' THEN quantity END), 0) AS entries,
             COALESCE(SUM(CASE WHEN movement_date >= ${from} AND type = 'SORTIE' THEN quantity END), 0) AS exits,
             COALESCE(SUM(CASE WHEN movement_date >= ${from} AND type = 'REGULARISATION' THEN delta END), 0) AS adjustments
        FROM mv GROUP BY article_id
    ),
    article_rows AS (
      SELECT a.id AS article_id, a.designation, a.nature AS nature, a.status AS status,
             c.name AS category_name, u.abbreviation AS unit,
             a.initial_stock, a.min_threshold, a.critical_threshold,
             (a.initial_stock + COALESCE(g.before_period, 0)) AS opening_stock,
             COALESCE(g.entries, 0) AS total_entries,
             COALESCE(g.exits, 0) AS total_exits,
             COALESCE(g.adjustments, 0) AS total_adjustments,
             (a.initial_stock + COALESCE(g.before_period, 0) + COALESCE(g.entries, 0) - COALESCE(g.exits, 0) + COALESCE(g.adjustments, 0)) AS available_stock
        FROM articles a
        JOIN categories c ON c.id = a.category_id
        JOIN units_of_measure u ON u.id = a.unit_of_measure_id
        LEFT JOIN agg g ON g.article_id = a.id
       ${conditions.length ? Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}` : Prisma.empty}
    ),
    split AS (
      SELECT article_rows.*,
             -- Les sorties nettes (sorties - régularisations) consomment d'abord le reliquat d'ouverture
             GREATEST(0, LEAST(available_stock, opening_stock - GREATEST(0, total_exits - total_adjustments))) AS carry_over_left
        FROM article_rows
    ),
    stated AS (
      SELECT split.*,
             available_stock - carry_over_left AS period_remainder,
             CASE WHEN available_stock <= 0 THEN 'RUPTURE'
                  WHEN available_stock <= critical_threshold THEN 'CRITIQUE'
                  WHEN available_stock <= min_threshold THEN 'FAIBLE'
                  ELSE 'NORMAL' END AS stock_state
        FROM split
    )`;
  const stateFilter = q.stockState ? Prisma.sql`WHERE stock_state = ${q.stockState}` : Prisma.empty;

  const [rows, [totals]] = await Promise.all([
    prisma.$queryRaw<Record<string, unknown>[]>`
      ${base}
      SELECT * FROM stated ${stateFilter}
      ORDER BY ${orderColumn} ${direction}, designation ASC, article_id ASC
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
             COALESCE(SUM(carry_over_left), 0) AS carry_over_left,
             COALESCE(SUM(period_remainder), 0) AS period_remainder,
             SUM(stock_state = 'RUPTURE') AS rupture,
             SUM(stock_state = 'CRITIQUE') AS critique,
             SUM(stock_state = 'FAIBLE') AS faible,
             SUM(stock_state = 'NORMAL') AS normal
        FROM stated ${stateFilter}`,
  ]);

  const n = (v: unknown) => Number(v ?? 0);
  const mapped = rows.map((r) => ({
    articleId: String(r.article_id),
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
    carryOverLeft: n(r.carry_over_left),
    periodRemainder: n(r.period_remainder),
    minThreshold: n(r.min_threshold),
    criticalThreshold: n(r.critical_threshold),
    stockState: r.stock_state as StockState,
  }));
  // Valorisation au coût moyen pondéré des acquisitions
  const costs = await unitCosts({ articleIds: mapped.map((r) => r.articleId) });
  const data: StockStateRow[] = mapped.map((r) => {
    const unitCost = costs.get(r.articleId) ?? null;
    return { ...r, unitCost, stockValue: valueOf(r.availableStock, unitCost) };
  }) as StockStateRow[];
  const pageValue = Math.round(data.reduce((sum, r) => sum + (r.stockValue ?? 0), 0) * 100) / 100;

  return {
    data,
    meta: pageMeta(q.page, q.pageSize, n(totals.n)),
    totals: {
      /** Valeur des articles de la page (toutes les lignes avec pageSize élevé, comme les exports) */
      stockValue: pageValue,
      initialStock: n(totals.initial_stock),
      openingStock: n(totals.opening_stock),
      totalEntries: n(totals.total_entries),
      totalExits: n(totals.total_exits),
      totalAdjustments: n(totals.total_adjustments),
      availableStock: n(totals.available_stock),
      carryOverLeft: n(totals.carry_over_left),
      periodRemainder: n(totals.period_remainder),
      byState: { RUPTURE: n(totals.rupture), CRITIQUE: n(totals.critique), FAIBLE: n(totals.faible), NORMAL: n(totals.normal) },
    },
    /** Bornes telles que saisies (AAAA-MM-JJ, dates locales) : affichage sans décalage de fuseau */
    period: q.from || q.to ? { from: q.from ?? null, to: q.to ?? null } : null,
    /** Exercice demandé (année civile) */
    year: q.year ?? null,
  };
}

/**
 * Contrôle de cohérence : solde maintenu par les triggers vs recalcul complet
 * depuis les mouvements. Toute ligne renvoyée signale une anomalie.
 */
export async function integrityCheck() {
  const anomalies = await prisma.$queryRaw<{ article_id: string; designation: string; available_quantity: number; computed_quantity: number; ecart: number }[]>`
    SELECT article_id, designation, available_quantity, computed_quantity, ecart
      FROM v_stock_state WHERE ecart <> 0 ORDER BY designation`;
  const [{ n }] = await prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM v_stock_state`;
  // Stock par emplacement : la somme des emplacements doit égaler le stock total
  const locationGaps = await prisma.$queryRaw<{ article_id: string; designation: string; total: number; par_emplacement: number }[]>`
    SELECT a.id AS article_id, a.designation, b.quantity AS total, CAST(COALESCE(SUM(l.quantity), 0) AS SIGNED) AS par_emplacement
      FROM articles a
      JOIN stock_balances b ON b.article_id = a.id
      LEFT JOIN stock_location_balances l ON l.article_id = a.id
     GROUP BY a.id, a.designation, b.quantity
    HAVING total <> par_emplacement
     ORDER BY a.designation`;
  const locationAnomalies = locationGaps.map((g) => ({ ...g, total: Number(g.total), par_emplacement: Number(g.par_emplacement) }));
  return {
    checkedArticles: Number(n), anomalies, locationAnomalies,
    ok: anomalies.length === 0 && locationAnomalies.length === 0, checkedAt: new Date(),
  };
}
