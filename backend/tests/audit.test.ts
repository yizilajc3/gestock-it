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
let gesmatId: string;
let fx: Awaited<ReturnType<typeof stockFixture>>;

beforeAll(async () => {
  sa = (await loginAs(app, (await createTestUser('SUPER_ADMIN')).email)).token;
  admin = (await loginAs(app, (await createTestUser('ADMIN')).email)).token;
  const g = await createTestUser('GESMAT');
  gesmatId = g.id;
  gesmat = (await loginAs(app, g.email)).token;
  fx = await stockFixture(app, sa);
});
afterAll(() => prisma.$disconnect());

const get = (query: string, token = admin) => request(app).get(`/api/audit?${query}`).set(bearer(token));

describe("Journal d'audit (consultation)", () => {
  it('est consultable par tous les rôles, et par aucun visiteur anonyme', async () => {
    for (const t of [admin, gesmat, sa]) expect((await get('pageSize=5', t)).status).toBe(200);
    expect((await request(app).get('/api/audit')).status).toBe(401);
  });

  it('retrouve toutes les traces d’un mouvement : utilisateur, rôle, article, quantités, IP', async () => {
    const a = await fx.article(10);
    const m = (await request(app).post('/api/exits').set(bearer(gesmat)).set('User-Agent', 'Navigateur-Test')
      .send({ beneficiaryId: fx.beneficiary.id, reason: 'Contrôle audit', lines: [{ articleId: a.id, quantity: 4 }] })).body.data;

    const res = await get(`movementRef=${m.number}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({
      userId: gesmatId, userRole: 'GESMAT', action: 'SORTIE_STOCK', category: 'MOUVEMENT',
      articleId: a.id, quantityBefore: 10, quantityAfter: 6, movementRef: m.number, reason: 'Contrôle audit',
      userAgent: 'Navigateur-Test', article: { designation: a.designation },
    });
    expect(res.body.data[0].ipAddress).toBeTruthy();
    expect((await get(`articleId=${a.id}`)).body.data.map((l: { action: string }) => l.action).sort()).toEqual(['CREATION', 'SORTIE_STOCK']);
  });

  it('isole les connexions et les modifications (vues prédéfinies)', async () => {
    const connexions = await get('view=connexions&pageSize=100');
    expect(connexions.body.data.every((l: { category: string }) => l.category === 'AUTHENTIFICATION')).toBe(true);
    expect(connexions.body.data.some((l: { action: string }) => l.action === 'CONNEXION')).toBe(true);

    const a = await fx.article(5);
    const renamed = `Nouveau libellé audit ${a.id.slice(0, 8)}`;
    await request(app).patch(`/api/articles/${a.id}`).set(bearer(gesmat)).send({ designation: renamed });
    const modifs = await get(`view=modifications&articleId=${a.id}`);
    const modif = modifs.body.data.find((l: { action: string }) => l.action === 'MODIFICATION');
    expect(modif.oldData.designation).not.toBe(renamed);
    expect(modif.newData.designation).toBe(renamed);
    expect(modifs.body.data.every((l: { action: string }) => !['CONNEXION', 'SORTIE_STOCK'].includes(l.action))).toBe(true);
  });

  it('filtre par action, utilisateur, recherche et période', async () => {
    const res = await get(`action=SORTIE_STOCK,ENTREE_STOCK&userId=${gesmatId}`);
    expect(res.body.data.length).toBeGreaterThan(0);
    expect(res.body.data.every((l: { action: string; userId: string }) => ['SORTIE_STOCK', 'ENTREE_STOCK'].includes(l.action) && l.userId === gesmatId)).toBe(true);
    expect((await get('from=2000-01-01&to=2000-01-02')).body.data).toHaveLength(0);
    expect((await get('action=INCONNUE')).status).toBe(400);
    const search = await get(`search=${encodeURIComponent(fx.beneficiary.lastName)}`);
    expect(search.status).toBe(200);
  });

  it("n'offre aucune route de modification ou de suppression", async () => {
    const log = (await get('pageSize=1')).body.data[0];
    expect((await request(app).get(`/api/audit/${log.id}`).set(bearer(admin))).status).toBe(200);
    expect((await request(app).delete(`/api/audit/${log.id}`).set(bearer(sa))).status).toBe(404);
    expect((await request(app).patch(`/api/audit/${log.id}`).set(bearer(sa)).send({ description: 'x' })).status).toBe(404);
    expect((await request(app).put(`/api/audit/${log.id}`).set(bearer(sa)).send({ description: 'x' })).status).toBe(404);
  });

  it('liste les auteurs et la synthèse des connexions', async () => {
    const actors = await request(app).get('/api/audit/actors').set(bearer(admin));
    expect(actors.body.data.some((a: { id: string }) => a.id === gesmatId)).toBe(true);
    const stats = await request(app).get('/api/audit/stats').set(bearer(admin));
    expect(stats.body.data.logins24).toBeGreaterThan(0);
  });
});
