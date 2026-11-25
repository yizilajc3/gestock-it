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
let gesmat2: string;
let fx: Awaited<ReturnType<typeof stockFixture>>;

beforeAll(async () => {
  sa = (await loginAs(app, (await createTestUser('SUPER_ADMIN')).email)).token;
  admin = (await loginAs(app, (await createTestUser('ADMIN')).email)).token;
  gesmat = (await loginAs(app, (await createTestUser('GESMAT')).email)).token;
  gesmat2 = (await loginAs(app, (await createTestUser('GESMAT')).email)).token;
  fx = await stockFixture(app, sa);
});
afterAll(() => prisma.$disconnect());

const exit = (token: string, body: object) => request(app).post('/api/exits').set(bearer(token)).send(body);
const base = () => ({ beneficiaryId: fx.beneficiary.id, reason: 'Dotation du service' });

describe('Sorties de stock', () => {
  it('enregistre une sortie : rattachement repris de la fiche, stock diminué, audit', async () => {
    const a = await fx.article(10);
    const b = await fx.article(4);
    const res = await exit(gesmat, {
      ...base(),
      // Valeurs falsifiées envoyées par le client : elles doivent être ignorées
      departmentId: '00000000-0000-4000-8000-000000000000',
      lines: [{ articleId: a.id, quantity: 3 }, { articleId: b.id, quantity: 4 }],
    });
    expect(res.status).toBe(201);
    const m = res.body.data;
    expect(m.number).toMatch(/^BS-BE-\d{4}-\d{5}$/);
    expect(m).toMatchObject({
      type: 'SORTIE', reason: 'Dotation du service',
      beneficiary: { id: fx.beneficiary.id },
      department: { id: fx.dep.id }, direction: { id: fx.dir.id }, unit: { id: fx.unit.id }, service: { id: fx.service.id },
    });
    expect(m.items.find((i: { articleId: string }) => i.articleId === a.id)).toMatchObject({ stockBefore: 10, stockAfter: 7, direction: 'SORTANT' });
    expect(await fx.stock(a.id)).toBe(7);
    expect(await fx.stock(b.id)).toBe(0); // la dernière unité peut sortir
    expect(await prisma.auditLog.count({ where: { movementRef: m.number, action: 'SORTIE_STOCK' } })).toBe(2);
  });

  it('refuse toute sortie supérieure au disponible et liste chaque article en défaut', async () => {
    const a = await fx.article(2, 'Souris test');
    const b = await fx.article(1, 'Clavier test');
    const c = await fx.article(50);
    const res = await exit(gesmat, { ...base(), lines: [{ articleId: c.id, quantity: 5 }, { articleId: a.id, quantity: 3 }, { articleId: b.id, quantity: 2 }] });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('STOCK_INSUFFISANT');
    expect(res.body.details.lignes).toHaveLength(2);
    expect(res.body.details.lignes.find((l: { articleId: string }) => l.articleId === a.id)).toMatchObject({ disponible: 2, demande: 3 });
    expect(res.body.message).toMatch(/disponible 2, demandé 3/);
    // Rien n'a bougé, pas même la ligne valide
    expect([await fx.stock(a.id), await fx.stock(b.id), await fx.stock(c.id)]).toEqual([2, 1, 50]);
    expect(await prisma.stockMovement.count({ where: { items: { some: { articleId: c.id } } } })).toBe(0);
  });

  it('deux gestionnaires sortent simultanément les dernières unités : une seule sortie passe', async () => {
    const a = await fx.article(5);
    const body = { ...base(), lines: [{ articleId: a.id, quantity: 4 }] };
    const [r1, r2] = await Promise.all([exit(gesmat, body), exit(gesmat2, body)]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 409]);
    expect(await fx.stock(a.id)).toBe(1);
  });

  it('exige bénéficiaire, motif et lignes valides', async () => {
    const a = await fx.article(5);
    const cases = [
      { reason: 'Motif', lines: [{ articleId: a.id, quantity: 1 }] },
      { beneficiaryId: fx.beneficiary.id, lines: [{ articleId: a.id, quantity: 1 }] },
      { ...base(), reason: '  ', lines: [{ articleId: a.id, quantity: 1 }] },
      { ...base(), lines: [] },
      { ...base(), lines: [{ articleId: a.id, quantity: -1 }] },
    ];
    for (const body of cases) expect((await exit(gesmat, body)).status).toBe(400);
  });

  it('refuse un bénéficiaire désactivé ou dont le service est désactivé', async () => {
    const a = await fx.article(5);
    const other = await stockFixture(app, sa);
    await request(app).patch(`/api/beneficiaries/${other.beneficiary.id}/status`).set(bearer(gesmat)).send({ status: 'INACTIF' });
    const r1 = await exit(gesmat, { beneficiaryId: other.beneficiary.id, reason: 'Test', lines: [{ articleId: a.id, quantity: 1 }] });
    expect(r1.status).toBe(400);
    expect(r1.body.message).toMatch(/désactivé/);

    const third = await stockFixture(app, sa);
    await request(app).patch(`/api/services/${third.service.id}/status`).set(bearer(sa)).send({ status: 'INACTIF' });
    const r2 = await exit(gesmat, { beneficiaryId: third.beneficiary.id, reason: 'Test', lines: [{ articleId: a.id, quantity: 1 }] });
    expect(r2.status).toBe(400);
    expect(r2.body.message).toMatch(/rattachement/);
    expect(await fx.stock(a.id)).toBe(5);
  });

  it("l'Administrateur consulte les sorties mais ne peut pas en enregistrer", async () => {
    const a = await fx.article(5);
    expect((await exit(admin, { ...base(), lines: [{ articleId: a.id, quantity: 1 }] })).status).toBe(403);
    expect((await request(app).get('/api/exits').set(bearer(admin))).status).toBe(200);
    expect(await fx.stock(a.id)).toBe(5);
  });

  it('filtre les sorties par bénéficiaire et service, génère le bon PDF', async () => {
    const a = await fx.article(5);
    const m = (await exit(gesmat, { ...base(), lines: [{ articleId: a.id, quantity: 1 }] })).body.data;
    const byBenef = await request(app).get(`/api/exits?beneficiaryId=${fx.beneficiary.id}`).set(bearer(admin));
    expect(byBenef.body.data.some((x: { id: string }) => x.id === m.id)).toBe(true);
    const byService = await request(app).get(`/api/exits?serviceId=${fx.service.id}&search=KALALA`).set(bearer(admin));
    expect(byService.body.data.every((x: { service: { id: string } }) => x.service.id === fx.service.id)).toBe(true);
    const pdf = await request(app).get(`/api/exits/${m.id}/pdf`).set(bearer(admin));
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
  });

  it('une sortie annulée restitue le stock', async () => {
    const a = await fx.article(6);
    const m = (await exit(gesmat, { ...base(), lines: [{ articleId: a.id, quantity: 6 }] })).body.data;
    expect(await fx.stock(a.id)).toBe(0);
    expect((await request(app).post(`/api/exits/${m.id}/cancel`).set(bearer(gesmat)).send({ reason: 'Bénéficiaire erroné' })).status).toBe(200);
    expect(await fx.stock(a.id)).toBe(6);
  });
});
