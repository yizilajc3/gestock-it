import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { bearer, createTestUser, loginAs } from './helpers/auth';
import { stockFixture } from './helpers/stock';

const app = createApp();
let sa: string;
let fx: Awaited<ReturnType<typeof stockFixture>>;

beforeAll(async () => {
  sa = (await loginAs(app, (await createTestUser('SUPER_ADMIN')).email)).token;
  fx = await stockFixture(app, sa);
});
afterAll(() => prisma.$disconnect());

const access = (id: string) => request(app).get(`/api/users/${id}/access`).set(bearer(sa));
const setAccess = (id: string, body: object, token = sa) => request(app).put(`/api/users/${id}/access`).set(bearer(token)).send(body);
const newUser = async (role: 'ADMIN' | 'GESMAT') => {
  const u = await createTestUser(role);
  return { id: u.id, token: () => loginAs(app, u.email).then((l) => l.token) };
};
const article = async (budget: 'INVESTISSEMENT' | 'EXPLOITATION') => {
  const r = await request(app).post('/api/articles').set(bearer(sa)).send({
    designation: `Accès ${fx.s} ${Math.random().toString(36).slice(2, 7)}`, categoryId: fx.category.id, unitOfMeasureId: fx.uom.id,
    initialStock: 5, minThreshold: 0, criticalThreshold: 0, budget,
  });
  return r.body.data as { id: string };
};

describe('Accès par utilisateur : droits', () => {
  it("ajoute un droit à un Administrateur et en retire un à un GESMAT, sans toucher aux autres", async () => {
    const admin = await newUser('ADMIN');
    const other = await newUser('ADMIN');
    const before = await access(admin.id);
    expect(before.status).toBe(200);
    expect(before.body.data.effective).not.toContain('exits.create');

    // Administrateur autorisé à faire des sorties
    const r = await setAccess(admin.id, { permissions: [...before.body.data.rolePermissions, 'exits.create'], budgets: ['INVESTISSEMENT', 'EXPLOITATION'] });
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ added: ['exits.create'], removed: [] });
    const token = await admin.token();
    const me = await request(app).get('/api/auth/me').set(bearer(token));
    expect(me.body.user.permissions).toContain('exits.create');
    const a = await article('EXPLOITATION');
    expect((await request(app).post('/api/exits').set(bearer(token)).send({ beneficiaryId: fx.beneficiary.id, reason: 'Droit ajouté', lines: [{ articleId: a.id, quantity: 1 }] })).status).toBe(201);
    // Un autre Administrateur reste en lecture seule
    expect((await request(app).post('/api/exits').set(bearer(await other.token())).send({ beneficiaryId: fx.beneficiary.id, reason: 'Sans droit', lines: [{ articleId: a.id, quantity: 1 }] })).status).toBe(403);

    // GESMAT privé des licences : effet immédiat, sans reconnexion
    const gesmat = await newUser('GESMAT');
    const gToken = await gesmat.token();
    expect((await request(app).get('/api/licenses').set(bearer(gToken))).status).toBe(200);
    const g = (await access(gesmat.id)).body.data;
    const res = await setAccess(gesmat.id, { permissions: g.rolePermissions.filter((p: string) => !p.startsWith('licenses.')), budgets: ['INVESTISSEMENT', 'EXPLOITATION'] });
    expect(res.body.data.removed).toEqual(['licenses.keys', 'licenses.manage', 'licenses.view']);
    expect((await request(app).get('/api/licenses').set(bearer(gToken))).status).toBe(403);
  });

  it("n'accorde jamais les droits d'administration et ne restreint pas un Super Administrateur", async () => {
    const gesmat = await newUser('GESMAT');
    const g = (await access(gesmat.id)).body.data;
    const r = await setAccess(gesmat.id, { permissions: [...g.rolePermissions, 'users.manage', 'roles.manage', 'settings.manage'], budgets: ['EXPLOITATION'] });
    expect(r.status).toBe(200);
    expect(r.body.data.added).toEqual([]);
    expect(r.body.data.effective).not.toContain('users.manage');
    expect((await request(app).get(`/api/users/${gesmat.id}/access`).set(bearer(await gesmat.token()))).status).toBe(403);

    const other = await createTestUser('SUPER_ADMIN');
    expect((await setAccess(other.id, { permissions: [], budgets: ['EXPLOITATION'] })).status).toBe(400);
    expect((await setAccess(gesmat.id, { permissions: g.rolePermissions, budgets: [] })).status).toBe(400);
    expect((await setAccess(gesmat.id, { permissions: ['inconnu.view'], budgets: ['EXPLOITATION'] })).status).toBe(400);
  });

  it('nettoie les exceptions devenues sans objet au changement de rôle', async () => {
    const admin = await newUser('ADMIN');
    const a = (await access(admin.id)).body.data;
    // + exits.create (le GESMAT l'a déjà) ; - audit.view (le GESMAT l'a aussi) ; + allocations.manage
    await setAccess(admin.id, { permissions: [...a.rolePermissions.filter((p: string) => p !== 'audit.view'), 'exits.create', 'allocations.manage'], budgets: ['INVESTISSEMENT'] });
    expect((await request(app).patch(`/api/users/${admin.id}`).set(bearer(sa)).send({ role: 'GESMAT' })).status).toBe(200);
    const after = (await access(admin.id)).body.data;
    expect(after.added).toEqual([]); // exits.create et allocations.manage sont donnés par le rôle GESMAT
    expect(after.removed).toEqual(['audit.view']); // retrait toujours valable
    expect(after.budgets).toEqual(['INVESTISSEMENT']);
    // Devenu Super Administrateur : tout est rétabli
    await request(app).patch(`/api/users/${admin.id}`).set(bearer(sa)).send({ role: 'SUPER_ADMIN' });
    expect((await access(admin.id)).body.data).toMatchObject({ superAdmin: true, added: [], removed: [], budgets: ['INVESTISSEMENT', 'EXPLOITATION'] });
  });
});

describe('Accès par utilisateur : budgets', () => {
  it("limite un GESMAT au budget d'exploitation, à l'écran comme par l'API", async () => {
    const gesmat = await newUser('GESMAT');
    const g = (await access(gesmat.id)).body.data;
    await setAccess(gesmat.id, { permissions: g.rolePermissions, budgets: ['EXPLOITATION'] });
    const token = await gesmat.token();
    const be = await article('EXPLOITATION');
    const bi = await article('INVESTISSEMENT');

    expect((await request(app).get('/api/auth/me').set(bearer(token))).body.user.budgets).toEqual(['EXPLOITATION']);
    // Listes : budget imposé sans paramètre, refus de l'autre budget
    const list = await request(app).get('/api/articles').query({ search: `Accès ${fx.s}`, pageSize: 100 }).set(bearer(token));
    expect(list.status).toBe(200);
    expect(list.body.data.every((x: { budget: string }) => x.budget === 'EXPLOITATION')).toBe(true);
    expect(list.body.data.some((x: { id: string }) => x.id === be.id)).toBe(true);
    expect((await request(app).get('/api/articles').query({ budget: 'INVESTISSEMENT' }).set(bearer(token))).status).toBe(403);
    // Fiches lues par identifiant
    expect((await request(app).get(`/api/articles/${bi.id}`).set(bearer(token))).status).toBe(403);
    expect((await request(app).get(`/api/articles/${be.id}`).set(bearer(token))).status).toBe(200);
    expect((await request(app).get(`/api/situations/article/${bi.id}`).set(bearer(token))).status).toBe(403);
    // Écritures
    expect((await request(app).post('/api/exits').set(bearer(token)).send({ beneficiaryId: fx.beneficiary.id, reason: 'Hors budget', lines: [{ articleId: bi.id, quantity: 1 }] })).status).toBe(403);
    const ok = await request(app).post('/api/exits').set(bearer(token)).send({ beneficiaryId: fx.beneficiary.id, reason: 'Dans son budget', lines: [{ articleId: be.id, quantity: 1 }] });
    expect(ok.status).toBe(201);
    expect((await request(app).post('/api/licenses').set(bearer(token)).send({ software: 'Hors budget', type: 'PERPETUELLE', seats: 1, budget: 'INVESTISSEMENT' })).status).toBe(403);
    // Bon du budget d'investissement lu par identifiant
    const biExit = await request(app).post('/api/exits').set(bearer(sa)).send({ beneficiaryId: fx.beneficiary.id, reason: 'Bon BI', lines: [{ articleId: bi.id, quantity: 1 }] });
    expect((await request(app).get(`/api/movements/${biExit.body.data.id}`).set(bearer(token))).status).toBe(403);
    expect((await request(app).get(`/api/movements/${ok.body.data.id}`).set(bearer(token))).status).toBe(200);
  });
});

describe('Profil de consultation restreint (directeur)', () => {
  // Administrateur réduit aux vues de pilotage : tableau de bord, alertes, situations,
  // affectations, consommations, rapports, licences et équipements
  const DIRECTOR = ['dashboard.view', 'alerts.view', 'notifications.view', 'stock.view', 'statistics.view', 'reports.view', 'reports.export', 'licenses.view'];

  it('ouvre toutes ses vues sans erreur et rien d’autre', async () => {
    const director = await newUser('ADMIN');
    const r = await setAccess(director.id, { permissions: DIRECTOR, budgets: ['INVESTISSEMENT', 'EXPLOITATION'] });
    expect(r.body.data.effective).toEqual([...DIRECTOR].sort());
    const token = await director.token();
    const get = (path: string, query: object = {}) => request(app).get(path).query(query).set(bearer(token));
    const year = new Date().getFullYear();

    // Vues de pilotage et ce dont elles ont besoin (filtres, recherche d'article)
    for (const [path, query] of [
      ['/api/analytics/dashboard', {}], ['/api/stock/state', {}], ['/api/situations/entries', {}], ['/api/situations/exits', {}],
      ['/api/allocations', { year }], ['/api/analytics/consumption', {}], ['/api/alerts', {}], ['/api/alerts/reports', {}],
      ['/api/licenses', {}], ['/api/equipment', {}], ['/api/organization/tree', {}], ['/api/referentials/options', {}],
      ['/api/articles/lookup', { q: 'a' }], ['/api/notifications', {}],
    ] as const) {
      expect((await get(path, query)).status, path).toBe(200);
    }
    const a = await article('EXPLOITATION');
    expect((await get(`/api/situations/article/${a.id}`)).status).toBe(200);

    // Rien de la gestion courante ni de l'audit
    for (const path of ['/api/articles', '/api/movements', '/api/entries', '/api/audit', '/api/beneficiaries', '/api/categories', '/api/users']) {
      expect((await get(path)).status, path).toBe(403);
    }
    expect((await request(app).post(`/api/licenses/${(await request(app).get('/api/licenses').set(bearer(sa))).body.data[0]?.id ?? '00000000-0000-4000-8000-000000000000'}/key`).set(bearer(token))).status).toBe(403);
  });
});
