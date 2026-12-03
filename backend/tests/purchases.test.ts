import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { bearer, createTestUser, loginAs } from './helpers/auth';
import { stockFixture } from './helpers/stock';

const app = createApp();
let sa: string;
let gesmat: string;
let admin: string;
let fx: Awaited<ReturnType<typeof stockFixture>>;

beforeAll(async () => {
  sa = (await loginAs(app, (await createTestUser('SUPER_ADMIN')).email)).token;
  gesmat = (await loginAs(app, (await createTestUser('GESMAT')).email)).token;
  admin = (await loginAs(app, (await createTestUser('ADMIN')).email)).token;
  fx = await stockFixture(app, sa);
});
afterAll(() => prisma.$disconnect());

const article = async (stock = 0, min = 0) =>
  (await request(app).post('/api/articles').set(bearer(sa)).send({
    designation: `Achat ${fx.s} ${Math.random().toString(36).slice(2, 7)}`, categoryId: fx.category.id, unitOfMeasureId: fx.uom.id,
    initialStock: stock, minThreshold: min, criticalThreshold: 0, budget: 'EXPLOITATION', defaultSupplierId: fx.supplier.id,
  })).body.data as { id: string; code: string };
const order = (lines: object[]) => request(app).post('/api/purchase-orders').set(bearer(gesmat)).send({ supplierId: fx.supplier.id, reference: `DA-${fx.s}`, lines });
const receive = (orderId: string, lines: object[], supplierId = fx.supplier.id) =>
  request(app).post('/api/entries').set(bearer(gesmat)).send({ supplierId, purchaseOrderId: orderId, lines });

describe('Commandes fournisseurs', () => {
  it('réceptionne une commande en plusieurs fois, sans dépasser le commandé', async () => {
    const a = await article();
    const b = await article();
    const o = await order([{ articleId: a.id, quantity: 10, unitPrice: 4 }, { articleId: b.id, quantity: 5, unitPrice: 2 }]);
    expect(o.status).toBe(201);
    expect(o.body.data.number).toMatch(/^BC-BE-\d{4}-\d{5}$/);
    expect(o.body.data).toMatchObject({ state: 'EN_ATTENTE', totals: { ordered: 15, received: 0, amount: 50 } });
    expect((await request(app).post('/api/purchase-orders').set(bearer(admin)).send({ supplierId: fx.supplier.id, lines: [{ articleId: a.id, quantity: 1 }] })).status).toBe(403);

    // Première livraison partielle : prix repris de la commande
    const r1 = await receive(o.body.data.id, [{ articleId: a.id, quantity: 6 }]);
    expect(r1.status).toBe(201);
    expect(Number(r1.body.data.items[0].unitPrice)).toBe(4);
    let d = (await request(app).get(`/api/purchase-orders/${o.body.data.id}`).set(bearer(admin))).body.data;
    expect(d).toMatchObject({ state: 'PARTIELLE', totals: { received: 6, remaining: 9 } });
    expect(d.receipts).toHaveLength(1);

    // Dépassement, article hors commande, autre fournisseur : refusés
    expect((await receive(o.body.data.id, [{ articleId: a.id, quantity: 5 }])).body.code).toBe('RECEPTION_NON_CONFORME');
    const c = await article();
    expect((await receive(o.body.data.id, [{ articleId: c.id, quantity: 1 }])).status).toBe(400);
    const other = (await request(app).post('/api/suppliers').set(bearer(sa)).send({ code: `FA${fx.s}`, name: `Autre achat ${fx.s}` })).body.data;
    expect((await receive(o.body.data.id, [{ articleId: a.id, quantity: 1 }], other.id)).status).toBe(400);

    // Solde de la livraison : commande reçue
    await receive(o.body.data.id, [{ articleId: a.id, quantity: 4 }, { articleId: b.id, quantity: 5 }]);
    d = (await request(app).get(`/api/purchase-orders/${o.body.data.id}`).set(bearer(admin))).body.data;
    expect(d).toMatchObject({ state: 'RECUE', totals: { received: 15, remaining: 0, rate: 100 } });
    // Annuler un bon de réception rouvre le reste à recevoir
    await request(app).post(`/api/entries/${r1.body.data.id}/cancel`).set(bearer(gesmat)).send({ reason: 'Erreur de quantité reçue' });
    d = (await request(app).get(`/api/purchase-orders/${o.body.data.id}`).set(bearer(admin))).body.data;
    expect(d).toMatchObject({ state: 'PARTIELLE', totals: { remaining: 6 } });
  });

  it("solde une commande en partie livrée, n'annule qu'une commande jamais reçue", async () => {
    const a = await article();
    const o1 = (await order([{ articleId: a.id, quantity: 8, unitPrice: 1 }])).body.data;
    await receive(o1.id, [{ articleId: a.id, quantity: 3 }]);
    expect((await request(app).post(`/api/purchase-orders/${o1.id}/cancel`).set(bearer(gesmat)).send({ reason: 'Plus besoin' })).status).toBe(409);
    const s = await request(app).post(`/api/purchase-orders/${o1.id}/close`).set(bearer(gesmat)).send({ reason: 'Reste indisponible chez le fournisseur' });
    expect(s.body.data.state).toBe('SOLDEE');
    expect((await receive(o1.id, [{ articleId: a.id, quantity: 1 }])).status).toBe(409);

    const o2 = (await order([{ articleId: a.id, quantity: 2 }])).body.data;
    expect((await request(app).post(`/api/purchase-orders/${o2.id}/cancel`).set(bearer(gesmat)).send({ reason: 'Commande saisie en double' })).body.data.state).toBe('ANNULEE');
    await expect(prisma.purchaseOrder.delete({ where: { id: o2.id } })).rejects.toThrow(/COMMANDE_IMMUABLE/);
  });
});

describe('Réapprovisionnement', () => {
  it('propose les articles sous le seuil, déduction faite de ce qui est commandé', async () => {
    const low = await article(2, 5); // 2 en stock, seuil 5 : viser 10
    const fine = await article(50, 5);
    let r = await request(app).get('/api/purchase-orders/replenishment').query({ budget: 'EXPLOITATION' }).set(bearer(gesmat));
    expect(r.status).toBe(200);
    expect(r.body.data.find((x: { articleId: string }) => x.articleId === low.id)).toMatchObject({ available: 2, onOrder: 0, suggested: 8, reason: 'SEUIL' });
    expect(r.body.data.some((x: { articleId: string }) => x.articleId === fine.id)).toBe(false);
    await order([{ articleId: low.id, quantity: 5 }]);
    r = await request(app).get('/api/purchase-orders/replenishment').query({ budget: 'EXPLOITATION' }).set(bearer(gesmat));
    expect(r.body.data.find((x: { articleId: string }) => x.articleId === low.id)).toMatchObject({ onOrder: 5, suggested: 3 });
  });
});
