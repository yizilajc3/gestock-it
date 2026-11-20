import { describe, expect, it } from 'vitest';
import type { Article } from '@/types/stock';
import { inventoryGap, lineProblem, parseQty, toApiLines, type EditableLine } from './lines';

const article = (quantity: number) => ({ id: 'a1', quantity } as Article);
const line = (p: Partial<EditableLine> & { stock?: number }): EditableLine => ({
  article: article(p.stock ?? 10), quantity: '1', unitPrice: '', direction: 'SORTANT', ...p,
});

describe('Quantités saisies', () => {
  it('n’accepte que des entiers positifs', () => {
    expect(parseQty('12')).toBe(12);
    expect(parseQty(' 3 ')).toBe(3);
    for (const v of ['', '1.5', '-2', 'abc', undefined]) expect(parseQty(v)).toBeNaN();
  });
});

describe('Contrôle des lignes', () => {
  it('refuse une quantité nulle ou invalide', () => {
    expect(lineProblem(line({ quantity: '0' }), 'exit')).toMatch(/Quantité/);
    expect(lineProblem(line({ quantity: '' }), 'entry')).toMatch(/Quantité/);
  });

  it('bloque une sortie supérieure au stock disponible', () => {
    expect(lineProblem(line({ quantity: '11', stock: 10 }), 'exit')).toMatch(/disponible : 10/);
    expect(lineProblem(line({ quantity: '10', stock: 10 }), 'exit')).toBeNull();
  });

  it('applique la même règle à une régularisation en retrait, pas en ajout', () => {
    expect(lineProblem(line({ quantity: '5', stock: 2, direction: 'SORTANT' }), 'adjustment')).toMatch(/insuffisant/);
    expect(lineProblem(line({ quantity: '5', stock: 2, direction: 'ENTRANT' }), 'adjustment')).toBeNull();
  });

  it('valide le prix unitaire des entrées (2 décimales maximum)', () => {
    expect(lineProblem(line({ unitPrice: '12,50' }), 'entry')).toBeNull();
    expect(lineProblem(line({ unitPrice: '12.505' }), 'entry')).toMatch(/Prix/);
  });
});

describe('Inventaire', () => {
  it('calcule l’écart entre compté et théorique', () => {
    expect(inventoryGap(line({ stock: 136, counted: '130' }))).toBe(-6);
    expect(inventoryGap(line({ stock: 4, counted: '9' }))).toBe(5);
  });

  it('refuse une ligne sans écart ou sans comptage', () => {
    expect(lineProblem(line({ stock: 7, counted: '7' }), 'adjustment', true)).toMatch(/Aucun écart/);
    expect(lineProblem(line({ stock: 7, counted: '' }), 'adjustment', true)).toMatch(/comptée/);
  });

  it('convertit l’écart en régularisation (sens et quantité)', () => {
    const [retrait] = toApiLines([line({ stock: 136, counted: '130' })], 'adjustment', true);
    expect(retrait).toEqual({ articleId: 'a1', quantity: 6, direction: 'SORTANT' });
    const [ajout] = toApiLines([line({ stock: 4, counted: '9' })], 'adjustment', true);
    expect(ajout).toEqual({ articleId: 'a1', quantity: 5, direction: 'ENTRANT' });
  });
});

describe('Conversion pour l’API', () => {
  it('n’envoie le prix que pour les entrées, et le sens que pour les régularisations', () => {
    expect(toApiLines([line({ quantity: '3', unitPrice: '2,5' })], 'entry')).toEqual([{ articleId: 'a1', quantity: 3, unitPrice: 2.5 }]);
    expect(toApiLines([line({ quantity: '3', unitPrice: '2,5' })], 'exit')).toEqual([{ articleId: 'a1', quantity: 3 }]);
    expect(toApiLines([line({ quantity: '3', direction: 'ENTRANT' })], 'adjustment')).toEqual([{ articleId: 'a1', quantity: 3, direction: 'ENTRANT' }]);
  });
});
