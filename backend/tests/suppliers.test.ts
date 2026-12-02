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
const article = async (budget: Budget, defaultSupplierId?: string) => {
  const r = await request(app).post('/api/articles').set(bearer(sa)).send({
    designation: `Fourni ${fx.s} ${Math.random().toString(36).slice(2, 7)}`, categoryId: fx.category.id, unitOfMeasureId: fx.uom.id,
    initialStock: 0, minThreshold: 0, criticalThreshold: 0, budget, defaultSupplierId,
  });
  expect(r.status).toBe(201);
  return r.body.data as { id: string };
};
const entry = (supplierId: string, lines: { articleId: string; quantity: number; unitPrice?: number }[]) =>
  request(app).post('/api/entries').set(bearer(gesmat)).send({ supplierId, lines });
const exit = (articleId: string, quantity: number) =>
  request(app).post('/api/exits').set(bearer(gesmat)).send({ beneficiaryId: fx.beneficiary.id, reason: 'Dotation', lines: [{ articleId, quantity }] });

describe('Fiche fournisseur', () => {
  it('liste les articles du fournisseur (habituel ou livré) et ses livraisons, par espace', async () => {
    const other = (await request(app).post('/api/suppliers').set(bearer(sa)).send({ code: `FO${fx.s}`, name: `Autre ${fx.s}` })).body.data;
    const habituel = await article('EXPLOITATION', fx.supplier.id); // jamais livré
    const livre = await article('EXPLOITATION'); // livré sans être le fournisseur habituel
    const bi = await article('INVESTISSEMENT', fx.supplier.id);
    const etranger = await article('EXPLOITATION', other.id);
    expect((await entry(fx.supplier.id, [{ articleId: livre.id, quantity: 10, unitPrice: 2.5 }])).status).toBe(201);
    expect((await entry(fx.supplier.id, [{ articleId: livre.id, quantity: 5, unitPrice: 3 }])).status).toBe(201);
    const annule = await entry(fx.supplier.id, [{ articleId: livre.id, quantity: 7 }]);
    await request(app).post(`/api/entries/${annule.body.data.id}/cancel`).set(bearer(gesmat)).send({ reason: 'Erreur de saisie du bon' });
    expect((await entry(other.id, [{ articleId: livre.id, quantity: 4 }])).status).toBe(201);
    expect((await exit(livre.id, 6)).status).toBe(201);

    const r = await request(app).get(`/api/suppliers/${fx.supplier.id}/overview`).query({ budget: 'EXPLOITATION' }).set(bearer(admin));
    expect(r.status).toBe(200);
    const ids = r.body.data.articles.map((a: { id: string }) => a.id);
    expect(ids).toEqual(expect.arrayContaining([habituel.id, livre.id]));
    expect(ids).not.toContain(bi.id);
    expect(ids).not.toContain(etranger.id);
    const l = r.body.data.articles.find((a: { id: string }) => a.id === livre.id);
    // Livraisons validées de CE fournisseur uniquement (annulée et autre fournisseur exclues)
    expect(l).toMatchObject({ isDefaultSupplier: false, receivedQty: 15, receivedValue: 40, deliveries: 2, quantity: 13 });
    expect(r.body.data.articles.find((a: { id: string }) => a.id === habituel.id)).toMatchObject({ isDefaultSupplier: true, receivedQty: 0 });
    expect(r.body.data.summary).toMatchObject({ vouchers: 2, receivedQty: 15, receivedValue: 40, otherSpaceArticles: 1 });
  });

  it('donne tous les mouvements de ses articles, filtrables par type et par article', async () => {
    const a = await article('EXPLOITATION', fx.supplier.id);
    await entry(fx.supplier.id, [{ articleId: a.id, quantity: 8 }]);
    await exit(a.id, 3);
    const mv = (query: object) => request(app).get(`/api/suppliers/${fx.supplier.id}/movements`).query({ budget: 'EXPLOITATION', articleId: a.id, ...query }).set(bearer(admin));

    const all = await mv({});
    expect(all.status).toBe(200);
    expect(all.body.meta.total).toBe(2);
    expect(all.body.data[0].movement.type).toBe('SORTIE'); // du plus récent au plus ancien
    expect((await mv({ type: 'LIVRAISONS' })).body.data).toEqual([expect.objectContaining({ quantity: 8, direction: 'ENTRANT' })]);
    expect((await mv({ type: 'SORTIE' })).body.meta.total).toBe(1);
    expect((await mv({ budget: 'INVESTISSEMENT' })).body.meta.total).toBe(0);
  });

  it('répond 404 pour un fournisseur inconnu', async () => {
    const r = await request(app).get('/api/suppliers/00000000-0000-4000-8000-000000000000/overview').set(bearer(admin));
    expect(r.status).toBe(404);
  });
});
