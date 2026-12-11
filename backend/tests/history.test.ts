import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { bearer, createTestUser, loginAs } from './helpers/auth';
import { stockFixture } from './helpers/stock';

/**
 * Reprise d'historique : bons d'avant la mise en service, saisis avec leur vraie date.
 * Le stock actuel (saisi à la création de l'article) ne bouge pas ; le stock de départ
 * de l'article est recalculé et la chronologie reconstituée ne passe jamais sous zéro.
 */
const app = createApp();
let sa: string;
let gesmat: string;
let fx: Awaited<ReturnType<typeof stockFixture>>;

beforeAll(async () => {
  sa = (await loginAs(app, (await createTestUser('SUPER_ADMIN')).email)).token;
  gesmat = (await loginAs(app, (await createTestUser('GESMAT')).email)).token;
  fx = await stockFixture(app, sa);
});
afterAll(() => prisma.$disconnect());

const year = new Date().getFullYear();
const on = (month: number, day: number) => new Date(Date.UTC(year, month - 1, day, 9)).toISOString();
const entry = (articleId: string, quantity: number, movementDate?: string, historical = true) =>
  request(app).post('/api/entries').set(bearer(gesmat))
    .send({ supplierId: fx.supplier.id, historical, movementDate, lines: [{ articleId, quantity, unitPrice: 1000 }] });
const exit = (articleId: string, quantity: number, movementDate?: string, historical = true) =>
  request(app).post('/api/exits').set(bearer(gesmat))
    .send({ beneficiaryId: fx.beneficiary.id, reason: 'Dotation antérieure', historical, movementDate, lines: [{ articleId, quantity }] });
const initialOf = async (id: string) => (await prisma.article.findUniqueOrThrow({ where: { id } })).initialStock;
const ecartOf = async (id: string) =>
  Number((await prisma.$queryRaw<{ ecart: bigint }[]>`SELECT ecart FROM v_stock_state WHERE article_id = ${id}`)[0].ecart);

describe("Reprise d'historique", () => {
  it('garde le stock actuel, recalcule le stock de départ et numérote dans l’année du bon', async () => {
    const a = await fx.article(10);

    const e = await entry(a.id, 4, on(1, 20));
    expect(e.status).toBe(201);
    expect(e.body.data).toMatchObject({ isHistorical: true, type: 'ENTREE' });
    expect(e.body.data.number).toMatch(new RegExp(`^BE-BE-${year}-\\d{5}$`));
    expect(new Date(e.body.data.movementDate).toISOString()).toBe(on(1, 20));

    const s = await exit(a.id, 3, on(2, 10));
    expect(s.status).toBe(201);

    expect(await fx.stock(a.id)).toBe(10); // stock réel inchangé
    expect(await initialOf(a.id)).toBe(9); // 10 - 4 + 3
    expect(await ecartOf(a.id)).toBe(0); // départ + mouvements = stock actuel
    expect(await prisma.stockLocationBalance.aggregate({ where: { articleId: a.id }, _sum: { quantity: true } }))
      .toMatchObject({ _sum: { quantity: 10 } });

    // Fiche de stock : départ reconstitué, puis la chronologie, jusqu'au stock actuel
    const card = await request(app).get(`/api/situations/article/${a.id}`).set(bearer(gesmat));
    expect(card.body.data.opening).toBe(9);
    expect(card.body.data.rows.map((r: { balance: number }) => r.balance)).toEqual([13, 10]);

    const audit = await prisma.auditLog.findFirst({ where: { movementRef: e.body.data.number } });
    expect(audit?.description).toMatch(/reprise d'historique, stock actuel inchangé/);
  });

  it('accepte une sortie reprise même si le stock actuel est nul', async () => {
    const a = await fx.article(0);
    const s = await exit(a.id, 2, on(1, 5));
    expect(s.status).toBe(201);
    expect(await fx.stock(a.id)).toBe(0);
    expect(await initialOf(a.id)).toBe(2);
  });

  it('refuse une chronologie impossible, au départ comme en cours de route, sans rien modifier', async () => {
    const a = await fx.article(5);
    // Une entrée de 8 voudrait dire un stock de départ de -3
    const r1 = await entry(a.id, 8, on(2, 1));
    expect(r1.status).toBe(409);
    expect(r1.body.code).toBe('CHRONOLOGIE_NEGATIVE');
    expect(r1.body.message).toMatch(/au départ/);

    // Sortie de 9 le 15/01 : départ 14. Une entrée de 12 le 20/01 donnerait 2 - 9 = -7 le 15/01
    expect((await exit(a.id, 9, on(1, 15))).status).toBe(201);
    const r2 = await entry(a.id, 12, on(1, 20));
    expect(r2.status).toBe(409);
    expect(r2.body.code).toBe('CHRONOLOGIE_NEGATIVE');
    expect(r2.body.message).toMatch(/15\/01/);

    // Dans l'ordre conseillé (sorties d'abord), la même entrée passe si elle est datée avant
    expect((await entry(a.id, 12, on(1, 10))).status).toBe(201);
    expect(await initialOf(a.id)).toBe(2);
    expect(await fx.stock(a.id)).toBe(5);
  });

  it('est réservée aux mouvements antérieurs à la création de l’article et exige la date', async () => {
    const a = await fx.article(5);
    const late = await entry(a.id, 1, new Date().toISOString());
    expect(late.status).toBe(400);
    expect(late.body.code).toBe('REPRISE_TROP_RECENTE');
    expect((await entry(a.id, 1, undefined)).status).toBe(400);
    expect(await initialOf(a.id)).toBe(5);
  });

  it("l'annulation d'une reprise rend le stock de départ, sans toucher au stock actuel", async () => {
    const a = await fx.article(10);
    const e = await entry(a.id, 4, on(3, 1));
    expect(await initialOf(a.id)).toBe(6);
    const c = await request(app).post(`/api/entries/${e.body.data.id}/cancel`).set(bearer(gesmat)).send({ reason: 'Erreur de saisie de la reprise' });
    expect(c.status).toBe(200);
    expect(await initialOf(a.id)).toBe(10);
    expect(await fx.stock(a.id)).toBe(10);
    expect(await ecartOf(a.id)).toBe(0);
  });

  it("refuse l'annulation d'une sortie reprise qui rendrait la chronologie négative", async () => {
    const a = await fx.article(0);
    const s = await exit(a.id, 6, on(1, 5)); // départ 6
    expect((await entry(a.id, 6, on(1, 2))).status).toBe(201); // départ 0 : +6 le 02/01, -6 le 05/01
    const c = await request(app).post(`/api/exits/${s.body.data.id}/cancel`).set(bearer(gesmat)).send({ reason: 'Annulation de la reprise' });
    expect(c.status).toBe(409);
    expect(await initialOf(a.id)).toBe(0);
  });

  it('un bon normal antidaté modifie toujours le stock, et le stock initial reste figé en base', async () => {
    const a = await fx.article(10);
    expect((await exit(a.id, 2, on(1, 5), false)).status).toBe(201);
    expect(await fx.stock(a.id)).toBe(8);
    expect(await initialOf(a.id)).toBe(10);
    await expect(prisma.$executeRaw`UPDATE articles SET initial_stock = 99 WHERE id = ${a.id}`).rejects.toThrow(/STOCK_INITIAL_FIGE/);
  });
});
