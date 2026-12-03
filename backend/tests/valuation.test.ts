import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { bearer, createTestUser, loginAs } from './helpers/auth';
import { stockFixture } from './helpers/stock';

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

const setRequire = (value: boolean) => prisma.systemSetting.upsert({ where: { key: 'stock.requireEntryPrice' }, update: { value }, create: { key: 'stock.requireEntryPrice', value } });
const article = async (initialStock: number, initialUnitCost?: number) =>
  (await request(app).post('/api/articles').set(bearer(sa)).send({
    designation: `Valeur ${fx.s} ${Math.random().toString(36).slice(2, 7)}`, categoryId: fx.category.id, unitOfMeasureId: fx.uom.id,
    initialStock, initialUnitCost, minThreshold: 0, criticalThreshold: 0, budget: 'EXPLOITATION',
  })).body.data as { id: string; designation: string };
const entry = (lines: object[], date?: string) => request(app).post('/api/entries').set(bearer(gesmat)).send({ supplierId: fx.supplier.id, movementDate: date, lines });

describe('Valorisation du stock', () => {
  it("exige le prix d'achat quand la règle est active", async () => {
    const a = await article(0);
    await setRequire(true);
    try {
      const r = await entry([{ articleId: a.id, quantity: 2 }]);
      expect(r.status).toBe(400);
      expect(r.body.code).toBe('PRIX_REQUIS');
      expect((await entry([{ articleId: a.id, quantity: 2, unitPrice: 5 }])).status).toBe(201);
    } finally {
      await setRequire(false);
    }
  });

  it('valorise au coût moyen pondéré : stock initial chiffré et entrées chiffrées', async () => {
    // 10 × 4,00 au départ, puis 30 × 6,00 : CMP = (40 + 180) / 40 = 5,50
    const a = await article(10, 4);
    await entry([{ articleId: a.id, quantity: 30, unitPrice: 6 }]);
    await request(app).post('/api/exits').set(bearer(gesmat)).send({ beneficiaryId: fx.beneficiary.id, reason: 'Dotation', lines: [{ articleId: a.id, quantity: 12 }] });
    const r = await request(app).get('/api/stock/state').query({ search: a.designation, budget: 'EXPLOITATION' }).set(bearer(sa));
    expect(r.status).toBe(200);
    expect(r.body.data[0]).toMatchObject({ availableStock: 28, unitCost: 5.5, stockValue: 154 });
    // Un article sans aucun prix n'est pas valorisé
    const b = await article(3);
    const rb = await request(app).get('/api/stock/state').query({ search: b.designation, budget: 'EXPLOITATION' }).set(bearer(sa));
    expect(rb.body.data[0]).toMatchObject({ unitCost: null, stockValue: null });
    const dash = await request(app).get('/api/analytics/dashboard').query({ budget: 'EXPLOITATION' }).set(bearer(sa));
    expect(dash.body.data.kpis.stockValue).toBeGreaterThanOrEqual(154);
  });
});

describe('Enveloppes budgétaires', () => {
  it("compare la dotation de l'exercice aux acquisitions valorisées", async () => {
    // Exercice ancien et isolé pour ne compter que les entrées du test
    const year = 2001 + Math.floor(Math.random() * 15);
    const a = await article(0);
    const before = (await request(app).get('/api/budget-envelopes').query({ year, budget: 'EXPLOITATION' }).set(bearer(sa))).body.data;
    await entry([{ articleId: a.id, quantity: 4, unitPrice: 25 }], `${year}-03-10T10:00:00Z`);
    await entry([{ articleId: a.id, quantity: 1 }], `${year}-05-10T10:00:00Z`); // sans prix : signalée
    // Montant propre à cette exécution : la base de test est conservée d'une exécution à l'autre
    const amount = 1000 + Math.floor(Math.random() * 100_000);
    expect((await request(app).put('/api/budget-envelopes').set(bearer(gesmat)).send({ year, budget: 'EXPLOITATION', amount, note: 'Dotation de test' })).status).toBe(200);
    const r = (await request(app).get('/api/budget-envelopes').query({ year, budget: 'EXPLOITATION' }).set(bearer(sa))).body.data;
    expect(r.envelope.amount).toBe(amount);
    expect(r.spent).toBe(before.spent + 100);
    expect(r.remaining).toBe(amount - r.spent);
    expect(r.unpricedLines).toBeGreaterThanOrEqual(1);
    expect(r.byMonth[2]).toBeGreaterThanOrEqual(100);
    // L'Administrateur consulte mais ne fixe pas la dotation
    const admin = (await loginAs(app, (await createTestUser('ADMIN')).email)).token;
    expect((await request(app).put('/api/budget-envelopes').set(bearer(admin)).send({ year, budget: 'EXPLOITATION', amount: 5 })).status).toBe(403);
  });
});
