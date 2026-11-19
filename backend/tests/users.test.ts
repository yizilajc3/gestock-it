import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { bearer, createTestUser, loginAs } from './helpers/auth';

const app = createApp();
let superAdmin: { id: string; token: string };
let adminToken: string;
let gesmatToken: string;

beforeAll(async () => {
  const sa = await createTestUser('SUPER_ADMIN');
  superAdmin = { id: sa.id, token: (await loginAs(app, sa.email)).token };
  adminToken = (await loginAs(app, (await createTestUser('ADMIN')).email)).token;
  gesmatToken = (await loginAs(app, (await createTestUser('GESMAT')).email)).token;
});
afterAll(() => prisma.$disconnect());

const newUser = (suffix = Date.now()) => ({ email: `nouveau-${suffix}@test.local`, firstName: 'Jean', lastName: 'NOUVEAU', role: 'GESMAT' });

describe('RBAC côté API (et non seulement dans React)', () => {
  it("l'Administrateur (lecture seule) ne peut ni lister ni créer d'utilisateurs", async () => {
    expect((await request(app).get('/api/users').set(bearer(adminToken))).status).toBe(403);
    const res = await request(app).post('/api/users').set(bearer(adminToken)).send(newUser());
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('ACCES_REFUSE');
  });

  it('le GESMAT ne peut pas gérer les utilisateurs ni créer de Super Administrateur', async () => {
    expect((await request(app).post('/api/users').set(bearer(gesmatToken)).send({ ...newUser(), role: 'SUPER_ADMIN' })).status).toBe(403);
    expect((await request(app).get('/api/roles').set(bearer(gesmatToken))).status).toBe(403);
  });

  it("aucune requête d'écriture de l'Administrateur n'aboutit, quelle que soit la route", async () => {
    const target = await createTestUser('GESMAT');
    const calls = [
      request(app).patch(`/api/users/${target.id}`).set(bearer(adminToken)).send({ firstName: 'Pirate' }),
      request(app).patch(`/api/users/${target.id}/status`).set(bearer(adminToken)).send({ status: 'INACTIF' }),
      request(app).post(`/api/users/${target.id}/reset-password`).set(bearer(adminToken)),
    ];
    for (const res of await Promise.all(calls)) expect(res.status).toBe(403);
    const unchanged = await prisma.user.findUniqueOrThrow({ where: { id: target.id } });
    expect(unchanged).toMatchObject({ firstName: 'Test', status: 'ACTIF' });
  });
});

describe('Gestion des utilisateurs (Super Administrateur)', () => {
  it('crée un utilisateur avec mot de passe provisoire et trace la création', async () => {
    const res = await request(app).post('/api/users').set(bearer(superAdmin.token)).send(newUser());
    expect(res.status).toBe(201);
    expect(res.body.temporaryPassword).toMatch(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{12}$/);
    expect(res.body.data).toMatchObject({ role: { code: 'GESMAT' }, mustChangePassword: true, status: 'ACTIF' });
    expect(res.body.data).not.toHaveProperty('passwordHash');

    // Le mot de passe provisoire fonctionne et impose un changement
    const login = await loginAs(app, res.body.data.email, res.body.temporaryPassword);
    expect(login.user.mustChangePassword).toBe(true);

    const audit = await prisma.auditLog.findFirstOrThrow({ where: { entityId: res.body.data.id, action: 'CREATION' } });
    expect(audit.userId).toBe(superAdmin.id);
    expect(JSON.stringify(audit.newData)).not.toMatch(/password/i);
  });

  it('refuse un email déjà utilisé et des données invalides', async () => {
    const body = newUser();
    expect((await request(app).post('/api/users').set(bearer(superAdmin.token)).send(body)).status).toBe(201);
    expect((await request(app).post('/api/users').set(bearer(superAdmin.token)).send(body)).status).toBe(409);
    const invalid = await request(app).post('/api/users').set(bearer(superAdmin.token)).send({ email: 'pas-un-email', role: 'ROI' });
    expect(invalid.status).toBe(400);
  });

  it('liste avec pagination, recherche et filtres', async () => {
    const res = await request(app).get('/api/users?pageSize=2&page=1&role=GESMAT&status=ACTIF&search=test').set(bearer(superAdmin.token));
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeLessThanOrEqual(2);
    expect(res.body.meta).toMatchObject({ page: 1, pageSize: 2 });
    expect(res.body.data.every((u: { role: { code: string } }) => u.role.code === 'GESMAT')).toBe(true);
  });

  it("modifie le rôle d'un utilisateur, avec données avant/après dans l'audit", async () => {
    const target = await createTestUser('GESMAT');
    const res = await request(app).patch(`/api/users/${target.id}`).set(bearer(superAdmin.token)).send({ role: 'ADMIN', firstName: 'Modifié' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ firstName: 'Modifié', role: { code: 'ADMIN' } });
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { entityId: target.id, action: 'MODIFICATION' } });
    expect(audit.oldData).toMatchObject({ role: 'GESMAT', firstName: 'Test' });
    expect(audit.newData).toMatchObject({ role: 'ADMIN', firstName: 'Modifié' });
  });

  it("le changement de rôle s'applique immédiatement aux sessions ouvertes", async () => {
    const target = await createTestUser('SUPER_ADMIN');
    const { token } = await loginAs(app, target.email);
    expect((await request(app).get('/api/users').set(bearer(token))).status).toBe(200);
    await request(app).patch(`/api/users/${target.id}`).set(bearer(superAdmin.token)).send({ role: 'ADMIN' });
    expect((await request(app).get('/api/users').set(bearer(token))).status).toBe(403);
  });

  it('la désactivation déconnecte immédiatement l’utilisateur', async () => {
    const target = await createTestUser('GESMAT');
    const { token } = await loginAs(app, target.email);
    const res = await request(app).patch(`/api/users/${target.id}/status`).set(bearer(superAdmin.token)).send({ status: 'INACTIF', reason: 'Départ' });
    expect(res.status).toBe(200);
    expect((await request(app).get('/api/auth/me').set(bearer(token))).status).toBe(401);
    expect(await prisma.auditLog.count({ where: { entityId: target.id, action: 'DESACTIVATION' } })).toBe(1);

    expect((await request(app).patch(`/api/users/${target.id}/status`).set(bearer(superAdmin.token)).send({ status: 'ACTIF' })).status).toBe(200);
    await loginAs(app, target.email);
  });

  it('un Super Administrateur ne peut ni se désactiver ni changer son propre rôle', async () => {
    expect((await request(app).patch(`/api/users/${superAdmin.id}/status`).set(bearer(superAdmin.token)).send({ status: 'INACTIF' })).status).toBe(403);
    expect((await request(app).patch(`/api/users/${superAdmin.id}`).set(bearer(superAdmin.token)).send({ role: 'ADMIN' })).status).toBe(403);
  });

  it('réinitialise un mot de passe et ferme les sessions de l’utilisateur', async () => {
    const target = await createTestUser('GESMAT');
    const { token } = await loginAs(app, target.email);
    const res = await request(app).post(`/api/users/${target.id}/reset-password`).set(bearer(superAdmin.token));
    expect(res.status).toBe(200);
    expect((await request(app).get('/api/auth/me').set(bearer(token))).status).toBe(401);
    const relog = await loginAs(app, target.email, res.body.temporaryPassword);
    expect(relog.user.mustChangePassword).toBe(true);
  });

  it('renvoie 404 pour un utilisateur inconnu et 400 pour un identifiant invalide', async () => {
    expect((await request(app).get('/api/users/00000000-0000-4000-8000-000000000000').set(bearer(superAdmin.token))).status).toBe(404);
    expect((await request(app).get('/api/users/abc').set(bearer(superAdmin.token))).status).toBe(400);
  });
});

describe('Rôles et permissions', () => {
  it('expose les 3 rôles et la matrice au Super Administrateur', async () => {
    const res = await request(app).get('/api/roles').set(bearer(superAdmin.token));
    expect(res.status).toBe(200);
    expect(res.body.data.roles.map((r: { code: string }) => r.code).sort()).toEqual(['ADMIN', 'GESMAT', 'SUPER_ADMIN']);
    expect(res.body.data.permissions.length).toBe(34);
  });
});
