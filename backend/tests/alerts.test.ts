import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { checkHighConsumption, checkStockAlerts } from '../src/modules/alerts/alerts.service';
import { generatePeriodicReport, type PeriodicReport } from '../src/modules/alerts/report.service';
import { outbox } from '../src/modules/mail/mail.service';
import { decryptSecret } from '../src/utils/crypto';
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
  // Envoi d'emails activé (transport « json » en test : aucun email réel)
  const res = await request(app).put('/api/settings/email').set(bearer(sa)).send({
    enabled: true, host: 'smtp.test.local', port: 587, secure: false, username: 'gestock', password: 'Secret-SMTP-2026',
    fromName: 'GESTOCK IT', fromEmail: 'stock@test.local', recipients: ['magasin@test.local'],
  });
  expect(res.status).toBe(200);
});
afterAll(() => prisma.$disconnect());

const exit = (articleId: string, quantity: number, date?: string) =>
  request(app).post('/api/exits').set(bearer(gesmat)).send({ beneficiaryId: fx.beneficiary.id, reason: 'Test alertes', movementDate: date, lines: [{ articleId, quantity }] });
const entry = (articleId: string, quantity: number, date?: string) =>
  request(app).post('/api/entries').set(bearer(gesmat)).send({ supplierId: fx.supplier.id, movementDate: date, lines: [{ articleId, quantity }] });
const alertsOf = (articleId: string) => prisma.alertLog.findMany({ where: { articleId }, orderBy: { triggeredAt: 'asc' } });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('Alertes de stock', () => {
  it('déclenche une rupture dès que le stock atteint zéro, sans doublon', async () => {
    const a = await fx.article(3);
    expect((await exit(a.id, 3)).status).toBe(201);
    let logs = await alertsOf(a.id);
    expect(logs.filter((l) => l.type === 'RUPTURE')).toHaveLength(1);
    expect(logs[0]).toMatchObject({ status: 'ACTIVE', quantityAtTrigger: 0, openKey: `RUPTURE:${a.id}` });

    // Contrôles répétés (tâche planifiée) : aucune nouvelle alerte
    await checkStockAlerts();
    await checkStockAlerts([a.id]);
    logs = await alertsOf(a.id);
    expect(logs.filter((l) => l.type === 'RUPTURE')).toHaveLength(1);

    // Notification dans l'application pour le gestionnaire
    const notif = await prisma.notification.findFirst({ where: { userId: gesmatId, alertType: 'RUPTURE', message: { contains: a.designation } } });
    expect(notif).not.toBeNull();
  });

  it('résout l’alerte au réapprovisionnement puis la redéclenche si la rupture revient', async () => {
    const a = await fx.article(1);
    await exit(a.id, 1);
    await entry(a.id, 10);
    // (stock initial 1 ≤ seuil 2 : une alerte « stock faible » existe aussi depuis la création)
    let logs = (await alertsOf(a.id)).filter((l) => l.type === 'RUPTURE');
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ status: 'RESOLUE', openKey: null });
    expect(logs[0].resolvedAt).not.toBeNull();

    await exit(a.id, 10);
    logs = (await alertsOf(a.id)).filter((l) => l.type === 'RUPTURE');
    expect(logs.filter((l) => l.status === 'ACTIVE')).toHaveLength(1);
    expect(logs).toHaveLength(2);
  });

  it('déclenche « stock faible » au seuil minimum, puis bascule en rupture', async () => {
    const a = await fx.article(5); // seuil minimum = 2
    await exit(a.id, 3); // reste 2 = seuil
    let logs = await alertsOf(a.id);
    expect(logs.map((l) => [l.type, l.status])).toEqual([['STOCK_FAIBLE', 'ACTIVE']]);
    await exit(a.id, 2); // reste 0
    logs = await alertsOf(a.id);
    expect(logs.find((l) => l.type === 'STOCK_FAIBLE')!.status).toBe('RESOLUE');
    expect(logs.find((l) => l.type === 'RUPTURE')!.status).toBe('ACTIVE');
  });

  it('réagit au relèvement d’un seuil et ignore les articles désactivés', async () => {
    const a = await fx.article(8);
    await request(app).patch(`/api/articles/${a.id}`).set(bearer(gesmat)).send({ minThreshold: 10 });
    expect((await alertsOf(a.id)).map((l) => l.type)).toEqual(['STOCK_FAIBLE']);
    await request(app).patch(`/api/articles/${a.id}/status`).set(bearer(gesmat)).send({ status: 'INACTIF' });
    expect((await alertsOf(a.id))[0].status).toBe('RESOLUE');
  });

  it('envoie un email récapitulatif aux destinataires configurés', async () => {
    const before = outbox.length;
    const a = await fx.article(1, `Email ${fx.s}`);
    await exit(a.id, 1);
    const ruptureMail = () => outbox.slice(before).find((m) => m.html.includes(a.designation) && /Rupture/.test(m.subject));
    for (let i = 0; i < 30 && !ruptureMail(); i++) await wait(100); // envoi en arrière-plan
    const mail = ruptureMail();
    expect(mail).toBeDefined();
    expect(mail!.to).toContain('magasin@test.local');
    expect(mail!.subject).toMatch(/Rupture/);
    // Logo de l'organisation intégré au message (image jointe référencée par cid)
    expect(mail!.html).toContain('cid:logo-sep@gestock-it');
    expect(mail!.inlineImages).toEqual(['logo-sep@gestock-it']);
    const rupture = async () => (await alertsOf(a.id)).find((l) => l.type === 'RUPTURE');
    for (let i = 0; i < 30 && !(await rupture())?.emailSentAt; i++) await wait(100);
    expect((await rupture())!.emailSentAt).not.toBeNull();
  });

  it('n’envoie pas d’email pour une alerte résolue avant l’envoi (annulation ou entrée immédiate)', async () => {
    const before = outbox.length;
    const a = await fx.article(1, `Bref ${fx.s}`);
    expect((await exit(a.id, 1)).status).toBe(201); // rupture ouverte...
    expect((await entry(a.id, 10)).status).toBe(201); // ...puis résolue aussitôt (délai d'envoi : 300 ms en test)
    await wait(1200);
    const rupture = (await alertsOf(a.id)).find((l) => l.type === 'RUPTURE')!;
    expect(rupture.status).toBe('RESOLUE');
    expect(rupture.emailSentAt).toBeNull();
    expect(rupture.emailError).toMatch(/résolue avant l'envoi/);
    expect(outbox.slice(before).some((m) => m.html.includes(a.designation))).toBe(false);
  });

  it('liste les alertes actives par type avec le stock actuel', async () => {
    const res = await request(app).get('/api/alerts?type=RUPTURE&status=ACTIVE&pageSize=100').set(bearer(admin));
    expect(res.status).toBe(200);
    expect(res.body.data.every((l: { type: string; status: string }) => l.type === 'RUPTURE' && l.status === 'ACTIVE')).toBe(true);
    expect(res.body.data[0].article.balance.quantity).toBe(0);
    const summary = await request(app).get('/api/alerts/summary').set(bearer(admin));
    expect(summary.body.data.RUPTURE).toBeGreaterThan(0);
  });
});

describe('Forte consommation', () => {
  it('signale un consommable dont les sorties s’envolent, une seule fois', async () => {
    const a = await fx.article(0, `Forte ${fx.s}`);
    const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
    await entry(a.id, 500, daysAgo(40));
    await exit(a.id, 5, daysAgo(20)); // période précédente
    await exit(a.id, 40, daysAgo(3)); // période courante : +700 %

    const first = await checkHighConsumption();
    expect(first.opened).toBeGreaterThanOrEqual(1);
    const logs = (await alertsOf(a.id)).filter((l) => l.type === 'FORTE_CONSOMMATION');
    expect(logs).toHaveLength(1);
    expect(logs[0].message).toMatch(/— quantité sortie en 15 jours : \d+ \S+, contre \d+ la période précédente \(\+700 %\)\./);
    await checkHighConsumption();
    expect((await alertsOf(a.id)).filter((l) => l.type === 'FORTE_CONSOMMATION')).toHaveLength(1);
  });
});

describe('Rapport périodique', () => {
  it('génère le rapport une seule fois par période, avec recommandations', async () => {
    const a = await fx.article(0, `Rapport ${fx.s}`); // rupture → doit être recommandé
    const now = new Date(Date.UTC(2030 + Math.floor(Math.random() * 60), Math.floor(Math.random() * 12), 1 + Math.floor(Math.random() * 27), 8));
    const first = await generatePeriodicReport({ now, force: true });
    expect(first.created).toBe(true);
    const report = first.log!.payload as unknown as PeriodicReport;
    expect(report.period.days).toBe(15);
    const reco = report.recommendations.find((r) => r.articleId === a.id);
    expect(reco).toMatchObject({ available: 0, suggestedQuantity: 4 }); // 2 × seuil minimum (2)
    expect(report.outOfStock.some((r) => r.articleId === a.id)).toBe(true);

    const second = await generatePeriodicReport({ now, force: true });
    expect(second.created).toBe(false);
    expect(second.log!.id).toBe(first.log!.id);

    const list = await request(app).get('/api/alerts/reports').set(bearer(admin));
    expect(list.body.data.some((r: { id: string }) => r.id === first.log!.id)).toBe(true);
    const detail = await request(app).get(`/api/alerts/reports/${first.log!.id}`).set(bearer(admin));
    expect(detail.body.data.payload.recommendations.length).toBeGreaterThan(0);
  });
});

describe('Paramètres et configuration email', () => {
  it('chiffre le mot de passe SMTP et ne le renvoie jamais', async () => {
    const res = await request(app).get('/api/settings/email').set(bearer(sa));
    expect(res.status).toBe(200);
    expect(res.body.data).not.toHaveProperty('passwordEncrypted');
    expect(res.body.data.hasPassword).toBe(true);
    const row = await prisma.emailSetting.findFirstOrThrow();
    expect(row.passwordEncrypted).not.toContain('Secret-SMTP-2026');
    expect(decryptSecret(row.passwordEncrypted)).toBe('Secret-SMTP-2026');
    const audit = await prisma.auditLog.findFirst({ where: { description: { contains: 'configuration email' } }, orderBy: { createdAt: 'desc' } });
    expect(JSON.stringify(audit)).not.toContain('Secret-SMTP-2026');
  });

  it('envoie un email de test', async () => {
    const before = outbox.length;
    const res = await request(app).post('/api/settings/email/test').set(bearer(sa)).send({ to: 'test@exemple.cd' });
    expect(res.status).toBe(200);
    expect(outbox.length).toBe(before + 1);
  });

  it('réserve paramètres, email et règles au Super Administrateur', async () => {
    for (const t of [admin, gesmat]) {
      expect((await request(app).put('/api/settings/general').set(bearer(t)).send({ 'organization.name': 'Pirate' })).status).toBe(403);
      expect((await request(app).get('/api/settings/email').set(bearer(t))).status).toBe(403);
      expect((await request(app).patch('/api/settings/alert-rules/RUPTURE').set(bearer(t)).send({ enabled: false })).status).toBe(403);
    }
    expect((await request(app).get('/api/settings/general').set(bearer(admin))).status).toBe(200);
  });

  it('valide et trace la modification des paramètres généraux', async () => {
    expect((await request(app).put('/api/settings/general').set(bearer(sa)).send({ 'documents.entryPrefix': 'BS', 'documents.exitPrefix': 'BS' })).status).toBe(400);
    expect((await request(app).put('/api/settings/general').set(bearer(sa)).send({ 'app.timezone': 'Mars/Olympus' })).status).toBe(400);
    const name = `Organisation ${fx.s}`;
    const res = await request(app).put('/api/settings/general').set(bearer(sa)).send({ 'organization.name': name });
    expect(res.status).toBe(200);
    expect(res.body.changed).toEqual(['organization.name']);
    expect(await prisma.auditLog.count({ where: { action: 'MODIFICATION_PARAMETRES', newData: { path: '$."organization.name"', equals: name } } })).toBe(1);
  });

  it('valide les règles d’alerte (planification cron, paramètres)', async () => {
    expect((await request(app).patch('/api/settings/alert-rules/FORTE_CONSOMMATION').set(bearer(sa)).send({ cronSchedule: 'tous les jours' })).status).toBe(400);
    expect((await request(app).patch('/api/settings/alert-rules/FORTE_CONSOMMATION').set(bearer(sa)).send({ parameters: { periodDays: 1, increasePercent: 50, minQuantity: 10 } })).status).toBe(400);
    const ok = await request(app).patch('/api/settings/alert-rules/FORTE_CONSOMMATION').set(bearer(sa)).send({ cronSchedule: '0 8 * * *', parameters: { periodDays: 15, increasePercent: 50, minQuantity: 10 } });
    expect(ok.status).toBe(200);
    expect(ok.body.data.cronSchedule).toBe('0 8 * * *');
  });
});

describe('Notifications', () => {
  it('liste, compte et marque comme lues ses propres notifications', async () => {
    const list = await request(app).get('/api/notifications?unread=true').set(bearer(gesmat));
    expect(list.status).toBe(200);
    expect(list.body.unread).toBeGreaterThan(0);
    const first = list.body.data[0];
    expect((await request(app).patch(`/api/notifications/${first.id}/read`).set(bearer(gesmat))).status).toBe(200);
    // Un autre utilisateur ne peut pas toucher cette notification
    expect((await request(app).patch(`/api/notifications/${first.id}/read`).set(bearer(admin))).status).toBe(404);
    expect((await request(app).post('/api/notifications/read-all').set(bearer(gesmat))).status).toBe(200);
    expect((await request(app).get('/api/notifications').set(bearer(gesmat))).body.unread).toBe(0);
  });
});
