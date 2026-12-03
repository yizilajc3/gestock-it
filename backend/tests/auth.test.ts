import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { bearer, createTestUser, loginAs, TEST_PASSWORD } from './helpers/auth';

const app = createApp();
afterAll(() => prisma.$disconnect());

const refreshCookie = (res: request.Response) =>
  ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('gestock_rt='));

describe('Connexion', () => {
  it('connecte un utilisateur actif et pose un cookie httpOnly', async () => {
    const u = await createTestUser('GESMAT');
    const res = await request(app).post('/api/auth/login').send({ email: u.email.toUpperCase(), password: TEST_PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(res.body.user).toMatchObject({ email: u.email, role: { code: 'GESMAT' } });
    expect(res.body.user.permissions).toContain('exits.create');
    expect(res.body.user).not.toHaveProperty('passwordHash');

    const cookie = refreshCookie(res)!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    expect(cookie).toMatch(/Path=\/api\/auth/);

    const audit = await prisma.auditLog.findFirst({ where: { userId: u.id, action: 'CONNEXION' } });
    expect(audit).not.toBeNull();
    expect(audit!.userRole).toBe('GESMAT');
  });

  it("renvoie le même message que l'email existe ou non", async () => {
    const u = await createTestUser('GESMAT');
    const wrongPwd = await request(app).post('/api/auth/login').send({ email: u.email, password: 'Mauvais2026x' });
    const unknown = await request(app).post('/api/auth/login').send({ email: 'inconnu@test.local', password: 'Mauvais2026x' });
    expect(wrongPwd.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrongPwd.body.message).toBe(unknown.body.message);
    expect(await prisma.auditLog.count({ where: { userEmail: 'inconnu@test.local', action: 'ECHEC_CONNEXION' } })).toBeGreaterThan(0);
  });

  it('verrouille le compte après 5 échecs, même avec le bon mot de passe ensuite', async () => {
    const u = await createTestUser('GESMAT');
    for (let i = 1; i <= 4; i++) {
      expect((await request(app).post('/api/auth/login').send({ email: u.email, password: 'Mauvais2026x' })).status).toBe(401);
    }
    const fifth = await request(app).post('/api/auth/login').send({ email: u.email, password: 'Mauvais2026x' });
    expect(fifth.status).toBe(423);
    expect(fifth.body.code).toBe('COMPTE_VERROUILLE');

    const good = await request(app).post('/api/auth/login').send({ email: u.email, password: TEST_PASSWORD });
    expect(good.status).toBe(423);
  });

  it("bloque un email inconnu de la même façon (aucune différence de réponse)", async () => {
    const email = `fantome-${Date.now()}@test.local`;
    for (let i = 1; i <= 4; i++) {
      expect((await request(app).post('/api/auth/login').send({ email, password: 'Mauvais2026x' })).status).toBe(401);
    }
    const fifth = await request(app).post('/api/auth/login').send({ email, password: 'Mauvais2026x' });
    expect(fifth.status).toBe(423);
    expect(fifth.body.code).toBe('COMPTE_VERROUILLE');
    const u = await createTestUser('GESMAT');
    for (let i = 1; i <= 4; i++) await request(app).post('/api/auth/login').send({ email: u.email, password: 'Mauvais2026x' });
    const known = await request(app).post('/api/auth/login').send({ email: u.email, password: 'Mauvais2026x' });
    expect(known.body.message).toBe(fifth.body.message);
    expect((await request(app).post('/api/auth/login').send({ email, password: 'Mauvais2026x' })).body.message).toBe(known.body.message);
  });

  it('allonge progressivement le blocage (1, 2, 4... minutes) et le lève après connexion réussie', async () => {
    const u = await createTestUser('GESMAT');
    await prisma.user.update({ where: { id: u.id }, data: { failedLoginCount: 5, lockedUntil: new Date(Date.now() - 1000) } });
    const sixth = await request(app).post('/api/auth/login').send({ email: u.email, password: 'Mauvais2026x' });
    expect(sixth.status).toBe(423);
    const after6 = await prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(after6.failedLoginCount).toBe(6);
    expect(Math.round((after6.lockedUntil!.getTime() - Date.now()) / 60_000)).toBe(2);
    await prisma.user.update({ where: { id: u.id }, data: { lockedUntil: new Date(Date.now() - 1000) } });
    expect((await request(app).post('/api/auth/login').send({ email: u.email, password: TEST_PASSWORD })).status).toBe(200);
    const ok = await prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(ok).toMatchObject({ failedLoginCount: 0, lockedUntil: null });
  });

  it('refuse un compte désactivé', async () => {
    const u = await createTestUser('GESMAT', { status: 'INACTIF' });
    const res = await request(app).post('/api/auth/login').send({ email: u.email, password: TEST_PASSWORD });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('COMPTE_DESACTIVE');
  });

  it('valide les données envoyées', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: '' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION');
  });
});

describe('Protection des routes', () => {
  it('exige un jeton valide', async () => {
    expect((await request(app).get('/api/auth/me')).status).toBe(401);
    expect((await request(app).get('/api/auth/me').set(bearer('faux.jeton.jwt'))).status).toBe(401);
    expect((await request(app).get('/api/users')).status).toBe(401);
  });

  it("ne révèle pas l'existence des routes aux visiteurs non connectés", async () => {
    expect((await request(app).get('/api/inexistant')).status).toBe(401);
    const { token } = await loginAs(app, (await createTestUser('ADMIN')).email);
    expect((await request(app).get('/api/inexistant').set(bearer(token))).status).toBe(404);
  });

  it('renvoie le profil et les permissions avec /auth/me', async () => {
    const u = await createTestUser('ADMIN');
    const { token } = await loginAs(app, u.email);
    const res = await request(app).get('/api/auth/me').set(bearer(token));
    expect(res.status).toBe(200);
    expect(res.body.user.role.code).toBe('ADMIN');
    expect(res.body.user.permissions.every((p: string) => /\.(view|export)$/.test(p))).toBe(true);
  });
});

describe('Sessions', () => {
  it('fait tourner le jeton de rafraîchissement à chaque utilisation', async () => {
    const u = await createTestUser('GESMAT');
    const { agent, res: loginRes } = await loginAs(app, u.email);
    const first = refreshCookie(loginRes);

    const r1 = await agent.post('/api/auth/refresh');
    expect(r1.status).toBe(200);
    expect(r1.body.accessToken).toEqual(expect.any(String));
    const second = refreshCookie(r1);
    expect(second).toBeDefined();
    expect(second).not.toBe(first);

    const r2 = await agent.post('/api/auth/refresh');
    expect(r2.status).toBe(200);
  });

  it("révoque la session si un ancien jeton est réutilisé (vol présumé)", async () => {
    const u = await createTestUser('GESMAT');
    const { agent, token, res: loginRes } = await loginAs(app, u.email);
    const stolen = refreshCookie(loginRes)!.split(';')[0]; // gestock_rt=...

    expect((await agent.post('/api/auth/refresh')).status).toBe(200);

    // Pendant la période de grâce : refus sans révocation (cas des onglets simultanés)
    const inGrace = await request(app).post('/api/auth/refresh').set('Cookie', stolen);
    expect(inGrace.status).toBe(409);
    expect(inGrace.body.code).toBe('SESSION_RENOUVELEE');

    // Après la période de grâce : réutilisation = révocation de la session
    await prisma.userSession.updateMany({ where: { userId: u.id }, data: { rotatedAt: new Date(Date.now() - 60_000) } });
    const replay = await request(app).post('/api/auth/refresh').set('Cookie', stolen);
    expect(replay.status).toBe(401);

    const session = await prisma.userSession.findFirstOrThrow({ where: { userId: u.id } });
    expect(session.revokedReason).toBe('REUTILISATION');
    // Le jeton d'accès encore valide est immédiatement refusé
    expect((await request(app).get('/api/auth/me').set(bearer(token))).status).toBe(401);
    // Le titulaire légitime doit se reconnecter
    expect((await agent.post('/api/auth/refresh')).status).toBe(401);
  });

  it("ferme la session après la durée d'inactivité", async () => {
    const u = await createTestUser('GESMAT');
    const { agent } = await loginAs(app, u.email);
    await prisma.userSession.updateMany({ where: { userId: u.id }, data: { lastUsedAt: new Date(Date.now() - 31 * 60_000) } });
    const res = await agent.post('/api/auth/refresh');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('SESSION_INACTIVE');
  });

  it('la déconnexion invalide immédiatement les jetons', async () => {
    const u = await createTestUser('GESMAT');
    const { agent, token } = await loginAs(app, u.email);
    expect((await agent.post('/api/auth/logout').set(bearer(token))).status).toBe(200);
    expect((await request(app).get('/api/auth/me').set(bearer(token))).status).toBe(401);
    expect((await agent.post('/api/auth/refresh')).status).toBe(401);
    expect(await prisma.auditLog.count({ where: { userId: u.id, action: 'DECONNEXION' } })).toBe(1);
  });

  it('déconnecte aussi quand le jeton d’accès a expiré (session retrouvée par le cookie)', async () => {
    const u = await createTestUser('GESMAT');
    const { agent } = await loginAs(app, u.email);
    // Jeton d'accès expiré ou absent : seul le cookie de session est présenté
    const res = await agent.post('/api/auth/logout').set('Authorization', 'Bearer jeton.expire.invalide');
    expect(res.status).toBe(200);
    expect(String(res.headers['set-cookie'])).toMatch(/gestock_rt=;/);
    expect((await agent.post('/api/auth/refresh')).status).toBe(401);
    expect(await prisma.auditLog.count({ where: { userId: u.id, action: 'DECONNEXION' } })).toBe(1);
    // Déconnexion répétée ou sans session : réponse neutre, rien de plus dans l'audit
    expect((await request(app).post('/api/auth/logout')).status).toBe(200);
    expect(await prisma.auditLog.count({ where: { userId: u.id, action: 'DECONNEXION' } })).toBe(1);
  });
});

describe('Mot de passe', () => {
  it('bloque les routes métier tant que le mot de passe provisoire n’est pas changé', async () => {
    const u = await createTestUser('SUPER_ADMIN', { mustChangePassword: true });
    const { token } = await loginAs(app, u.email);

    const blocked = await request(app).get('/api/users').set(bearer(token));
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('MOT_DE_PASSE_A_CHANGER');
    expect((await request(app).get('/api/auth/me').set(bearer(token))).status).toBe(200);

    const weak = await request(app).post('/api/auth/change-password').set(bearer(token)).send({ currentPassword: TEST_PASSWORD, newPassword: 'court' });
    expect(weak.status).toBe(400);
    const same = await request(app).post('/api/auth/change-password').set(bearer(token)).send({ currentPassword: TEST_PASSWORD, newPassword: TEST_PASSWORD });
    expect(same.status).toBe(400);
    const wrong = await request(app).post('/api/auth/change-password').set(bearer(token)).send({ currentPassword: 'Faux2026xxx', newPassword: 'Nouveau2026Ok' });
    expect(wrong.status).toBe(400);

    const ok = await request(app).post('/api/auth/change-password').set(bearer(token)).send({ currentPassword: TEST_PASSWORD, newPassword: 'Nouveau2026Ok' });
    expect(ok.status).toBe(200);
    expect(ok.body.user.mustChangePassword).toBe(false);
    expect((await request(app).get('/api/users').set(bearer(token))).status).toBe(200);
  });

  it('ferme les autres sessions après un changement de mot de passe', async () => {
    const u = await createTestUser('GESMAT');
    const a = await loginAs(app, u.email);
    const b = await loginAs(app, u.email);
    await request(app).post('/api/auth/change-password').set(bearer(a.token)).send({ currentPassword: TEST_PASSWORD, newPassword: 'Nouveau2026Ok' });
    expect((await request(app).get('/api/auth/me').set(bearer(a.token))).status).toBe(200);
    expect((await request(app).get('/api/auth/me').set(bearer(b.token))).status).toBe(401);
  });
});
