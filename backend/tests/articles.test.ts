import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { bearer, createTestUser, loginAs } from './helpers/auth';

const app = createApp();
let sa: string;
let admin: string;
let gesmat: string;
const uid = () => randomUUID().slice(0, 6).toUpperCase();

beforeAll(async () => {
  sa = (await loginAs(app, (await createTestUser('SUPER_ADMIN')).email)).token;
  admin = (await loginAs(app, (await createTestUser('ADMIN')).email)).token;
  gesmat = (await loginAs(app, (await createTestUser('GESMAT')).email)).token;
});
afterAll(() => prisma.$disconnect());

const post = (path: string, token: string, body: object) => request(app).post(`/api/${path}`).set(bearer(token)).send(body);

/** Référentiels minimaux pour créer un article. */
async function refs(nature: 'CONSOMMABLE' | 'DURABLE' = 'CONSOMMABLE') {
  const s = uid();
  const category = (await post('categories', sa, { code: `C${s}`, name: `Catégorie ${s}`, defaultNature: nature })).body.data;
  const uom = (await post('units-of-measure', sa, { name: `Unité ${s}`, abbreviation: `u${s}` })).body.data;
  const brand = (await post('brands', gesmat, { name: `Marque ${s}` })).body.data;
  const supplier = (await post('suppliers', gesmat, { code: `F${s}`, name: `Fournisseur ${s}`, email: 'Contact@Fournisseur.cd' })).body.data;
  const location = (await post('storage-locations', gesmat, { code: `L${s}`, name: `Rayon ${s}` })).body.data;
  return { category, uom, brand, supplier, location };
}

const articleBody = (r: Awaited<ReturnType<typeof refs>>, extra: object = {}) => ({
  designation: 'Toner de test', reference: 'REF-1', categoryId: r.category.id, unitOfMeasureId: r.uom.id,
  brandId: r.brand.id, defaultSupplierId: r.supplier.id, storageLocationId: r.location.id,
  initialStock: 10, minThreshold: 5, criticalThreshold: 2, ...extra,
});

describe('Référentiels', () => {
  it('applique les droits propres à chaque référentiel', async () => {
    const s = uid();
    // Catégories et unités de mesure : Super Admin uniquement
    expect((await post('categories', gesmat, { code: `X${s}`, name: `X ${s}` })).status).toBe(403);
    expect((await post('units-of-measure', gesmat, { name: `X ${s}`, abbreviation: `x${s}` })).status).toBe(403);
    // Marques, fournisseurs, emplacements : GESMAT autorisé
    expect((await post('brands', gesmat, { name: `Marque G ${s}` })).status).toBe(201);
    expect((await post('suppliers', gesmat, { code: `G${s}`, name: `Fourn G ${s}` })).status).toBe(201);
    expect((await post('storage-locations', gesmat, { code: `G${s}`, name: `Empl G ${s}` })).status).toBe(201);
    // Administrateur : lecture seule partout
    for (const path of ['categories', 'brands', 'units-of-measure', 'suppliers', 'storage-locations']) {
      expect((await request(app).get(`/api/${path}`).set(bearer(admin))).status).toBe(200);
      expect((await post(path, admin, { code: `A${s}`, name: `A ${s}`, abbreviation: 'a' })).status).toBe(403);
    }
  });

  it('refuse les doublons (sans tenir compte de la casse) et valide les champs', async () => {
    const s = uid();
    expect((await post('brands', sa, { name: `Marque ${s}` })).status).toBe(201);
    const dup = await post('brands', sa, { name: `marque ${s}` });
    expect(dup.status).toBe(409);
    expect(dup.body.message).toMatch(/déjà utilisé/);
    expect((await post('suppliers', sa, { code: `S${s}`, name: 'Y', email: 'invalide' })).status).toBe(400);
  });

  it('modifie sans réinitialiser la nature par défaut de la catégorie', async () => {
    const r = await refs('DURABLE');
    const res = await request(app).patch(`/api/categories/${r.category.id}`).set(bearer(sa)).send({ name: `Renommée ${uid()}` });
    expect(res.status).toBe(200);
    expect(res.body.data.defaultNature).toBe('DURABLE');
  });

  it('supprime un référentiel inutilisé, refuse si des articles y font référence', async () => {
    const r = await refs();
    await post('articles', gesmat, articleBody(r));
    const blocked = await request(app).delete(`/api/brands/${r.brand.id}`).set(bearer(sa));
    expect(blocked.status).toBe(409);
    expect(blocked.body.message).toMatch(/1 article\(s\).*Désactivez/);
    const free = (await post('brands', sa, { name: `Libre ${uid()}` })).body.data;
    expect((await request(app).delete(`/api/brands/${free.id}`).set(bearer(gesmat))).status).toBe(200);
  });

  it('expose les référentiels actifs pour les formulaires', async () => {
    const r = await refs();
    await request(app).patch(`/api/brands/${r.brand.id}/status`).set(bearer(sa)).send({ status: 'INACTIF' });
    const res = await request(app).get('/api/referentials/options').set(bearer(gesmat));
    expect(res.status).toBe(200);
    expect(res.body.data.categories.some((c: { id: string }) => c.id === r.category.id)).toBe(true);
    expect(res.body.data.brands.some((b: { id: string }) => b.id === r.brand.id)).toBe(false);
  });
});

describe('Articles', () => {
  it('le GESMAT crée un article : code automatique, nature héritée de la catégorie, solde initial', async () => {
    const r = await refs('DURABLE');
    const res = await post('articles', gesmat, articleBody(r));
    expect(res.status).toBe(201);
    expect(res.body.data.code).toMatch(/^ART-\d{4,}$/);
    expect(res.body.data).toMatchObject({ nature: 'DURABLE', quantity: 10, stockState: 'NORMAL', initialStock: 10 });
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { articleId: res.body.data.id, action: 'CREATION' } });
    expect(audit).toMatchObject({ quantityBefore: 0, quantityAfter: 10, category: 'ARTICLE' });
  });

  it('attribue des codes automatiques distincts en parallèle', async () => {
    const r = await refs();
    const results = await Promise.all(Array.from({ length: 5 }, () => post('articles', gesmat, articleBody(r))));
    const codes = results.map((x) => x.body.data.code);
    expect(results.every((x) => x.status === 201)).toBe(true);
    expect(new Set(codes).size).toBe(5);
  });

  it('accepte un code saisi et refuse un code déjà utilisé', async () => {
    const r = await refs();
    const code = `TST-${uid()}`;
    expect((await post('articles', gesmat, articleBody(r, { code: code.toLowerCase() }))).body.data.code).toBe(code);
    expect((await post('articles', gesmat, articleBody(r, { code }))).status).toBe(409);
  });

  it('valide seuils, quantités et référentiels', async () => {
    const r = await refs();
    expect((await post('articles', gesmat, articleBody(r, { minThreshold: 2, criticalThreshold: 5 }))).status).toBe(400);
    expect((await post('articles', gesmat, articleBody(r, { initialStock: -3 }))).status).toBe(400);
    expect((await post('articles', gesmat, articleBody(r, { initialStock: 1.5 }))).status).toBe(400);
    expect((await post('articles', gesmat, articleBody(r, { designation: '' }))).status).toBe(400);
    await request(app).patch(`/api/storage-locations/${r.location.id}/status`).set(bearer(sa)).send({ status: 'INACTIF' });
    const inactive = await post('articles', gesmat, articleBody(r));
    expect(inactive.status).toBe(400);
    expect(inactive.body.message).toMatch(/désactivé/);
  });

  it("l'Administrateur consulte mais ne peut ni créer, ni modifier, ni désactiver", async () => {
    const r = await refs();
    const a = (await post('articles', gesmat, articleBody(r))).body.data;
    expect((await request(app).get('/api/articles').set(bearer(admin))).status).toBe(200);
    expect((await request(app).get(`/api/articles/${a.id}`).set(bearer(admin))).status).toBe(200);
    expect((await post('articles', admin, articleBody(r))).status).toBe(403);
    expect((await request(app).patch(`/api/articles/${a.id}`).set(bearer(admin)).send({ designation: 'X' })).status).toBe(403);
    expect((await request(app).patch(`/api/articles/${a.id}/status`).set(bearer(admin)).send({ status: 'INACTIF' })).status).toBe(403);
    expect((await request(app).delete(`/api/articles/${a.id}`).set(bearer(sa))).status).toBe(404); // aucune suppression
  });

  it('modifie la fiche, trace avant/après, mais refuse de toucher au stock initial', async () => {
    const r = await refs();
    const a = (await post('articles', gesmat, articleBody(r))).body.data;
    const res = await request(app).patch(`/api/articles/${a.id}`).set(bearer(gesmat)).send({ designation: 'Toner renommé', minThreshold: 20 });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ designation: 'Toner renommé', minThreshold: 20, stockState: 'FAIBLE', reference: 'REF-1' });
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { articleId: a.id, action: 'MODIFICATION' } });
    expect(audit.oldData).toMatchObject({ designation: 'Toner de test', minThreshold: 5 });

    const frozen = await request(app).patch(`/api/articles/${a.id}`).set(bearer(gesmat)).send({ initialStock: 50 });
    expect(frozen.status).toBe(409);
    expect(frozen.body.code).toBe('STOCK_INITIAL_FIGE');
    expect((await request(app).patch(`/api/articles/${a.id}`).set(bearer(gesmat)).send({ criticalThreshold: 30 })).status).toBe(400);
  });

  it('calcule l’état du stock et filtre par état, catégorie et recherche', async () => {
    const r = await refs();
    const rupture = (await post('articles', gesmat, articleBody(r, { designation: `Rupture ${uid()}`, initialStock: 0 }))).body.data;
    const faible = (await post('articles', gesmat, articleBody(r, { designation: `Faible ${uid()}`, initialStock: 4 }))).body.data;
    const critique = (await post('articles', gesmat, articleBody(r, { designation: `Critique ${uid()}`, initialStock: 2 }))).body.data;
    expect([rupture.stockState, faible.stockState, critique.stockState]).toEqual(['RUPTURE', 'FAIBLE', 'CRITIQUE']);

    const res = await request(app).get(`/api/articles?categoryId=${r.category.id}&stockState=RUPTURE`).set(bearer(admin));
    expect(res.body.data.map((x: { id: string }) => x.id)).toEqual([rupture.id]);

    const search = await request(app).get(`/api/articles?search=${encodeURIComponent(faible.designation)}`).set(bearer(admin));
    expect(search.body.data.map((x: { id: string }) => x.id)).toEqual([faible.id]);

    const summary = await request(app).get('/api/articles/summary').set(bearer(admin));
    expect(summary.body.data.RUPTURE).toBeGreaterThanOrEqual(1);
  });

  it('désactive un article : il disparaît de la recherche rapide', async () => {
    const r = await refs();
    const a = (await post('articles', gesmat, articleBody(r, { designation: `Lookup ${uid()}` }))).body.data;
    expect((await request(app).get(`/api/articles/lookup?q=${a.code}`).set(bearer(gesmat))).body.data).toHaveLength(1);
    await request(app).patch(`/api/articles/${a.id}/status`).set(bearer(gesmat)).send({ status: 'INACTIF' });
    expect((await request(app).get(`/api/articles/lookup?q=${a.code}`).set(bearer(gesmat))).body.data).toHaveLength(0);
    expect(await prisma.auditLog.count({ where: { articleId: a.id, action: 'DESACTIVATION' } })).toBe(1);
  });

  it('la fiche article contient le stock et les derniers mouvements', async () => {
    const r = await refs();
    const a = (await post('articles', gesmat, articleBody(r))).body.data;
    const res = await request(app).get(`/api/articles/${a.id}`).set(bearer(admin));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ quantity: 10, balance: { totalEntries: 0, totalExits: 0 }, recentMovements: [] });
  });
});
