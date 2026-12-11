/**
 * Règles locales des lignes de bon (entrées, sorties, régularisations, inventaire).
 * Simple confort de saisie : l'API refait toujours tous les contrôles sous verrou.
 */
import type { StockDirection } from '@/types/movements';
import type { Article } from '@/types/stock';

export interface EditableLine {
  article: Article;
  quantity: string;
  unitPrice: string;
  direction: StockDirection;
  /** Inventaire : quantité physiquement comptée (l'écart donne le sens et la quantité) */
  counted?: string;
}

export type LinesMode = 'entry' | 'exit' | 'adjustment';

export const parseQty = (v: string | undefined) => (v !== undefined && /^\d+$/.test(v.trim()) ? Number(v) : NaN);

/** Écart d'inventaire : compté − disponible (positif = ajout, négatif = retrait). */
export const inventoryGap = (l: EditableLine) => parseQty(l.counted) - l.article.quantity;

/** Contrôle local d'une ligne (l'API refait TOUJOURS le contrôle sous verrou). */
export function lineProblem(l: EditableLine, mode: LinesMode, inventory = false, historical = false): string | null {
  if (inventory) {
    const c = parseQty(l.counted);
    if (!Number.isInteger(c)) return 'Quantité comptée requise (entier ≥ 0)';
    if (c === l.article.quantity) return 'Aucun écart : retirez cette ligne';
    return null;
  }
  const q = parseQty(l.quantity);
  if (!Number.isInteger(q) || q <= 0) return 'Quantité entière > 0 requise';
  const out = mode === 'exit' || (mode === 'adjustment' && l.direction === 'SORTANT');
  // Reprise d'historique : le stock actuel ne bouge pas, l'API contrôle la chronologie
  if (out && !historical && q > l.article.quantity) return `Stock insuffisant (disponible : ${l.article.quantity})`;
  if (mode === 'entry' && l.unitPrice.trim() && !/^\d+([.,]\d{1,2})?$/.test(l.unitPrice.trim())) return 'Prix invalide (2 décimales max.)';
  return null;
}

/** Convertit les lignes éditées au format de l'API. */
export function toApiLines(lines: EditableLine[], mode: LinesMode, inventory = false) {
  return lines.map((l) => {
    if (inventory) {
      const gap = inventoryGap(l);
      return { articleId: l.article.id, quantity: Math.abs(gap), direction: gap > 0 ? 'ENTRANT' : 'SORTANT' };
    }
    return {
      articleId: l.article.id,
      quantity: parseQty(l.quantity),
      ...(mode === 'entry' && l.unitPrice.trim() ? { unitPrice: Number(l.unitPrice.replace(',', '.')) } : {}),
      ...(mode === 'adjustment' ? { direction: l.direction } : {}),
    };
  });
}

/**
 * Lignes vues depuis un emplacement : le « disponible » devient le stock de
 * l'article dans cet emplacement (contrôles locaux, inventaire d'un magasin).
 */
export function atLocation(lines: EditableLine[], stock: Map<string, number> | null | undefined): EditableLine[] {
  if (!stock) return lines;
  return lines.map((l) => ({ ...l, article: { ...l.article, quantity: stock.get(l.article.id) ?? 0 } }));
}
