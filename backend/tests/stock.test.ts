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

const post = (path: string, body: object) => request(app).post(`/api/${path}`).set(bearer(gesmat)).send(body);
const state = (query: string) => request(app).get(`/api/stock/state?categoryId=${fx.category.id}&${query}`).set(bearer(admin));

describe('Régularisations (inventaire)', () => {
  it('ajoute et retire du stock avec justification, tracé dans l’audit', async () => {
    const a = await fx.article(10);
    const b = await fx.article(3);
    const res = await post('adjustments', {
      reason: 'Inventaire du 30/11 : écarts constatés',
      lines: [{ articleId: a.id, quantity: 2, direction: 'SORTANT' }, { articleId: b.id, quantity: 5, direction: 'ENTRANT' }],
    });
    expect(res.status).toBe(201);
    expect(res.body.data.number).toMatch(/^RG-BE-\d{4}-\d{5}$/);
    expect(await fx.stock(a.id)).toBe(8);
    expect(await fx.stock(b.id)).toBe(8);
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { movementRef: res.body.data.number, articleId: a.id } });
    expect(audit).toMatchObject({ action: 'REGULARISATION', quantityBefore: 10, quantityAfter: 8, reason: 'Inventaire du 30/11 : écarts constatés' });
  });

  it('exige une justification détaillée et refuse un retrait supérieur au stock', async () => {
    const a = await fx.article(2);
    expect((await post('adjustments', { reason: 'Écart', lines: [{ articleId: a.id, quantity: 1, direction: 'SORTANT' }] })).status).toBe(400);
    expect((await post('adjustments', { reason: 'Inventaire annuel', lines: [{ articleId: a.id, quantity: 1 }] })).status).toBe(400);
    const res = await post('adjustments', { reason: 'Inventaire annuel 2026', lines: [{ articleId: a.id, quantity: 3, direction: 'SORTANT' }] });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('STOCK_INSUFFISANT');
    expect(await fx.stock(a.id)).toBe(2);
  });

  it("l'Administrateur ne peut pas régulariser", async () => {
    const a = await fx.article(2);
    const res = await request(app).post('/api/adjustments').set(bearer(admin)).send({ reason: 'Tentative interdite', lines: [{ articleId: a.id, quantity: 1, direction: 'ENTRANT' }] });
    expect(res.status).toBe(403);
  });
});

describe('État du stock', () => {
  it('applique la formule initial + entrées − sorties ± ajustements, sans les mouvements annulés', async () => {
    const a = await fx.article(10, `Formule ${fx.s}`);
    await post('entries', { supplierId: fx.supplier.id, lines: [{ articleId: a.id, quantity: 7 }] });
    await post('exits', { beneficiaryId: fx.beneficiary.id, reason: 'Dotation', lines: [{ articleId: a.id, quantity: 4 }] });
    await post('adjustments', { reason: 'Inventaire : 1 unité cassée', lines: [{ articleId: a.id, quantity: 1, direction: 'SORTANT' }] });
    const cancelled = (await post('exits', { beneficiaryId: fx.beneficiary.id, reason: 'Erreur', lines: [{ articleId: a.id, quantity: 5 }] })).body.data;
    await post(`exits/${cancelled.id}/cancel`, { reason: 'Sortie saisie par erreur' });

    const res = await state(`search=${encodeURIComponent(`Formule ${fx.s}`)}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({
      initialStock: 10, openingStock: 10, totalEntries: 7, totalExits: 4, totalAdjustments: -1, availableStock: 12, stockState: 'NORMAL',
    });
    // Le recalcul correspond toujours au solde maintenu par la base
    expect(await fx.stock(a.id)).toBe(12);
  });

  it('calcule l’ouverture et les mouvements d’une période', async () => {
    const a = await fx.article(0, `Période ${fx.s}`);
    await post('entries', { supplierId: fx.supplier.id, movementDate: '2026-01-10T09:00:00Z', lines: [{ articleId: a.id, quantity: 20 }] });
    await post('exits', { beneficiaryId: fx.beneficiary.id, reason: 'Janvier', movementDate: '2026-01-20T09:00:00Z', lines: [{ articleId: a.id, quantity: 5 }] });
    await post('exits', { beneficiaryId: fx.beneficiary.id, reason: 'Février', movementDate: '2026-02-05T09:00:00Z', lines: [{ articleId: a.id, quantity: 3 }] });
    await post('entries', { supplierId: fx.supplier.id, movementDate: '2026-03-01T09:00:00Z', lines: [{ articleId: a.id, quantity: 4 }] });

    const feb = await state(`search=${encodeURIComponent(`Période ${fx.s}`)}&from=2026-02-01&to=2026-02-28`);
    expect(feb.body.data[0]).toMatchObject({ openingStock: 15, totalEntries: 0, totalExits: 3, availableStock: 12 });
    const all = await state(`search=${encodeURIComponent(`Période ${fx.s}`)}`);
    expect(all.body.data[0]).toMatchObject({ totalEntries: 24, totalExits: 8, availableStock: 16 });
    expect((await state('from=2026-03-01&to=2026-02-01')).status).toBe(400);
  });

  it('borne la période en journées locales de l’organisation (Africa/Kinshasa, UTC+1)', async () => {
    const a = await fx.article(10, `Fuseau ${fx.s}`);
    // 31/01 23:30 UTC = 01/02 00:30 à Kinshasa → février ; 28/02 23:30 UTC = 01/03 00:30 à Kinshasa → mars
    await post('exits', { beneficiaryId: fx.beneficiary.id, reason: 'Début février local', movementDate: '2026-01-31T23:30:00Z', lines: [{ articleId: a.id, quantity: 2 }] });
    await post('exits', { beneficiaryId: fx.beneficiary.id, reason: 'Début mars local', movementDate: '2026-02-28T23:30:00Z', lines: [{ articleId: a.id, quantity: 3 }] });

    const feb = await state(`search=${encodeURIComponent(`Fuseau ${fx.s}`)}&from=2026-02-01&to=2026-02-28`);
    expect(feb.body.data[0]).toMatchObject({ openingStock: 10, totalExits: 2, availableStock: 8 });
    // La période renvoyée est celle saisie, sans décalage d'un jour
    expect(feb.body.period).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect((await state('from=01/02/2026')).status).toBe(400);
  });

  it('filtre par état et renvoie les totaux', async () => {
    await fx.article(0, `Vide ${fx.s}`);
    const res = await state('stockState=RUPTURE');
    expect(res.status).toBe(200);
    expect(res.body.data.every((r: { stockState: string }) => r.stockState === 'RUPTURE')).toBe(true);
    expect(res.body.totals.byState.RUPTURE).toBe(res.body.meta.total);
    expect(res.body.totals.availableStock).toBe(0);
  });

  it('résiste aux caractères spéciaux dans la recherche (pas d’injection SQL)', async () => {
    const res = await state(`search=${encodeURIComponent("%' OR 1=1; DROP TABLE articles; --")}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(0);
    expect(await prisma.article.count()).toBeGreaterThan(0);
  });

  it('le contrôle de cohérence ne détecte aucun écart', async () => {
    const res = await request(app).get('/api/stock/integrity').set(bearer(admin));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ ok: true, anomalies: [] });
  });
});
