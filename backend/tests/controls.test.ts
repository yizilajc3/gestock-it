import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { notifyUsersWith } from '../src/modules/notifications/notifications.service';
import { bearer, createTestUser, loginAs } from './helpers/auth';
import { stockFixture } from './helpers/stock';

const app = createApp();
let sa: string;
let gesmat: string;
let fx: Awaited<ReturnType<typeof stockFixture>>;
let closedBefore = 0;
const year = new Date().getFullYear();

beforeAll(async () => {
  sa = (await loginAs(app, (await createTestUser('SUPER_ADMIN')).email)).token;
  gesmat = (await loginAs(app, (await createTestUser('GESMAT')).email)).token;
  fx = await stockFixture(app, sa);
  closedBefore = (await request(app).get('/api/settings/exercise').set(bearer(sa))).body.data.closedThroughYear;
});
afterAll(async () => {
  // La base de test est partagée : l'exercice clos est remis comme avant
  await request(app).put('/api/settings/exercise').set(bearer(sa)).send({ closedThroughYear: closedBefore, reason: 'Fin des tests de clôture' });
  await prisma.$disconnect();
});

const article = async (nature: 'DURABLE' | 'CONSOMMABLE' = 'CONSOMMABLE', stock = 20) => {
  const r = await request(app).post('/api/articles').set(bearer(sa)).send({
    designation: `Contrôle ${fx.s} ${Math.random().toString(36).slice(2, 7)}`, categoryId: fx.category.id, unitOfMeasureId: fx.uom.id,
    initialStock: stock, minThreshold: 0, criticalThreshold: 0, nature, budget: 'EXPLOITATION',
  });
  return r.body.data as { id: string };
};
const exit = (body: object) => request(app).post('/api/exits').set(bearer(gesmat)).send({ reason: 'Contrôle', beneficiaryId: fx.beneficiary.id, ...body });

describe("Clôture d'exercice", () => {
  it("fige un exercice clos : ni bon daté, ni annulation, ni plan ; l'exercice en cours ne se clôt pas", async () => {
    const a = await article();
    const lastYear = `${year - 1}-06-15T10:00:00.000Z`;
    const old = await exit({ movementDate: lastYear, lines: [{ articleId: a.id, quantity: 1 }] });
    expect(old.status).toBe(201);

    expect((await request(app).put('/api/settings/exercise').set(bearer(gesmat)).send({ closedThroughYear: year - 1, reason: 'Essai sans droit' })).status).toBe(403);
    expect((await request(app).put('/api/settings/exercise').set(bearer(sa)).send({ closedThroughYear: year, reason: 'Trop tôt' })).status).toBe(400);
    const close = await request(app).put('/api/settings/exercise').set(bearer(sa)).send({ closedThroughYear: year - 1, reason: 'Clôture annuelle' });
    expect(close.status).toBe(200);

    const late = await exit({ movementDate: lastYear, lines: [{ articleId: a.id, quantity: 1 }] });
    expect(late.status).toBe(409);
    expect(late.body.code).toBe('EXERCICE_CLOS');
    expect((await request(app).post(`/api/exits/${old.body.data.id}/cancel`).set(bearer(gesmat)).send({ reason: 'Annulation dans un exercice clos' })).status).toBe(409);
    expect((await request(app).post('/api/allocations').set(bearer(gesmat)).send({ year: year - 1, articleId: a.id, departmentId: fx.dep.id, quantity: 2 })).status).toBe(409);
    // L'exercice en cours reste ouvert
    expect((await exit({ lines: [{ articleId: a.id, quantity: 1 }] })).status).toBe(201);
  });
});

describe('Procédure de départ', () => {
  it("refuse de désactiver un agent ou un département qui détient encore du matériel ou une licence", async () => {
    const pc = await article('DURABLE', 5);
    const r = await exit({ lines: [{ articleId: pc.id, quantity: 1 }] });
    const [eq] = await prisma.equipmentAssignment.findMany({ where: { exitMovementId: r.body.data.id } });
    const off = await request(app).patch(`/api/beneficiaries/${fx.beneficiary.id}/status`).set(bearer(sa)).send({ status: 'INACTIF' });
    expect(off.status).toBe(409);
    expect(off.body.code).toBe('MATERIEL_DETENU');

    // Licence attribuée au département
    const lic = await request(app).post('/api/licenses').set(bearer(sa)).send({ software: `Départ ${fx.s}`, type: 'PERPETUELLE', seats: 2, budget: 'EXPLOITATION' });
    const as = await request(app).post(`/api/licenses/${lic.body.data.id}/assignments`).set(bearer(sa)).send({ target: 'DEPARTEMENT', departmentId: fx.dep.id });
    expect((await request(app).patch(`/api/departments/${fx.dep.id}/status`).set(bearer(sa)).send({ status: 'INACTIF' })).status).toBe(409);

    // Restitution et libération : la désactivation passe
    await request(app).post(`/api/equipment/${eq.id}/return`).set(bearer(gesmat)).send({ outcome: 'STOCK', condition: 'BON', reason: "Départ de l'agent" });
    await request(app).post(`/api/licenses/assignments/${as.body.data.id}/release`).set(bearer(sa)).send({ reason: 'Fin de mission' });
    expect(await prisma.equipmentAssignment.count({ where: { status: 'AFFECTE', beneficiaryId: fx.beneficiary.id } })).toBe(0);
  });
});

describe('Preuve de remise', () => {
  it('joint une pièce au bon de sortie, à la saisie comme après coup', async () => {
    const pdf = Buffer.from('%PDF-1.4\n% décharge de test\n');
    const up = () => request(app).post('/api/attachments').set(bearer(gesmat)).attach('file', pdf, { filename: 'decharge.pdf', contentType: 'application/pdf' });
    const first = await up();
    expect(first.status).toBe(201);
    const a = await article();
    const r = await exit({ lines: [{ articleId: a.id, quantity: 1 }], attachmentIds: [first.body.data.id] });
    expect(r.status).toBe(201);
    expect(r.body.data.attachments).toHaveLength(1);

    const second = await up();
    const late = await request(app).post(`/api/exits/${r.body.data.id}/attachments`).set(bearer(gesmat)).send({ attachmentIds: [second.body.data.id] });
    expect(late.status).toBe(200);
    expect(late.body.data.attachments).toHaveLength(2);
  });
});

describe('Notifications ciblées', () => {
  it("ne notifie pas un utilisateur à qui le Super Administrateur a retiré les notifications", async () => {
    const quiet = await createTestUser('ADMIN');
    const loud = await createTestUser('ADMIN');
    const access = (await request(app).get(`/api/users/${quiet.id}/access`).set(bearer(sa))).body.data;
    await request(app).put(`/api/users/${quiet.id}/access`).set(bearer(sa)).send({ permissions: access.rolePermissions.filter((p: string) => p !== 'notifications.view'), budgets: ['INVESTISSEMENT', 'EXPLOITATION'] });
    const title = `Contrôle ${fx.s}`;
    await notifyUsersWith({ level: 'INFO', title, message: 'Test' });
    expect(await prisma.notification.count({ where: { userId: quiet.id, title } })).toBe(0);
    expect(await prisma.notification.count({ where: { userId: loud.id, title } })).toBe(1);
  });
});
