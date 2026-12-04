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

const article = async (budget: 'INVESTISSEMENT' | 'EXPLOITATION', stock = 50) => {
  const r = await request(app).post('/api/articles').set(bearer(sa)).send({
    designation: `Affectation ${fx.s} ${Math.random().toString(36).slice(2, 7)}`, categoryId: fx.category.id, unitOfMeasureId: fx.uom.id,
    initialStock: stock, minThreshold: 0, criticalThreshold: 0, budget,
  });
  expect(r.status).toBe(201);
  return r.body.data as { id: string; designation: string };
};
const plan = (token: string, body: object) => request(app).post('/api/allocations').set(bearer(token)).send(body);
const exit = (articleId: string, quantity: number, date?: string) =>
  request(app).post('/api/exits').set(bearer(gesmat)).send({ beneficiaryId: fx.beneficiary.id, reason: 'Affectation prévue', movementDate: date, lines: [{ articleId, quantity }] });
const indicator = (year: number, budget?: string) =>
  request(app).get('/api/allocations').query({ year, budget, departmentId: fx.dep.id }).set(bearer(admin));

describe('Affectations : prévu / fait', () => {
  it('calcule le fait depuis les sorties validées, le reste, le dépassement et le hors plan', async () => {
    const a = await article('INVESTISSEMENT');
    const b = await article('INVESTISSEMENT');
    const c = await article('INVESTISSEMENT');
    expect((await plan(gesmat, { year: 2026, articleId: a.id, departmentId: fx.dep.id, quantity: 10 })).status).toBe(201);
    expect((await plan(gesmat, { year: 2026, articleId: b.id, departmentId: fx.dep.id, quantity: 4 })).status).toBe(201);
    await exit(a.id, 6, '2026-03-01T10:00:00.000Z');
    await exit(b.id, 5, '2026-03-02T10:00:00.000Z'); // dépasse le prévu
    await exit(c.id, 2, '2026-03-03T10:00:00.000Z'); // hors plan
    await exit(a.id, 3, '2025-12-15T10:00:00.000Z'); // autre exercice : ignorée
    const cancelled = await exit(a.id, 1, '2026-03-04T10:00:00.000Z');
    await request(app).post(`/api/exits/${cancelled.body.data.id}/cancel`).set(bearer(gesmat)).send({ reason: 'Erreur de saisie du bon' });

    const r = await indicator(2026, 'INVESTISSEMENT');
    expect(r.status).toBe(200);
    const d = r.body.data.byDepartment[0];
    expect(d).toMatchObject({ departmentId: fx.dep.id, planned: 14, done: 11, covered: 10, remaining: 4, outOfPlan: 2, lines: 2, linesCompleted: 1 });
    expect(d.rate).toBe(71.4); // 10 / 14 : le dépassement de b ne compense pas le retard de a
    expect(d.items.find((l: { articleId: string }) => l.articleId === a.id)).toMatchObject({ planned: 10, done: 6, remaining: 4, excess: 0, rate: 60 });
    expect(d.items.find((l: { articleId: string }) => l.articleId === b.id)).toMatchObject({ planned: 4, done: 5, remaining: 0, excess: 1, rate: 100 });
    expect(d.outOfPlanItems).toEqual([expect.objectContaining({ articleId: c.id, done: 2 })]);
    // L'espace BE ne voit pas ce plan
    expect((await indicator(2026, 'EXPLOITATION')).body.data.totals.planned).toBe(0);
  });

  it('refuse un doublon, une quantité nulle, et réserve la saisie au GESMAT et au Super Admin', async () => {
    const a = await article('EXPLOITATION');
    expect((await plan(sa, { year: 2026, articleId: a.id, departmentId: fx.dep.id, quantity: 3 })).status).toBe(201);
    const dup = await plan(gesmat, { year: 2026, articleId: a.id, departmentId: fx.dep.id, quantity: 2 });
    expect(dup.status).toBe(409);
    expect((await plan(gesmat, { year: 2026, articleId: a.id, departmentId: fx.dep.id, quantity: 0 })).status).toBe(400);
    expect((await plan(admin, { year: 2027, articleId: a.id, departmentId: fx.dep.id, quantity: 1 })).status).toBe(403);
    await expect(prisma.allocationPlan.create({ data: { year: 2030, articleId: a.id, departmentId: fx.dep.id, quantity: -1 } })).rejects.toThrow();
  });

  it('modifie et retire une ligne du plan, avec une trace dans l’audit', async () => {
    const a = await article('EXPLOITATION');
    const created = await plan(gesmat, { year: 2026, articleId: a.id, departmentId: fx.dep.id, quantity: 3 });
    const id = created.body.data.id;
    const up = await request(app).patch(`/api/allocations/${id}`).set(bearer(gesmat)).send({ quantity: 8 });
    expect(up.status).toBe(200);
    expect(up.body.data.quantity).toBe(8);
    expect((await request(app).delete(`/api/allocations/${id}`).set(bearer(gesmat))).status).toBe(200);
    const logs = await prisma.auditLog.findMany({ where: { entityId: id, category: 'AFFECTATION' }, orderBy: { createdAt: 'asc' } });
    expect(logs.map((l) => l.action)).toEqual(['CREATION', 'MODIFICATION', 'SUPPRESSION']);
    expect(logs[1].description).toMatch(/3 → 8/);
  });

  it("exporte l'indicateur en Excel (par département, détail, hors plan)", async () => {
    const res = await request(app).get('/api/reports/allocations.xlsx').query({ year: 2026, budget: 'INVESTISSEMENT' })
      .set(bearer(admin)).buffer(true).parse((r, cb) => { const d: Buffer[] = []; r.on('data', (c: Buffer) => d.push(c)); r.on('end', () => cb(null, Buffer.concat(d))); });
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toBe('attachment; filename="affectations-bi-exercice-2026.xlsx"');
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body as Buffer);
    expect(wb.worksheets.filter((w) => w.name !== 'Synthèse').map((w) => w.name)).toEqual(['Par département', 'Détail', 'Hors plan']);
  });
});
