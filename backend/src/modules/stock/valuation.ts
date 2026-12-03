import { Prisma, type Budget } from '@prisma/client';
import { prisma } from '../../config/prisma';

/**
 * Valorisation au coût moyen pondéré des acquisitions (CMP) :
 *
 *   CMP = (stock initial × coût initial + Σ quantités entrées × prix unitaires)
 *         ÷ (stock initial valorisé + Σ quantités entrées valorisées)
 *
 * Seules les entrées fournisseurs validées et chiffrées comptent (les retours
 * d'équipements reviennent au coût moyen, sans le modifier). Valeur du stock
 * = stock disponible × CMP. Un article sans aucun prix n'est pas valorisé (null).
 */
const round2 = (n: number) => Math.round(n * 100) / 100;

export async function unitCosts(filter: { articleIds?: string[]; budget?: Budget } = {}): Promise<Map<string, number | null>> {
  const rows = await prisma.$queryRaw<{ id: string; val: unknown; qty: unknown }[]>`
    SELECT a.id,
           COALESCE(a.initial_stock * a.initial_unit_cost, 0) + COALESCE(e.val, 0) AS val,
           (CASE WHEN a.initial_unit_cost IS NULL THEN 0 ELSE a.initial_stock END) + COALESCE(e.qty, 0) AS qty
      FROM articles a
      LEFT JOIN (
        SELECT i.article_id, SUM(i.quantity * i.unit_price) AS val, SUM(i.quantity) AS qty
          FROM stock_movement_items i
          JOIN stock_movements m ON m.id = i.movement_id
         WHERE m.type = 'ENTREE' AND m.status = 'VALIDE' AND m.supplier_id IS NOT NULL AND i.unit_price IS NOT NULL
         GROUP BY i.article_id
      ) e ON e.article_id = a.id
     WHERE 1 = 1
       ${filter.articleIds?.length ? Prisma.sql`AND a.id IN (${Prisma.join(filter.articleIds)})` : Prisma.empty}
       ${filter.budget ? Prisma.sql`AND a.budget = ${filter.budget}` : Prisma.empty}`;
  return new Map(rows.map((r) => {
    const qty = Number(r.qty);
    return [r.id, qty > 0 ? round2(Number(r.val) / qty) : null];
  }));
}

/** Valeur d'une quantité au CMP (null si l'article n'est pas valorisé). */
export const valueOf = (quantity: number, unitCost: number | null | undefined) =>
  unitCost === null || unitCost === undefined ? null : round2(quantity * unitCost);

/** Valeur totale du stock actuel d'un budget (articles actifs), et nombre d'articles non valorisés. */
export async function stockValue(budget?: Budget) {
  const [costs, balances] = await Promise.all([
    unitCosts({ budget }),
    prisma.article.findMany({ where: { status: 'ACTIF', ...(budget ? { budget } : {}) }, select: { id: true, balance: { select: { quantity: true } } } }),
  ]);
  let total = 0;
  let unvalued = 0;
  for (const a of balances) {
    const v = valueOf(a.balance?.quantity ?? 0, costs.get(a.id));
    if (v === null) { if ((a.balance?.quantity ?? 0) > 0) unvalued += 1; } else total += v;
  }
  return { value: round2(total), unvalued };
}
