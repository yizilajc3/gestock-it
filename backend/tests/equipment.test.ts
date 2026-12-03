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
let fx: Awaited<ReturnType<typeof stockFixture>>;

beforeAll(async () => {
  sa = (await loginAs(app, (await createTestUser('SUPER_ADMIN')).email)).token;
  admin = (await loginAs(app, (await createTestUser('ADMIN')).email)).token;
  gesmat = (await loginAs(app, (await createTestUser('GESMAT')).email)).token;
  fx = await stockFixture(app, sa);
});
afterAll(() => prisma.$disconnect());

const uid = () => Math.random().toString(36).slice(2, 8).toUpperCase();
const article = async (nature: 'DURABLE' | 'CONSOMMABLE', stock = 20) => {
  const r = await request(app).post('/api/articles').set(bearer(sa)).send({
    designation: `Équipement ${fx.s} ${uid()}`, categoryId: fx.category.id, unitOfMeasureId: fx.uom.id,
    initialStock: stock, minThreshold: 0, criticalThreshold: 0, nature, budget: 'INVESTISSEMENT',
  });
  expect(r.status).toBe(201);
  return r.body.data as { id: string; designation: string };
};
const exit = (body: object, token = gesmat) => request(app).post('/api/exits').set(bearer(token)).send({ reason: 'Dotation en équipement', ...body });
const assignments = (movementId: string) => prisma.equipmentAssignment.findMany({ where: { exitMovementId: movementId }, orderBy: [{ inventoryNumber: 'asc' }] });

describe('Sorties : destinataire agent, département, service ou lieu', () => {
  it('rattache chaque sortie à un département, sans agent pour un département, un service ou un lieu', async () => {
    const a = await article('CONSOMMABLE');
    const lines = [{ articleId: a.id, quantity: 1 }];

    const dir = await exit({ target: 'DEPARTEMENT', departmentId: fx.dep.id, lines });
    expect(dir.status).toBe(201);
    expect(dir.body.data).toMatchObject({ beneficiary: null, department: { id: fx.dep.id }, service: null, location: null });

    const svc = await exit({ target: 'SERVICE', serviceId: fx.service.id, lines });
    expect(svc.body.data).toMatchObject({ beneficiary: null, service: { id: fx.service.id }, unit: { id: fx.unit.id }, department: { id: fx.dep.id } });

    const lieu = await exit({ target: 'LIEU', location: 'Salle de réunion 2', departmentId: fx.dep.id, lines });
    expect(lieu.body.data).toMatchObject({ beneficiary: null, location: 'Salle de réunion 2', department: { id: fx.dep.id } });

    const agent = await exit({ beneficiaryId: fx.beneficiary.id, lines }); // destinataire par défaut : un agent
    expect(agent.body.data).toMatchObject({ beneficiary: { id: fx.beneficiary.id }, service: { id: fx.service.id } });

    // Destinataire incomplet
    expect((await exit({ target: 'DEPARTEMENT', lines })).status).toBe(400);
    expect((await exit({ target: 'LIEU', location: 'Hall', lines })).status).toBe(400);
    expect((await exit({ target: 'AGENT', lines })).status).toBe(400);
    // Un consommable n'est pas suivi nominativement
    expect(await prisma.equipmentAssignment.count({ where: { articleId: a.id } })).toBe(0);
    const bad = await exit({ target: 'DEPARTEMENT', departmentId: fx.dep.id, lines: [{ articleId: a.id, quantity: 1, equipment: [{ serialNumber: 'X1' }] }] });
    expect(bad.status).toBe(400);
  });
});

describe('Équipements durables : suivi nominatif', () => {
  it('crée une affectation par unité, avec les identifiants saisis, uniques parmi les équipements en service', async () => {
    const pc = await article('DURABLE');
    const inv = `INV-${uid()}`;
    const r = await exit({
      target: 'LIEU', location: 'Bureau 104', serviceId: fx.service.id, responsibleId: fx.beneficiary.id,
      lines: [{ articleId: pc.id, quantity: 3, equipment: [{ serialNumber: `SN-${inv}`, inventoryNumber: inv }, { inventoryNumber: `${inv}-B` }] }],
    });
    expect(r.status).toBe(201);
    const rows = await assignments(r.body.data.id);
    expect(rows).toHaveLength(3);
    expect(rows.every((x) => x.status === 'AFFECTE' && x.target === 'LIEU' && x.location === 'Bureau 104' && x.departmentId === fx.dep.id)).toBe(true);
    expect(rows.filter((x) => x.inventoryNumber).map((x) => x.inventoryNumber)).toEqual([inv, `${inv}-B`]);
    expect(r.body.data.equipment).toHaveLength(3);

    // Même n° d'inventaire déjà en service : refusé
    const dup = await exit({ target: 'DEPARTEMENT', departmentId: fx.dep.id, responsibleId: fx.beneficiary.id, lines: [{ articleId: pc.id, quantity: 1, equipment: [{ inventoryNumber: inv }] }] });
    expect(dup.status).toBe(409);
    // Identification complétée plus tard
    const blank = rows.find((x) => !x.inventoryNumber)!;
    const id = await request(app).patch(`/api/equipment/${blank.id}/identification`).set(bearer(gesmat)).send({ inventoryNumber: `${inv}-C`, serialNumber: 'SN-C' });
    expect(id.status).toBe(200);
    expect(id.body.data).toMatchObject({ inventoryNumber: `${inv}-C`, serialNumber: 'SN-C' });

    const list = await request(app).get('/api/equipment').query({ search: inv }).set(bearer(admin));
    expect(list.status).toBe(200);
    expect(list.body.meta.total).toBe(3);
    // Le nom du service commence déjà par « Service » : pas de doublon
    expect(list.body.data[0].targetLabel).toBe(`Bureau 104 (${fx.service.name})`);
  });

  it('restitue en stock (bon de retour déduit du fait), met au rebut, réaffecte avec historique', async () => {
    const pc = await article('DURABLE', 10);
    const year = new Date().getFullYear();
    await request(app).post('/api/allocations').set(bearer(gesmat)).send({ year, articleId: pc.id, departmentId: fx.dep.id, quantity: 4 });
    const r = await exit({ beneficiaryId: fx.beneficiary.id, lines: [{ articleId: pc.id, quantity: 3 }] });
    const [a, b, c] = await assignments(r.body.data.id);
    expect(await fx.stock(pc.id)).toBe(7);

    // Retour en stock
    const back = await request(app).post(`/api/equipment/${a.id}/return`).set(bearer(gesmat)).send({ outcome: 'STOCK', condition: 'USAGE', reason: "Départ de l'agent" });
    expect(back.status).toBe(200);
    expect(back.body.data).toMatchObject({ status: 'RESTITUE', returnMovement: { number: expect.any(String) } });
    expect(await fx.stock(pc.id)).toBe(8);
    const entry = await prisma.stockMovement.findUniqueOrThrow({ where: { id: back.body.data.returnMovement.id } });
    expect(entry).toMatchObject({ type: 'ENTREE', supplierId: null, departmentId: fx.dep.id, budget: 'INVESTISSEMENT' });
    // Le bon de retour ne s'annule pas ; l'affectation close ne se rouvre pas
    expect((await request(app).post(`/api/entries/${entry.id}/cancel`).set(bearer(gesmat)).send({ reason: 'Annulation du retour pour test' })).status).toBe(409);
    expect((await request(app).post(`/api/equipment/${a.id}/return`).set(bearer(gesmat)).send({ outcome: 'REBUT', reason: 'Deuxième clôture' })).status).toBe(409);

    // Fait du plan : 3 sorties - 1 retour
    const ind = await request(app).get('/api/allocations').query({ year, departmentId: fx.dep.id, budget: 'INVESTISSEMENT' }).set(bearer(admin));
    expect(ind.body.data.byDepartment[0].items.find((l: { articleId: string }) => l.articleId === pc.id)).toMatchObject({ planned: 4, done: 2, remaining: 2 });

    // Rebut : pas de retour en stock
    const scrap = await request(app).post(`/api/equipment/${b.id}/return`).set(bearer(gesmat)).send({ outcome: 'REBUT', reason: 'Écran cassé, irréparable' });
    expect(scrap.body.data.status).toBe('REBUT');
    expect(await fx.stock(pc.id)).toBe(8);

    // Réaffectation vers un département : nouvelle ligne liée, historique complet
    const re = await request(app).post(`/api/equipment/${c.id}/reassign`).set(bearer(gesmat)).send({ target: 'DEPARTEMENT', departmentId: fx.dep.id, responsibleId: fx.beneficiary.id, reason: 'Poste partagé du département' });
    expect(re.status).toBe(201);
    expect(re.body.data).toMatchObject({ status: 'AFFECTE', target: 'DEPARTEMENT', previousId: c.id });
    expect(re.body.data.history.map((h: { status: string }) => h.status)).toEqual(['REAFFECTE', 'AFFECTE']);
    expect(await fx.stock(pc.id)).toBe(8);
    expect((await request(app).post(`/api/equipment/${re.body.data.id}/reassign`).set(bearer(gesmat)).send({ target: 'DEPARTEMENT', departmentId: fx.dep.id, responsibleId: fx.beneficiary.id, reason: 'Même destinataire' })).status).toBe(400);

    // Le bon de sortie ne s'annule plus : des équipements ont déjà changé de situation
    const late = await request(app).post(`/api/exits/${r.body.data.id}/cancel`).set(bearer(gesmat)).send({ reason: 'Annulation tardive du bon' });
    expect(late.status).toBe(409);
    // 3 unités touchées (restituée, au rebut, réaffectée), et non 4 étapes d'historique
    expect(late.body.message).toMatch(/^3 équipement\(s\)/);
    // Les lignes ne se suppriment jamais
    await expect(prisma.equipmentAssignment.delete({ where: { id: a.id } })).rejects.toThrow(/AFFECTATION_IMMUABLE/);
  });

  it("annule les affectations avec le bon de sortie tant qu'elles sont intactes", async () => {
    const pc = await article('DURABLE', 5);
    const r = await exit({ target: 'SERVICE', serviceId: fx.service.id, responsibleId: fx.beneficiary.id, lines: [{ articleId: pc.id, quantity: 2 }] });
    const c = await request(app).post(`/api/exits/${r.body.data.id}/cancel`).set(bearer(gesmat)).send({ reason: 'Erreur de destinataire' });
    expect(c.status).toBe(200);
    expect((await assignments(r.body.data.id)).map((x) => x.status)).toEqual(['ANNULE', 'ANNULE']);
    expect(await fx.stock(pc.id)).toBe(5);
  });

  it('réserve la gestion à ceux qui font les sorties', async () => {
    const pc = await article('DURABLE', 2);
    const r = await exit({ beneficiaryId: fx.beneficiary.id, lines: [{ articleId: pc.id, quantity: 1 }] });
    const [a] = await assignments(r.body.data.id);
    expect((await request(app).post(`/api/equipment/${a.id}/return`).set(bearer(admin)).send({ outcome: 'STOCK', condition: 'BON', reason: 'Essai sans droit' })).status).toBe(403);
    expect((await request(app).get(`/api/equipment/${a.id}`).set(bearer(admin))).status).toBe(200);
  });
});
