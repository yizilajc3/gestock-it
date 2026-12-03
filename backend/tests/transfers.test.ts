import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { integrityCheck } from '../src/modules/stock/stock.service';
import { bearer, createTestUser, loginAs } from './helpers/auth';
import { stockFixture } from './helpers/stock';

const app = createApp();
let sa: string;
let admin: string;
let gesmat: string;
let fx: Awaited<ReturnType<typeof stockFixture>>;
let magA: { id: string; name: string };
let magB: { id: string; name: string };

const uid = () => randomUUID().slice(0, 6).toUpperCase();
const post = (token: string, path: string, body: object) => request(app).post(`/api/${path}`).set(bearer(token)).send(body);
const at = async (articleId: string, locationId: string) =>
  (await prisma.stockLocationBalance.findUnique({ where: { articleId_locationId: { articleId, locationId } } }))?.quantity ?? 0;

/** Article dont le stock initial est rangé dans un emplacement donné. */
async function articleAt(initialStock: number, locationId: string) {
  const res = await post(sa, 'articles', {
    designation: `Article ${uid()}`, categoryId: fx.category.id, unitOfMeasureId: fx.uom.id,
    initialStock, minThreshold: 0, criticalThreshold: 0, storageLocationId: locationId,
  });
  expect(res.status).toBe(201);
  return res.body.data as { id: string };
}

beforeAll(async () => {
  sa = (await loginAs(app, (await createTestUser('SUPER_ADMIN')).email)).token;
  admin = (await loginAs(app, (await createTestUser('ADMIN')).email)).token;
  gesmat = (await loginAs(app, (await createTestUser('GESMAT')).email)).token;
  fx = await stockFixture(app, sa);
  magA = (await post(sa, 'storage-locations', { name: `Magasin A ${fx.s}` })).body.data;
  magB = (await post(sa, 'storage-locations', { name: `Magasin B ${fx.s}` })).body.data;
});
afterAll(() => prisma.$disconnect());

describe('Stock par emplacement', () => {
  it("range le stock initial dans l'emplacement de l'article, sinon dans l'emplacement par défaut", async () => {
    const a = await articleAt(12, magA.id);
    expect(await at(a.id, magA.id)).toBe(12);

    const def = await prisma.storageLocation.findFirstOrThrow({ where: { isDefault: true } });
    const b = await fx.article(5);
    expect(await at(b.id, def.id)).toBe(5);

    const res = await request(app).get(`/api/stock/articles/${a.id}/locations`).set(bearer(admin));
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([expect.objectContaining({ id: magA.id, quantity: 12 })]);
  });

  it("une entrée va dans l'emplacement choisi, une sortie part de l'emplacement de la ligne", async () => {
    const a = await articleAt(4, magA.id);
    const entry = await post(gesmat, 'entries', { supplierId: fx.supplier.id, locationId: magB.id, lines: [{ articleId: a.id, quantity: 6 }] });
    expect(entry.status).toBe(201);
    expect(entry.body.data.items[0].location).toMatchObject({ id: magB.id });
    expect(await at(a.id, magB.id)).toBe(6);
    expect(await fx.stock(a.id)).toBe(10);

    // 10 au total, mais seulement 4 au magasin A : la sortie de 5 depuis A est refusée
    const refused = await post(gesmat, 'exits', { beneficiaryId: fx.beneficiary.id, reason: 'Dotation', locationId: magA.id, lines: [{ articleId: a.id, quantity: 5 }] });
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe('STOCK_INSUFFISANT');
    expect(refused.body.message).toContain(magA.name);
    expect(refused.body.message).toMatch(/disponible 4, demandé 5/);

    const ok = await post(gesmat, 'exits', { beneficiaryId: fx.beneficiary.id, reason: 'Dotation', lines: [{ articleId: a.id, quantity: 5, locationId: magB.id }] });
    expect(ok.status).toBe(201);
    expect(await at(a.id, magB.id)).toBe(1);
    expect(await at(a.id, magA.id)).toBe(4);

    // Annulation de la sortie : le stock revient au magasin B
    const cancel = await post(gesmat, `exits/${ok.body.data.id}/cancel`, { reason: 'Erreur de saisie du bon' });
    expect(cancel.status).toBe(200);
    expect(await at(a.id, magB.id)).toBe(6);
  });

  it('le trigger refuse aussi une ligne écrite directement en base sans stock suffisant à cet emplacement', async () => {
    const a = await articleAt(3, magA.id);
    const user = await prisma.user.findFirstOrThrow();
    await expect(prisma.$transaction(async (tx) => {
      const [{ n }] = await tx.$queryRaw<{ n: string }[]>`SELECT gestock_next_document_number('ZZ', UTC_TIMESTAMP(3)) AS n`;
      await tx.stockMovement.create({
        data: {
          number: n, type: 'REGULARISATION', budget: 'EXPLOITATION', movementDate: new Date(), createdById: user.id, reason: 'Test du trigger',
          items: { create: [{ articleId: a.id, quantity: 1, direction: 'SORTANT', locationId: magB.id }] },
        },
      });
    })).rejects.toThrow(/STOCK_INSUFFISANT/);
    expect(await at(a.id, magA.id)).toBe(3);
  });
});

describe('Transferts entre emplacements', () => {
  it('déplace le stock sans changer le total, avec numéro, audit et quantités avant', async () => {
    const a = await articleAt(10, magA.id);
    const res = await post(gesmat, 'transfers', {
      fromLocationId: magA.id, toLocationId: magB.id, reason: 'Réorganisation du magasin',
      lines: [{ articleId: a.id, quantity: 7 }],
    });
    expect(res.status).toBe(201);
    const t = res.body.data;
    expect(t.number).toMatch(/^TR-BE-\d{4}-\d{5}$/);
    expect(t).toMatchObject({ status: 'VALIDE', fromLocation: { id: magA.id }, toLocation: { id: magB.id }, totals: { lines: 1, quantity: 7 } });
    expect(t.items[0]).toMatchObject({ quantity: 7, fromBefore: 10, toBefore: 0 });
    expect(await at(a.id, magA.id)).toBe(3);
    expect(await at(a.id, magB.id)).toBe(7);
    expect(await fx.stock(a.id)).toBe(10);
    expect(await prisma.auditLog.count({ where: { movementRef: t.number, action: 'TRANSFERT' } })).toBe(1);

    const list = await request(app).get(`/api/transfers?locationId=${magB.id}&search=${t.number}`).set(bearer(admin));
    expect(list.status).toBe(200);
    expect(list.body.data.map((x: { id: string }) => x.id)).toEqual([t.id]);
  });

  it('produit le bon de transfert en PDF', async () => {
    const a = await articleAt(4, magA.id);
    const t = (await post(gesmat, 'transfers', { fromLocationId: magA.id, toLocationId: magB.id, reason: 'Bon PDF', lines: [{ articleId: a.id, quantity: 2 }] })).body.data;
    const res = await request(app).get(`/api/transfers/${t.id}/pdf`).set(bearer(admin)).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toContain(`${t.number}.pdf`);
    expect((res.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    expect((await request(app).get(`/api/transfers/${t.id}/pdf`)).status).toBe(401);
  });

  it("refuse un transfert supérieur au stock d'origine, vers le même emplacement, ou sans permission", async () => {
    const a = await articleAt(2, magA.id);
    const short = await post(gesmat, 'transfers', { fromLocationId: magA.id, toLocationId: magB.id, lines: [{ articleId: a.id, quantity: 3 }] });
    expect(short.status).toBe(409);
    expect(short.body.code).toBe('STOCK_INSUFFISANT');
    expect(short.body.message).toMatch(/disponible 2, demandé 3/);

    const same = await post(gesmat, 'transfers', { fromLocationId: magA.id, toLocationId: magA.id, lines: [{ articleId: a.id, quantity: 1 }] });
    expect(same.status).toBe(400);

    const forbidden = await post(admin, 'transfers', { fromLocationId: magA.id, toLocationId: magB.id, lines: [{ articleId: a.id, quantity: 1 }] });
    expect(forbidden.status).toBe(403);
    expect(await at(a.id, magA.id)).toBe(2);
  });

  it("deux transferts simultanés ne vident jamais l'emplacement au-delà de son stock", async () => {
    const a = await articleAt(5, magA.id);
    const results = await Promise.all(
      [1, 2, 3].map(() => post(gesmat, 'transfers', { fromLocationId: magA.id, toLocationId: magB.id, lines: [{ articleId: a.id, quantity: 2 }] })),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(2);
    expect(results.filter((r) => r.status === 409)).toHaveLength(1);
    expect(await at(a.id, magA.id)).toBe(1);
    expect(await at(a.id, magB.id)).toBe(4);
  });

  it("l'annulation renvoie le stock, et devient impossible si la destination l'a déjà utilisé", async () => {
    const a = await articleAt(6, magA.id);
    const t1 = (await post(gesmat, 'transfers', { fromLocationId: magA.id, toLocationId: magB.id, lines: [{ articleId: a.id, quantity: 4 }] })).body.data;
    const c1 = await post(gesmat, `transfers/${t1.id}/cancel`, { reason: 'Transfert saisi par erreur' });
    expect(c1.status).toBe(200);
    expect(c1.body.data.status).toBe('ANNULE');
    expect(await at(a.id, magA.id)).toBe(6);
    expect(await at(a.id, magB.id)).toBe(0);
    expect((await post(gesmat, `transfers/${t1.id}/cancel`, { reason: 'Deuxième annulation' })).status).toBe(409);

    const t2 = (await post(gesmat, 'transfers', { fromLocationId: magA.id, toLocationId: magB.id, lines: [{ articleId: a.id, quantity: 4 }] })).body.data;
    const out = await post(gesmat, 'exits', { beneficiaryId: fx.beneficiary.id, reason: 'Dotation', locationId: magB.id, lines: [{ articleId: a.id, quantity: 3 }] });
    expect(out.status).toBe(201);
    const c2 = await post(gesmat, `transfers/${t2.id}/cancel`, { reason: 'Annulation trop tardive' });
    expect(c2.status).toBe(409);
    expect(c2.body.code).toBe('ANNULATION_IMPOSSIBLE');
    expect(await at(a.id, magB.id)).toBe(1);
  });

  it('un transfert validé est immuable en base', async () => {
    const a = await articleAt(3, magA.id);
    const t = (await post(gesmat, 'transfers', { fromLocationId: magA.id, toLocationId: magB.id, lines: [{ articleId: a.id, quantity: 1 }] })).body.data;
    await expect(prisma.stockTransfer.update({ where: { id: t.id }, data: { reason: 'modifié' } })).rejects.toThrow(/MOUVEMENT_IMMUABLE/);
    await expect(prisma.stockTransferItem.updateMany({ where: { transferId: t.id }, data: { quantity: 3 } })).rejects.toThrow(/MOUVEMENT_IMMUABLE/);
    await expect(prisma.stockTransfer.delete({ where: { id: t.id } })).rejects.toThrow(/MOUVEMENT_IMMUABLE/);
  });
});

describe('Emplacements', () => {
  it("refuse de désactiver un emplacement qui contient du stock, ou l'emplacement par défaut", async () => {
    const loc = (await post(sa, 'storage-locations', { name: `Réserve ${fx.s}` })).body.data;
    const a = await articleAt(2, loc.id);
    const res = await request(app).patch(`/api/storage-locations/${loc.id}/status`).set(bearer(sa)).send({ status: 'INACTIF', reason: 'Fermeture' });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/Transférez d'abord/);

    // Vidé par un transfert, il peut être désactivé
    expect((await post(sa, 'transfers', { fromLocationId: loc.id, toLocationId: magA.id, lines: [{ articleId: a.id, quantity: 2 }] })).status).toBe(201);
    expect((await request(app).patch(`/api/storage-locations/${loc.id}/status`).set(bearer(sa)).send({ status: 'INACTIF', reason: 'Fermeture' })).status).toBe(200);

    const def = await prisma.storageLocation.findFirstOrThrow({ where: { isDefault: true } });
    const res2 = await request(app).patch(`/api/storage-locations/${def.id}/status`).set(bearer(sa)).send({ status: 'INACTIF', reason: 'Essai' });
    expect(res2.status).toBe(409);
    expect(res2.body.message).toMatch(/par défaut/);
  });

  it("change l'emplacement par défaut (un seul à la fois)", async () => {
    const before = await prisma.storageLocation.findFirstOrThrow({ where: { isDefault: true } });
    const res = await post(sa, `storage-locations/${magB.id}/default`, {});
    expect(res.status).toBe(200);
    expect(await prisma.storageLocation.count({ where: { isDefault: true } })).toBe(1);
    // Remise en état pour les autres tests
    expect((await post(sa, `storage-locations/${before.id}/default`, {})).status).toBe(200);
  });

  it("l'état par emplacement et le contrôle de cohérence sont justes", async () => {
    const res = await request(app).get(`/api/stock/locations?locationId=${magA.id}`).set(bearer(admin));
    expect(res.status).toBe(200);
    expect(res.body.data.every((r: { location: { id: string }; quantity: number }) => r.location.id === magA.id && r.quantity > 0)).toBe(true);
    expect(res.body.locations.find((l: { id: string }) => l.id === magA.id).quantity).toBeGreaterThan(0);
    const check = await integrityCheck();
    expect(check.locationAnomalies).toEqual([]);
  });
});
