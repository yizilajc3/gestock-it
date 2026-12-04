import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { checkLicenseExpiry } from '../src/modules/alerts/alerts.service';
import { bearer, createTestUser, loginAs } from './helpers/auth';
import { stockFixture } from './helpers/stock';

const app = createApp();
let sa: string;
let admin: string;
let gesmat: string;
let fx: Awaited<ReturnType<typeof stockFixture>>;

beforeAll(async () => {
  sa = (await loginAs(app, (await createTestUser('SUPER_ADMIN')).email)).token;
  admin = (await loginAs(app, (await createTestUser('ADMIN')).email)).token;
  gesmat = (await loginAs(app, (await createTestUser('GESMAT')).email)).token;
  fx = await stockFixture(app, sa);
});
afterAll(() => prisma.$disconnect());

const inDays = (n: number) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const create = (body: object, token = gesmat) =>
  request(app).post('/api/licenses').set(bearer(token)).send({ software: `Logiciel ${fx.s}`, type: 'ABONNEMENT', seats: 3, budget: 'EXPLOITATION', expiryDate: inDays(400), ...body });
const assign = (id: string, body: object) => request(app).post(`/api/licenses/${id}/assignments`).set(bearer(gesmat)).send(body);

describe('Licences : registre et clé chiffrée', () => {
  it('crée une licence avec un code automatique ; la clé est chiffrée et jamais renvoyée', async () => {
    const r = await create({ licenseKey: 'ABCDE-12345-SECRET', publisher: 'Éditeur', cost: 1200.5, supplierId: fx.supplier.id });
    expect(r.status).toBe(201);
    expect(r.body.data.code).toMatch(/^LIC-\d{4}$/);
    expect(r.body.data).toMatchObject({ hasKey: true, seats: 3, usedSeats: 0, freeSeats: 3, expiryState: 'EN_COURS', cost: 1200.5 });
    expect(JSON.stringify(r.body)).not.toContain('SECRET');
    const stored = await prisma.softwareLicense.findUniqueOrThrow({ where: { id: r.body.data.id } });
    expect(stored.keyEncrypted).toMatch(/^v1:/);
    expect(stored.keyEncrypted).not.toContain('SECRET');

    const list = await request(app).get('/api/licenses').query({ search: fx.s }).set(bearer(admin));
    expect(JSON.stringify(list.body)).not.toContain('SECRET');
    expect(JSON.stringify(list.body)).not.toContain('keyEncrypted');

    // Consultation : réservée, tracée
    expect((await request(app).post(`/api/licenses/${r.body.data.id}/key`).set(bearer(admin))).status).toBe(403);
    const key = await request(app).post(`/api/licenses/${r.body.data.id}/key`).set(bearer(gesmat));
    expect(key.body.data.key).toBe('ABCDE-12345-SECRET');
    const log = await prisma.auditLog.findFirst({ where: { entityId: r.body.data.id, action: 'CONSULTATION' } });
    expect(log?.description).toMatch(/Consultation de la clé/);
    expect(JSON.stringify(log)).not.toContain('SECRET');
  });

  it("exige une date d'expiration pour un abonnement, pas pour une licence perpétuelle", async () => {
    expect((await create({ expiryDate: '' })).status).toBe(400);
    const perp = await create({ type: 'PERPETUELLE', expiryDate: inDays(10), budget: 'INVESTISSEMENT' });
    expect(perp.status).toBe(201);
    expect(perp.body.data).toMatchObject({ expiryDate: null, expiryState: 'PERPETUELLE', budget: 'INVESTISSEMENT' });
    expect((await create({}, admin)).status).toBe(403);
  });

  it('un coût non renseigné reste vide (pas 0)', async () => {
    const r = await create({ cost: null });
    expect(r.status).toBe(201);
    expect(r.body.data.cost).toBeNull();
    expect((await create({ cost: '' })).body.data.cost).toBeNull();
  });
});

describe('Licences : attributions', () => {
  it('attribue à un agent, un département, un service et un poste, sans dépasser le nombre de postes', async () => {
    const lic = (await create({ seats: 4 })).body.data;
    expect((await assign(lic.id, { target: 'AGENT', beneficiaryId: fx.beneficiary.id })).status).toBe(201);
    expect((await assign(lic.id, { target: 'DEPARTEMENT', departmentId: fx.dep.id })).status).toBe(201);
    expect((await assign(lic.id, { target: 'SERVICE', serviceId: fx.service.id })).status).toBe(201);
    const full = await assign(lic.id, { target: 'POSTE', device: 'PC-COMPTA-02', seats: 2 });
    expect(full.status).toBe(409);
    expect(full.body.code).toBe('LICENCE_COMPLETE');
    expect((await assign(lic.id, { target: 'POSTE', device: 'PC-COMPTA-02' })).status).toBe(201);
    // Doublon sur la même cible
    expect((await assign(lic.id, { target: 'AGENT', beneficiaryId: fx.beneficiary.id })).status).toBe(409);
    // Cible incomplète
    expect((await assign(lic.id, { target: 'AGENT' })).status).toBe(400);

    const detail = await request(app).get(`/api/licenses/${lic.id}`).set(bearer(admin));
    expect(detail.body.data).toMatchObject({ usedSeats: 4, freeSeats: 0 });
    expect(detail.body.data.assignments).toHaveLength(4);
    // Impossible de réduire sous les places attribuées
    expect((await request(app).patch(`/api/licenses/${lic.id}`).set(bearer(gesmat)).send({ seats: 2 })).status).toBe(409);
  });

  it("libère une attribution (historique conservé) ; elle n'est jamais supprimée", async () => {
    const lic = (await create({ seats: 1 })).body.data;
    const a = (await assign(lic.id, { target: 'POSTE', device: 'PC-ACCUEIL' })).body.data;
    expect((await request(app).post(`/api/licenses/assignments/${a.id}/release`).set(bearer(gesmat)).send({ reason: 'Poste remplacé' })).status).toBe(200);
    expect((await request(app).post(`/api/licenses/assignments/${a.id}/release`).set(bearer(gesmat)).send({ reason: 'Encore' })).status).toBe(409);
    // La place est de nouveau libre
    expect((await assign(lic.id, { target: 'POSTE', device: 'PC-ACCUEIL-2' })).status).toBe(201);
    const detail = await request(app).get(`/api/licenses/${lic.id}`).set(bearer(admin));
    expect(detail.body.data.assignments.map((x: { releasedAt: string | null }) => !!x.releasedAt)).toEqual([false, true]);
    await expect(prisma.licenseAssignment.delete({ where: { id: a.id } })).rejects.toThrow(/ATTRIBUTION_IMMUABLE/);
    // Cible incohérente refusée par la base
    await expect(prisma.licenseAssignment.create({ data: { licenseId: lic.id, target: 'POSTE', device: null, assignedById: (await prisma.user.findFirstOrThrow()).id } })).rejects.toThrow();
  });

  it("refuse d'attribuer une licence expirée", async () => {
    const lic = (await create({ expiryDate: inDays(-5) })).body.data;
    expect(lic.expiryState).toBe('EXPIREE');
    expect((await assign(lic.id, { target: 'POSTE', device: 'PC-1' })).status).toBe(400);
  });
});

describe('Licences : alerte de renouvellement', () => {
  it('alerte 90 jours avant (et après) l’échéance, et se résout au renouvellement', async () => {
    const soon = (await create({ software: `Antivirus ${fx.s}`, expiryDate: inDays(60) })).body.data;
    const late = (await create({ software: `Messagerie ${fx.s}`, expiryDate: inDays(200) })).body.data;
    await checkLicenseExpiry();
    const open = await prisma.alertLog.findMany({ where: { type: 'LICENCE_EXPIRATION', status: 'ACTIVE', licenseId: { in: [soon.id, late.id] } } });
    expect(open.map((a) => a.licenseId)).toEqual([soon.id]);
    expect(open[0].message).toMatch(/dans 60 jour/);

    // Onglet « à renouveler »
    const proche = await request(app).get('/api/licenses').query({ echeance: 'proche', search: fx.s }).set(bearer(admin));
    expect(proche.body.data.map((l: { id: string }) => l.id)).toContain(soon.id);
    expect(proche.body.data.map((l: { id: string }) => l.id)).not.toContain(late.id);

    // Renouvellement : l'alerte est résolue
    const renewed = await request(app).patch(`/api/licenses/${soon.id}`).set(bearer(gesmat)).send({ expiryDate: inDays(425) });
    expect(renewed.status).toBe(200);
    expect(await prisma.alertLog.count({ where: { licenseId: soon.id, status: 'ACTIVE' } })).toBe(0);
    const log = await prisma.auditLog.findFirst({ where: { entityId: soon.id, action: 'MODIFICATION' }, orderBy: { createdAt: 'desc' } });
    expect(log?.description).toMatch(/renouvelée jusqu'au/);
  });

  it('exporte le registre en Excel (licences et attributions)', async () => {
    const res = await request(app).get('/api/reports/licenses.xlsx').query({ budget: 'EXPLOITATION', search: fx.s })
      .set(bearer(admin)).buffer(true).parse((r, cb) => { const d: Buffer[] = []; r.on('data', (c: Buffer) => d.push(c)); r.on('end', () => cb(null, Buffer.concat(d))); });
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toMatch(/filename="licences-be-\d{4}-\d{2}-\d{2}\.xlsx"/);
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body as Buffer);
    expect(wb.worksheets.filter((w) => w.name !== 'Synthèse').map((w) => w.name)).toEqual(['Licences', 'Attributions']);
    expect(JSON.stringify(wb.worksheets.filter((w) => w.name !== 'Synthèse').map((w) => w.getSheetValues()))).not.toContain('SECRET');
  });
});
