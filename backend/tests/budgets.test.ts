import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { bearer, createTestUser, loginAs } from './helpers/auth';
import { stockFixture } from './helpers/stock';

const app = createApp();
let sa: string;
let admin: string;
let gesmat: string;
let fx: Awaited<ReturnType<typeof stockFixture>>;

beforeAll(async () => {
  sa = (await loginAs(app, (await createTestUser('SUPER_ADMIN')).email)).token;
  admin = (await loginAs(app, (await createTestUser('ADMIN')).email)).token;
  gesmat = (await loginAs(app, (await createTestUser('GESMAT')).email)).token;
  fx = await stockFixture(app, sa);
});
afterAll(() => prisma.$disconnect());

type Budget = 'INVESTISSEMENT' | 'EXPLOITATION';
const article = async (budget: Budget | undefined, initialStock = 10, extra: object = {}) => {
  const r = await request(app).post('/api/articles').set(bearer(sa)).send({
    designation: `Budget ${fx.s} ${Math.random().toString(36).slice(2, 7)}`, categoryId: fx.category.id, unitOfMeasureId: fx.uom.id,
    initialStock, minThreshold: 2, criticalThreshold: 1, budget, ...extra,
  });
  expect(r.status).toBe(201);
  return r.body.data as { id: string; designation: string; budget: Budget };
};
const entry = (lines: { articleId: string; quantity: number; unitPrice?: number }[], budget?: Budget, date?: string) =>
  request(app).post('/api/entries').set(bearer(gesmat)).send({ supplierId: fx.supplier.id, budget, movementDate: date, lines });
const exit = (lines: { articleId: string; quantity: number }[], budget?: Budget, date?: string) =>
  request(app).post('/api/exits').set(bearer(gesmat)).send({ beneficiaryId: fx.beneficiary.id, reason: 'Dotation budget', budget, movementDate: date, lines });

describe('Budgets BI / BE', () => {
  it("crée l'article dans l'espace demandé ; à défaut, un équipement durable va en investissement", async () => {
    expect((await article('INVESTISSEMENT')).budget).toBe('INVESTISSEMENT');
    expect((await article(undefined)).budget).toBe('EXPLOITATION');
    expect((await article(undefined, 0, { nature: 'DURABLE' })).budget).toBe('INVESTISSEMENT');
  });

  it('numérote les bons dans une série propre à chaque budget', async () => {
    const bi = await article('INVESTISSEMENT');
    const be = await article('EXPLOITATION');
    const e1 = await entry([{ articleId: bi.id, quantity: 2 }], 'INVESTISSEMENT');
    const e2 = await entry([{ articleId: be.id, quantity: 2 }]);
    expect(e1.status).toBe(201);
    expect(e1.body.data).toMatchObject({ budget: 'INVESTISSEMENT' });
    expect(e1.body.data.number).toMatch(/^BE-BI-\d{4}-\d{5}$/);
    expect(e2.body.data).toMatchObject({ budget: 'EXPLOITATION' });
    expect(e2.body.data.number).toMatch(/^BE-BE-\d{4}-\d{5}$/);
    const s1 = await exit([{ articleId: bi.id, quantity: 1 }]);
    expect(s1.body.data.number).toMatch(/^BS-BI-\d{4}-\d{5}$/);
  });

  it('refuse un bon qui mélange les deux budgets, ou un article hors de l’espace de saisie', async () => {
    const bi = await article('INVESTISSEMENT');
    const be = await article('EXPLOITATION');
    const mixed = await exit([{ articleId: bi.id, quantity: 1 }, { articleId: be.id, quantity: 1 }]);
    expect(mixed.status).toBe(400);
    expect(mixed.body.code).toBe('BUDGET_MIXTE');
    const wrongSpace = await exit([{ articleId: be.id, quantity: 1 }], 'INVESTISSEMENT');
    expect(wrongSpace.status).toBe(400);
    expect(wrongSpace.body.code).toBe('BUDGET_MIXTE');
    expect(wrongSpace.body.message).toContain(be.designation);
    expect(await fx.stock(be.id)).toBe(10); // rien n'a bougé
  });

  it('la base refuse une ligne d’un autre budget et un bon sans budget, même hors API', async () => {
    const bi = await article('INVESTISSEMENT');
    const be = await article('EXPLOITATION');
    const ok = await entry([{ articleId: bi.id, quantity: 1 }]);
    await expect(prisma.stockMovementItem.create({ data: { movementId: ok.body.data.id, articleId: be.id, direction: 'ENTRANT', quantity: 1 } }))
      .rejects.toThrow(/BUDGET_MIXTE/);
    const user = await prisma.user.findFirstOrThrow();
    await expect(prisma.stockMovement.create({ data: { number: `X-${fx.s}`, type: 'ENTREE', supplierId: fx.supplier.id, movementDate: new Date(), createdById: user.id } }))
      .rejects.toThrow(/BUDGET_REQUIS/);
    // Le budget d'un bon ne peut pas être modifié, même à l'annulation
    await expect(prisma.stockMovement.update({ where: { id: ok.body.data.id }, data: { status: 'ANNULE', budget: 'EXPLOITATION' } }))
      .rejects.toThrow(/MOUVEMENT_IMMUABLE/);
  });

  it('filtre articles, bons, état du stock et alertes par budget', async () => {
    const bi = await article('INVESTISSEMENT', 5, { designation: `Filtre BI ${fx.s}` });
    const be = await article('EXPLOITATION', 5, { designation: `Filtre BE ${fx.s}` });
    await entry([{ articleId: bi.id, quantity: 1 }]);
    await entry([{ articleId: be.id, quantity: 1 }]);
    const search = fx.s; // propre à ce lancement : la base de test garde les articles des lancements précédents
    const arts = await request(app).get('/api/articles').query({ search, budget: 'INVESTISSEMENT' }).set(bearer(admin));
    expect(arts.body.data.map((a: { id: string }) => a.id)).toContain(bi.id);
    expect(arts.body.data.map((a: { id: string }) => a.id)).not.toContain(be.id);
    const lookup = await request(app).get('/api/articles/lookup').query({ q: `Filtre BE ${fx.s}`, budget: 'INVESTISSEMENT' }).set(bearer(admin));
    expect(lookup.body.data).toHaveLength(0);
    const mv = await request(app).get('/api/movements').query({ articleId: be.id, budget: 'INVESTISSEMENT' }).set(bearer(admin));
    expect(mv.body.meta.total).toBe(0);
    const mv2 = await request(app).get('/api/movements').query({ articleId: be.id, budget: 'EXPLOITATION' }).set(bearer(admin));
    expect(mv2.body.meta.total).toBe(1);
    const st = await request(app).get('/api/stock/state').query({ search: `Filtre BI ${fx.s}`, budget: 'EXPLOITATION' }).set(bearer(admin));
    expect(st.body.meta.total).toBe(0);
    const bad = await request(app).get('/api/articles').query({ budget: 'AUTRE' }).set(bearer(admin));
    expect(bad.status).toBe(400);
  });

  it('reclasse un article dans l’autre budget, tracé dans l’audit', async () => {
    const a = await article('EXPLOITATION');
    const r = await request(app).patch(`/api/articles/${a.id}`).set(bearer(sa)).send({ budget: 'INVESTISSEMENT' });
    expect(r.status).toBe(200);
    expect(r.body.data.budget).toBe('INVESTISSEMENT');
    const log = await prisma.auditLog.findFirst({ where: { entityId: a.id, action: 'MODIFICATION' }, orderBy: { createdAt: 'desc' } });
    expect(log?.description).toMatch(/reclassé du budget d'exploitation au budget d'investissement/);
  });
});

describe("Situations d'état", () => {
  it('situation des entrées : quantités, montants, fournisseurs, période', async () => {
    const a = await article('INVESTISSEMENT', 0);
    const b = await article('INVESTISSEMENT', 0);
    await entry([{ articleId: a.id, quantity: 4, unitPrice: 100 }, { articleId: b.id, quantity: 2 }]);
    await entry([{ articleId: a.id, quantity: 1, unitPrice: 120 }]);
    await entry([{ articleId: a.id, quantity: 10, unitPrice: 1 }], undefined, '2025-03-10T09:00:00.000Z'); // hors période
    const r = await request(app).get('/api/situations/entries').query({ budget: 'INVESTISSEMENT', from: '2026-01-01', articleId: a.id }).set(bearer(admin));
    expect(r.status).toBe(200);
    const s = r.body.data;
    expect(s.totals).toMatchObject({ vouchers: 2, quantity: 5, amount: 520, unpricedLines: 0 });
    expect(s.byArticle[0]).toMatchObject({ articleId: a.id, quantity: 5, vouchers: 2, amount: 520, averagePrice: 104 });
    expect(s.bySupplier[0]).toMatchObject({ supplierId: fx.supplier.id, quantity: 5 });
    // Article sans prix : montant partiel signalé
    const all = await request(app).get('/api/situations/entries').query({ budget: 'INVESTISSEMENT', from: '2026-01-01', categoryId: fx.category.id }).set(bearer(admin));
    expect(all.body.data.byArticle.find((x: { articleId: string }) => x.articleId === b.id)).toMatchObject({ quantity: 2, amount: null, unpriced: 1 });
    // L'autre budget ne voit pas ces entrées
    const be = await request(app).get('/api/situations/entries').query({ budget: 'EXPLOITATION', articleId: a.id }).set(bearer(admin));
    expect(be.body.data.totals.vouchers).toBe(0);
  });

  it('situation des sorties : par article, département, service et bénéficiaire, sans les bons annulés', async () => {
    const a = await article('EXPLOITATION', 20);
    await exit([{ articleId: a.id, quantity: 3 }]);
    await exit([{ articleId: a.id, quantity: 2 }]);
    const cancelled = await exit([{ articleId: a.id, quantity: 5 }]);
    await request(app).post(`/api/exits/${cancelled.body.data.id}/cancel`).set(bearer(gesmat)).send({ reason: 'Erreur de saisie du bon' });
    const r = await request(app).get('/api/situations/exits').query({ budget: 'EXPLOITATION', articleId: a.id }).set(bearer(admin));
    const s = r.body.data;
    expect(s.totals).toMatchObject({ vouchers: 2, quantity: 5, beneficiaries: 1 });
    expect(s.byDepartment).toEqual([expect.objectContaining({ id: fx.dep.id, quantity: 5, vouchers: 2 })]);
    expect(s.byService).toEqual([expect.objectContaining({ id: fx.service.id, quantity: 5 })]);
    expect(s.byBeneficiary).toEqual([expect.objectContaining({ beneficiaryId: fx.beneficiary.id, quantity: 5 })]);
    expect(s.lines).toHaveLength(2);
  });

  it('fiche de stock : ouverture, solde progressif et clôture égale au stock réel', async () => {
    const a = await article('EXPLOITATION', 10);
    await entry([{ articleId: a.id, quantity: 5 }], undefined, '2025-06-01T10:00:00.000Z');
    await exit([{ articleId: a.id, quantity: 4 }], undefined, '2026-02-10T10:00:00.000Z');
    await request(app).post('/api/adjustments').set(bearer(gesmat))
      .send({ reason: 'Inventaire annuel du magasin', lines: [{ articleId: a.id, quantity: 1, direction: 'SORTANT' }] });
    const full = await request(app).get(`/api/situations/article/${a.id}`).set(bearer(admin));
    expect(full.body.data).toMatchObject({ opening: 10, closing: 10, totals: { entries: 5, exits: 4, adjustments: -1, movements: 3 } });
    expect(full.body.data.rows.map((r: { balance: number }) => r.balance)).toEqual([15, 11, 10]);
    expect(full.body.data.closing).toBe(await fx.stock(a.id));
    const period = await request(app).get(`/api/situations/article/${a.id}`).query({ from: '2026-01-01', to: '2026-12-31' }).set(bearer(admin));
    expect(period.body.data).toMatchObject({ opening: 15, closing: 10, totals: { entries: 0, exits: 4, adjustments: -1 } });
  });

  it("exercice : BE reporte le stock de fin d'année, BI sépare acquisitions de l'année et reliquat", async () => {
    const a = await article('INVESTISSEMENT', 0, { designation: `Exercice ${fx.s}` });
    await entry([{ articleId: a.id, quantity: 10 }], undefined, '2025-06-01T10:00:00.000Z');
    await exit([{ articleId: a.id, quantity: 4 }], undefined, '2026-03-01T10:00:00.000Z');
    await entry([{ articleId: a.id, quantity: 5 }], undefined, '2026-04-01T10:00:00.000Z');
    const state = async (year: number) => {
      const r = await request(app).get('/api/stock/state').query({ year, budget: 'INVESTISSEMENT', search: `Exercice ${fx.s}` }).set(bearer(admin));
      expect(r.status).toBe(200);
      return r.body;
    };
    const y2025 = await state(2025);
    expect(y2025.period).toEqual({ from: '2025-01-01', to: '2025-12-31' });
    expect(y2025.data[0]).toMatchObject({ openingStock: 0, totalEntries: 10, totalExits: 0, availableStock: 10, periodRemainder: 10, carryOverLeft: 0 });
    const y2026 = await state(2026);
    // Ouverture 2026 = clôture 2025 (report) ; les 4 sorties consomment d'abord le reliquat de 2025
    expect(y2026.data[0]).toMatchObject({ openingStock: 10, totalEntries: 5, totalExits: 4, availableStock: 11, carryOverLeft: 6, periodRemainder: 5 });
    expect(y2026.totals).toMatchObject({ carryOverLeft: 6, periodRemainder: 5 });

    const xlsx = await request(app).get('/api/reports/stock-state.xlsx').query({ year: 2026, budget: 'INVESTISSEMENT', search: `Exercice ${fx.s}` })
      .set(bearer(admin)).buffer(true).parse((r, cb) => { const d: Buffer[] = []; r.on('data', (c: Buffer) => d.push(c)); r.on('end', () => cb(null, Buffer.concat(d))); });
    expect(xlsx.headers['content-disposition']).toBe('attachment; filename="situation-du-stock-bi-exercice-2026.xlsx"');
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsx.body as Buffer);
    const ws = wb.worksheets.filter((w) => w.name !== 'Synthèse')[0];
    expect(String(ws.getCell(1, 1).value)).toMatch(/Situation du stock - exercice 2026$/);
    const headers = (ws.getRow(4).values as unknown[]).slice(1);
    expect(headers).toEqual(expect.arrayContaining(['Reliquat antérieur', 'Acquisitions 2026', 'Stock au 31/12/2026', "Reste de l'exercice 2026", 'Reliquat restant']));
  });

  it('exporte les situations en Excel avec le budget dans le nom et le sous-titre', async () => {
    const res = await request(app).get('/api/reports/situations/exits.xlsx').query({ budget: 'EXPLOITATION', from: '2026-01-01', to: '2026-01-31' })
      .set(bearer(admin)).buffer(true).parse((r, cb) => { const d: Buffer[] = []; r.on('data', (c: Buffer) => d.push(c)); r.on('end', () => cb(null, Buffer.concat(d))); });
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toBe('attachment; filename="situation-des-sorties-be-2026-01-01-au-2026-01-31.xlsx"');
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body as Buffer);
    expect(wb.worksheets.filter((w) => w.name !== 'Synthèse').map((w) => w.name)).toEqual(['Par article', 'Par département', 'Par service', 'Par bénéficiaire', 'Détail']);
    expect(String(wb.worksheets.filter((w) => w.name !== 'Synthèse')[0].getCell(2, 1).value)).toMatch(/^Budget d'exploitation, du 01\/01\/2026 au 31\/01\/2026/);
  });
});
