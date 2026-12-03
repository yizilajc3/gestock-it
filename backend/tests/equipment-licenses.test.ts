import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { bearer, createTestUser, loginAs } from './helpers/auth';
import { stockFixture } from './helpers/stock';

const app = createApp();
let sa: string;
let gesmat: string;
let fx: Awaited<ReturnType<typeof stockFixture>>;
/** Seconde direction, avec un agent, pour les réaffectations entre directions */
let dir2: { id: string };
let agent2: { id: string };

beforeAll(async () => {
  sa = (await loginAs(app, (await createTestUser('SUPER_ADMIN')).email)).token;
  gesmat = (await loginAs(app, (await createTestUser('GESMAT')).email)).token;
  fx = await stockFixture(app, sa);
  const post = (path: string, body: object) => request(app).post(`/api/${path}`).set(bearer(sa)).send(body).then((r) => r.body.data);
  dir2 = await post('directions', { code: `D2${fx.s}`, name: `Direction 2 ${fx.s}`, parentId: fx.dep.id });
  const unit2 = await post('units', { code: `U2${fx.s}`, name: `Unité 2 ${fx.s}`, parentId: dir2.id });
  const serv2 = await post('services', { code: `S2${fx.s}`, name: `Service 2 ${fx.s}`, parentId: unit2.id });
  agent2 = await post('beneficiaries', { matricule: `M2${fx.s}`, lastName: 'MUTOMBO', firstName: 'Paul', departmentId: fx.dep.id, directionId: dir2.id, unitId: unit2.id, serviceId: serv2.id });
});
afterAll(() => prisma.$disconnect());

const article = async (nature: 'DURABLE' | 'CONSOMMABLE', stock = 10) =>
  (await request(app).post('/api/articles').set(bearer(sa)).send({
    designation: `Phase 2 ${fx.s} ${Math.random().toString(36).slice(2, 7)}`, categoryId: fx.category.id, unitOfMeasureId: fx.uom.id,
    initialStock: stock, minThreshold: 0, criticalThreshold: 0, nature, budget: 'INVESTISSEMENT',
  })).body.data as { id: string };
const exit = (body: object) => request(app).post('/api/exits').set(bearer(gesmat)).send({ reason: 'Phase 2', ...body });
const units = (movementId: string) => prisma.equipmentAssignment.findMany({ where: { exitMovementId: movementId, previousId: null } });

describe('Équipements : responsable, garantie, état au retour', () => {
  it("exige un agent responsable de la même direction pour un équipement affecté à une direction", async () => {
    const pc = await article('DURABLE');
    const lines = [{ articleId: pc.id, quantity: 1 }];
    expect((await exit({ target: 'DIRECTION', directionId: fx.dir.id, lines })).status).toBe(400);
    expect((await exit({ target: 'DIRECTION', directionId: fx.dir.id, responsibleId: agent2.id, lines })).status).toBe(400); // autre direction
    const ok = await exit({ target: 'DIRECTION', directionId: fx.dir.id, responsibleId: fx.beneficiary.id, lines });
    expect(ok.status).toBe(201);
    expect((await units(ok.body.data.id))[0].responsibleId).toBe(fx.beneficiary.id);
    // Un consommable vers une direction n'a pas besoin de responsable
    const paper = await article('CONSOMMABLE');
    expect((await exit({ target: 'DIRECTION', directionId: fx.dir.id, lines: [{ articleId: paper.id, quantity: 1 }] })).status).toBe(201);
    // Le responsable ne part pas tant qu'il répond d'un équipement
    expect((await request(app).patch(`/api/beneficiaries/${fx.beneficiary.id}/status`).set(bearer(sa)).send({ status: 'INACTIF' })).status).toBe(409);
    const list = await request(app).get('/api/equipment').query({ search: 'KALALA' }).set(bearer(gesmat));
    expect(list.body.data.some((e: { responsibleLabel: string | null }) => e.responsibleLabel?.startsWith('KALALA'))).toBe(true);
  });

  it("enregistre la garantie et l'état constaté au retour", async () => {
    const pc = await article('DURABLE');
    const r = await exit({ beneficiaryId: fx.beneficiary.id, lines: [{ articleId: pc.id, quantity: 1 }] });
    const [u] = await units(r.body.data.id);
    const id = await request(app).patch(`/api/equipment/${u.id}/identification`).set(bearer(gesmat)).send({ inventoryNumber: `G-${fx.s}`, warrantyUntil: '2028-06-30' });
    expect(id.status).toBe(200);
    expect(id.body.data.warrantyUntil).toMatch(/^2028-06-30/);
    expect((await request(app).post(`/api/equipment/${u.id}/return`).set(bearer(gesmat)).send({ outcome: 'STOCK', reason: 'Sans état' })).status).toBe(400);
    const back = await request(app).post(`/api/equipment/${u.id}/return`).set(bearer(gesmat)).send({ outcome: 'STOCK', condition: 'DEFECTUEUX', reason: 'Écran fêlé' });
    expect(back.status).toBe(200);
    expect(back.body.data.returnCondition).toBe('DEFECTUEUX');
  });
});

describe("Plan d'affectation : réaffectations entre directions", () => {
  it('compte un équipement réaffecté chez sa nouvelle direction', async () => {
    const pc = await article('DURABLE');
    const year = new Date().getFullYear();
    await request(app).post('/api/allocations').set(bearer(gesmat)).send({ year, articleId: pc.id, directionId: dir2.id, quantity: 2 });
    const r = await exit({ beneficiaryId: fx.beneficiary.id, lines: [{ articleId: pc.id, quantity: 1 }] });
    const [u] = await units(r.body.data.id);
    const done = async (directionId: string) => {
      const ind = await request(app).get('/api/allocations').query({ year, directionId, budget: 'INVESTISSEMENT' }).set(bearer(sa));
      const d = ind.body.data.byDirection[0];
      return [...(d?.items ?? []), ...(d?.outOfPlanItems ?? [])].find((l: { articleId: string }) => l.articleId === pc.id)?.done ?? 0;
    };
    expect(await done(fx.dir.id)).toBe(1);
    expect(await done(dir2.id)).toBe(0);
    const re = await request(app).post(`/api/equipment/${u.id}/reassign`).set(bearer(gesmat)).send({ target: 'AGENT', beneficiaryId: agent2.id, reason: 'Mutation vers la direction 2' });
    expect(re.status).toBe(201);
    expect(await done(dir2.id)).toBe(1);
    expect(await done(fx.dir.id)).toBe(0);
  });
});

describe('Licences : poste du registre et renouvellements', () => {
  it("attribue une licence à un poste du registre et historise chaque renouvellement", async () => {
    const pc = await article('DURABLE');
    const r = await exit({ beneficiaryId: fx.beneficiary.id, lines: [{ articleId: pc.id, quantity: 1, equipment: [{ inventoryNumber: `PC-${fx.s}` }] }] });
    const [u] = await units(r.body.data.id);
    const in1y = new Date(Date.now() + 365 * 864e5).toISOString().slice(0, 10);
    const in2y = new Date(Date.now() + 730 * 864e5).toISOString().slice(0, 10);
    const lic = (await request(app).post('/api/licenses').set(bearer(sa)).send({ software: `Bureautique ${fx.s}`, type: 'ABONNEMENT', seats: 3, budget: 'INVESTISSEMENT', expiryDate: in1y, cost: 100 })).body.data;

    const a = await request(app).post(`/api/licenses/${lic.id}/assignments`).set(bearer(sa)).send({ target: 'POSTE', equipmentId: u.id });
    expect(a.status).toBe(201);
    expect(a.body.data.device).toBe(`PC-${fx.s}`);
    const detail = await request(app).get(`/api/licenses/${lic.id}`).set(bearer(sa));
    expect(detail.body.data.assignments[0].equipment.inventoryNumber).toBe(`PC-${fx.s}`);

    expect((await request(app).patch(`/api/licenses/${lic.id}`).set(bearer(sa)).send({ expiryDate: in2y, cost: 120 })).status).toBe(200);
    const after = (await request(app).get(`/api/licenses/${lic.id}`).set(bearer(sa))).body.data;
    expect(after.renewals).toEqual([expect.objectContaining({ previousExpiry: in1y, newExpiry: in2y, cost: 120 })]);
    await expect(prisma.licenseRenewal.deleteMany({ where: { licenseId: lic.id } })).rejects.toThrow(/RENOUVELLEMENT_IMMUABLE/);
  });
});
