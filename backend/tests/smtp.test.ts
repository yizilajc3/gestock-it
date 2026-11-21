import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { explainSmtpError } from '../src/modules/mail/smtp-errors';
import { bearer, createTestUser, loginAs } from './helpers/auth';

const app = createApp();
let sa: string;
beforeAll(async () => {
  sa = (await loginAs(app, (await createTestUser('SUPER_ADMIN')).email)).token;
});
afterAll(() => prisma.$disconnect());

const target = { host: 'mail.exemple.cd', port: 993, secure: true, username: 'stock@exemple.cd', hasPassword: true };

describe('Messages d’erreur SMTP', () => {
  it('reconnaît un serveur IMAP répondant à la place du SMTP (port 993)', () => {
    const e = Object.assign(new Error('Invalid greeting. response=* OK [CAPABILITY IMAP4rev1 AUTH=PLAIN] Dovecot ready.'), { code: 'EPROTOCOL' });
    const msg = explainSmtpError(e, target);
    expect(msg).toMatch(/réception \(IMAP\/POP\)/);
    expect(msg).toMatch(/465.*587/);
  });

  it('explique une authentification refusée et signale l’absence de mot de passe', () => {
    const e = Object.assign(new Error('Invalid login: 535 Authentication failed'), { code: 'EAUTH', responseCode: 535 });
    expect(explainSmtpError(e, { ...target, port: 465, hasPassword: false })).toMatch(/Authentification refusée.*Aucun mot de passe/);
  });

  it('explique un mauvais réglage SSL, un serveur introuvable et un délai dépassé', () => {
    expect(explainSmtpError(new Error('ssl3_get_record:wrong version number'), { ...target, port: 587 })).toMatch(/Réglage SSL incorrect/);
    expect(explainSmtpError(Object.assign(new Error('getaddrinfo ENOTFOUND smtp.x'), { code: 'EDNS' }), target)).toMatch(/introuvable/);
    expect(explainSmtpError(Object.assign(new Error('Connection timeout'), { code: 'ETIMEDOUT' }), target)).toMatch(/Pas de réponse/);
  });
});

describe('Validation de la configuration SMTP', () => {
  const base = { enabled: true, host: 'mail.exemple.cd', username: 'stock@exemple.cd', fromName: 'GESTOCK IT', fromEmail: 'stock@exemple.cd', recipients: [] };

  it('refuse un port de réception (IMAP/POP) et un réglage SSL incohérent', async () => {
    const imap = await request(app).put('/api/settings/email').set(bearer(sa)).send({ ...base, port: 993, secure: true });
    expect(imap.status).toBe(400);
    expect(JSON.stringify(imap.body)).toMatch(/réception \(IMAP\/POP\)/);
    expect((await request(app).put('/api/settings/email').set(bearer(sa)).send({ ...base, port: 465, secure: false })).status).toBe(400);
    expect((await request(app).put('/api/settings/email').set(bearer(sa)).send({ ...base, port: 587, secure: true })).status).toBe(400);
  });

  it('accepte 465 en SSL/TLS et 587 en STARTTLS', async () => {
    expect((await request(app).put('/api/settings/email').set(bearer(sa)).send({ ...base, port: 465, secure: true })).status).toBe(200);
    expect((await request(app).put('/api/settings/email').set(bearer(sa)).send({ ...base, port: 587, secure: false })).status).toBe(200);
  });
});
