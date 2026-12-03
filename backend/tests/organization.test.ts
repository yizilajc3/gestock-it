import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { bearer, createTestUser, loginAs } from './helpers/auth';

const app = createApp();
let sa: string;
let admin: string;
let gesmat: string;

const uid = () => randomUUID().slice(0, 6).toUpperCase();

beforeAll(async () => {
  sa = (await loginAs(app, (await createTestUser('SUPER_ADMIN')).email)).token;
  admin = (await loginAs(app, (await createTestUser('ADMIN')).email)).token;
  gesmat = (await loginAs(app, (await createTestUser('GESMAT')).email)).token;
});
afterAll(() => prisma.$disconnect());

/** Crée la chaîne complète Département > Unité > Service via l'API. */
async function createChain(token = sa) {
  const s = uid();
  const post = (path: string, body: object) => request(app).post(`/api/${path}`).set(bearer(token)).send(body);
  const dep = (await post('departments', { name: `Département ${s}` })).body.data;
  const unit = (await post('units', { name: `Unité ${s}`, parentId: dep.id })).body.data;
  const service = (await post('services', { name: `Service ${s}`, parentId: unit.id })).body.data;
  return { dep, unit, service, s };
}

describe('Structure organisationnelle', () => {
  it('le Super Administrateur crée la hiérarchie complète, tracée dans l’audit', async () => {
    const { dep, unit, service } = await createChain();
    expect(dep.id).toBeDefined();
    expect(unit.department.id).toBe(dep.id);
    expect(service.unit.department.id).toBe(dep.id);
    expect(await prisma.auditLog.count({ where: { entityId: { in: [dep.id, unit.id, service.id] }, action: 'CREATION' } })).toBe(3);
  });

  it('identifie chaque élément par son nom, sans code, et refuse les doublons', async () => {
    const s = uid();
    const res = await request(app).post('/api/departments').set(bearer(sa)).send({ name: `Dép ${s}` });
    expect(res.status).toBe(201);
    expect(res.body.data.code).toBeUndefined();
    const dupName = await request(app).post('/api/departments').set(bearer(sa)).send({ name: `dép ${s}` });
    expect(dupName.status).toBe(409);
    // Même nom d'unité accepté dans un autre département, refusé dans le même
    const other = (await request(app).post('/api/departments').set(bearer(sa)).send({ name: `Autre ${s}` })).body.data;
    expect((await request(app).post('/api/units').set(bearer(sa)).send({ name: `Unité ${s}`, parentId: res.body.data.id })).status).toBe(201);
    expect((await request(app).post('/api/units').set(bearer(sa)).send({ name: `Unité ${s}`, parentId: other.id })).status).toBe(201);
    expect((await request(app).post('/api/units').set(bearer(sa)).send({ name: `unité ${s}`, parentId: res.body.data.id })).status).toBe(409);
  });

  it('exige un parent existant et actif', async () => {
    expect((await request(app).post('/api/units').set(bearer(sa)).send({ name: 'Sans parent' })).status).toBe(400);
    const { dep } = await createChain();
    await request(app).patch(`/api/departments/${dep.id}/status`).set(bearer(sa)).send({ status: 'INACTIF' });
    const res = await request(app).post('/api/units').set(bearer(sa)).send({ name: 'Sous inactif', parentId: dep.id });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/désactivé/);
  });

  it('filtre par ancêtre et recherche', async () => {
    const { dep, service, s } = await createChain();
    const res = await request(app).get(`/api/services?departmentId=${dep.id}`).set(bearer(sa));
    expect(res.status).toBe(200);
    expect(res.body.data.map((x: { id: string }) => x.id)).toEqual([service.id]);
    const search = await request(app).get(`/api/services?search=${s}`).set(bearer(sa));
    expect(search.body.data.length).toBe(1);
  });

  it('modifie sans effacer la description absente du formulaire', async () => {
    const s = uid();
    const dep = (await request(app).post('/api/departments').set(bearer(sa)).send({ name: `Mod ${s}`, description: 'Garder' })).body.data;
    const res = await request(app).patch(`/api/departments/${dep.id}`).set(bearer(sa)).send({ name: `Renommé ${s}` });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ name: `Renommé ${s}`, description: 'Garder' });
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { entityId: dep.id, action: 'MODIFICATION' } });
    expect(audit.oldData).toMatchObject({ name: `Mod ${s}` });
  });

  it('supprime un élément inutilisé mais refuse si des éléments y sont rattachés', async () => {
    const { dep, service } = await createChain();
    const blocked = await request(app).delete(`/api/departments/${dep.id}`).set(bearer(sa));
    expect(blocked.status).toBe(409);
    expect(blocked.body.message).toMatch(/unité\(s\).*Désactivez/);
    expect((await request(app).delete(`/api/services/${service.id}`).set(bearer(sa))).status).toBe(200);
    expect(await prisma.service.findUnique({ where: { id: service.id } })).toBeNull();
    expect(await prisma.auditLog.count({ where: { entityId: service.id, action: 'SUPPRESSION' } })).toBe(1);
  });

  it('refuse de déplacer un élément déjà utilisé', async () => {
    const a = await createChain();
    const b = await createChain();
    const res = await request(app).patch(`/api/units/${a.unit.id}`).set(bearer(sa)).send({ parentId: b.dep.id });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('HIERARCHIE_UTILISEE');
  });

  it('ne réactive pas un élément sous un parent désactivé', async () => {
    const { dep, unit } = await createChain();
    await request(app).patch(`/api/units/${unit.id}/status`).set(bearer(sa)).send({ status: 'INACTIF' });
    await request(app).patch(`/api/departments/${dep.id}/status`).set(bearer(sa)).send({ status: 'INACTIF' });
    expect((await request(app).patch(`/api/units/${unit.id}/status`).set(bearer(sa)).send({ status: 'ACTIF' })).status).toBe(409);
  });

  it('renvoie l’arborescence, éventuellement limitée aux éléments actifs', async () => {
    const { dep, service } = await createChain();
    await request(app).patch(`/api/services/${service.id}/status`).set(bearer(sa)).send({ status: 'INACTIF' });
    const all = await request(app).get('/api/organization/tree').set(bearer(gesmat));
    const active = await request(app).get('/api/organization/tree?activeOnly=true').set(bearer(gesmat));
    const find = (tree: { id: string; units: { services: { id: string }[] }[] }[]) =>
      tree.find((d) => d.id === dep.id)!.units[0].services;
    expect(find(all.body.data)).toHaveLength(1);
    expect(find(active.body.data)).toHaveLength(0);
  });

  it('GESMAT et Administrateur consultent mais ne modifient pas la structure', async () => {
    for (const token of [gesmat, admin]) {
      expect((await request(app).get('/api/departments').set(bearer(token))).status).toBe(200);
      expect((await request(app).post('/api/departments').set(bearer(token)).send({ name: 'Pirate' })).status).toBe(403);
    }
    const { dep } = await createChain();
    expect((await request(app).delete(`/api/departments/${dep.id}`).set(bearer(gesmat))).status).toBe(403);
    expect((await request(app).patch(`/api/departments/${dep.id}`).set(bearer(admin)).send({ name: 'X' })).status).toBe(403);
  });
});

describe('Bénéficiaires', () => {
  const benef = (chain: Awaited<ReturnType<typeof createChain>>, extra: object = {}) => ({
    lastName: 'mbuyi', middleName: 'kalonji', firstName: 'patrick', jobTitle: 'Comptable',
    email: 'P.Mbuyi@Exemple.cd', phone: '+243 810 000 000',
    departmentId: chain.dep.id, unitId: chain.unit.id, serviceId: chain.service.id,
    ...extra,
  });

  it('le GESMAT crée un bénéficiaire ; les noms sont normalisés', async () => {
    const chain = await createChain();
    const res = await request(app).post('/api/beneficiaries').set(bearer(gesmat)).send(benef(chain));
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      lastName: 'MBUYI', middleName: 'KALONJI', firstName: 'Patrick', email: 'p.mbuyi@exemple.cd',
      service: { id: chain.service.id }, department: { id: chain.dep.id },
    });
    expect(res.body.data).not.toHaveProperty('matricule');
  });

  it("l'Administrateur ne peut pas créer de bénéficiaire", async () => {
    const chain = await createChain();
    expect((await request(app).post('/api/beneficiaries').set(bearer(admin)).send(benef(chain))).status).toBe(403);
    expect((await request(app).get('/api/beneficiaries').set(bearer(admin))).status).toBe(200);
  });

  it('refuse un rattachement incohérent', async () => {
    const a = await createChain();
    const b = await createChain();
    const res = await request(app).post('/api/beneficiaries').set(bearer(gesmat)).send(benef(a, { serviceId: b.service.id }));
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/n'appartient pas/);
  });

  it('refuse un rattachement à un service désactivé', async () => {
    const chain = await createChain();
    await request(app).patch(`/api/services/${chain.service.id}/status`).set(bearer(sa)).send({ status: 'INACTIF' });
    const res = await request(app).post('/api/beneficiaries').set(bearer(gesmat)).send(benef(chain));
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/désactivé/);
  });

  it('refuse le même agent deux fois dans un service (sans casse ni accents) et valide les champs', async () => {
    const chain = await createChain();
    const body = benef(chain, { firstName: 'Zoé' });
    expect((await request(app).post('/api/beneficiaries').set(bearer(gesmat)).send(body)).status).toBe(201);
    const dup = await request(app).post('/api/beneficiaries').set(bearer(gesmat)).send({ ...body, lastName: 'MBUYI', firstName: 'zoe' });
    expect(dup.status).toBe(409);
    expect(dup.body.message).toMatch(/existe déjà dans le service/);
    // Homonyme dans un autre service : accepté
    const other = await createChain();
    expect((await request(app).post('/api/beneficiaries').set(bearer(gesmat)).send(benef(other, { firstName: 'Zoé' }))).status).toBe(201);
    const invalid = await request(app).post('/api/beneficiaries').set(bearer(gesmat)).send({ ...benef(chain), email: 'pas-un-email', serviceId: 'x' });
    expect(invalid.status).toBe(400);
  });

  it('mute un bénéficiaire vers un autre service et trace l’ancien rattachement', async () => {
    const a = await createChain();
    const b = await createChain();
    const created = (await request(app).post('/api/beneficiaries').set(bearer(gesmat)).send(benef(a))).body.data;
    const res = await request(app).patch(`/api/beneficiaries/${created.id}`).set(bearer(gesmat)).send({
      departmentId: b.dep.id, unitId: b.unit.id, serviceId: b.service.id,
    });
    expect(res.status).toBe(200);
    expect(res.body.data.service.id).toBe(b.service.id);
    expect(res.body.data.middleName).toBe('KALONJI'); // champ absent = inchangé
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { entityId: created.id, action: 'MODIFICATION' } });
    expect(audit.description).toMatch(/Mutation/);
    expect(audit.oldData).toMatchObject({ service: a.service.name });
    expect(audit.newData).toMatchObject({ service: b.service.name });
  });

  it('recherche multi-mots, filtre par service et recherche rapide', async () => {
    const chain = await createChain();
    const created = (await request(app).post('/api/beneficiaries').set(bearer(gesmat)).send(benef(chain, { firstName: 'Zéphyrin' }))).body.data;

    const list = await request(app).get(`/api/beneficiaries?serviceId=${chain.service.id}&search=mbuyi zéphyrin`).set(bearer(admin));
    expect(list.status).toBe(200);
    expect(list.body.data.map((b: { id: string }) => b.id)).toEqual([created.id]);

    const lookup = await request(app).get(`/api/beneficiaries/lookup?q=${encodeURIComponent('zéphyrin mbuyi')}`).set(bearer(gesmat));
    expect(lookup.status).toBe(200);
    expect(lookup.body.data[0]).toMatchObject({ id: created.id, unit: { id: chain.unit.id }, department: { id: chain.dep.id } });

    // Un bénéficiaire désactivé n'apparaît plus dans la recherche rapide
    await request(app).patch(`/api/beneficiaries/${created.id}/status`).set(bearer(gesmat)).send({ status: 'INACTIF' });
    expect((await request(app).get(`/api/beneficiaries/lookup?q=${encodeURIComponent('zéphyrin mbuyi')}`).set(bearer(gesmat))).body.data.map((b: { id: string }) => b.id)).not.toContain(created.id);
  });

  it('supprime un bénéficiaire sans sortie', async () => {
    const chain = await createChain();
    const created = (await request(app).post('/api/beneficiaries').set(bearer(gesmat)).send(benef(chain))).body.data;
    expect((await request(app).delete(`/api/beneficiaries/${created.id}`).set(bearer(admin))).status).toBe(403);
    expect((await request(app).delete(`/api/beneficiaries/${created.id}`).set(bearer(gesmat))).status).toBe(200);
    expect((await request(app).get(`/api/beneficiaries/${created.id}`).set(bearer(gesmat))).status).toBe(404);
  });
});
