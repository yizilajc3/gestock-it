import { randomBytes } from 'node:crypto';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { hashToken } from '../src/utils/tokens';
import { bearer, createTestUser, loginAs, TEST_PASSWORD } from './helpers/auth';
import { stockFixture } from './helpers/stock';

const app = createApp();
let sa: string;
let gesmat: string;
let admin: string;
let fx: Awaited<ReturnType<typeof stockFixture>>;

beforeAll(async () => {
  sa = (await loginAs(app, (await createTestUser('SUPER_ADMIN')).email)).token;
  gesmat = (await loginAs(app, (await createTestUser('GESMAT')).email)).token;
  admin = (await loginAs(app, (await createTestUser('ADMIN')).email)).token;
  fx = await stockFixture(app, sa);
});
afterAll(() => prisma.$disconnect());

async function workbook(headers: string[], rows: (string | number)[][]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Import');
  ws.addRow(headers);
  for (const r of rows) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
const send = (kind: string, file: Buffer, simulate: boolean, token = gesmat) =>
  request(app).post(`/api/imports/${kind}${simulate ? '?simulation=1' : ''}`).set(bearer(token)).attach('file', file, 'import.xlsx');

describe('Import en masse', () => {
  it('refuse une « bombe ZIP » avant de la décompresser en mémoire', async () => {
    const zip = new JSZip();
    zip.file('[Content_Types].xml', '<Types/>');
    zip.file('xl/worksheets/sheet1.xml', Buffer.alloc(60 * 1024 * 1024, 0x20));
    const bomb = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } });
    expect(bomb.length).toBeLessThan(1024 * 1024);
    const res = await send('articles', bomb, true);
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/décompressé/);
  });

  it('fournit un modèle Excel avec les valeurs acceptées', async () => {
    const res = await request(app).get('/api/imports/articles/template').set(bearer(gesmat)).buffer(true)
      .parse((r, cb) => { const chunks: Buffer[] = []; r.on('data', (c: Buffer) => chunks.push(c)); r.on('end', () => cb(null, Buffer.concat(chunks))); });
    expect(res.status).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Articles', 'Aide', 'Valeurs valables']);
    expect(wb.worksheets[0].getRow(1).getCell(1).value).toBe('Désignation *');
    expect((await request(app).get('/api/imports/inconnu/template').set(bearer(gesmat))).status).toBe(404);
  });

  it('simule, refuse en bloc un fichier avec erreurs, puis importe les articles', async () => {
    const headers = ['Désignation *', 'Catégorie *', 'Unité *', 'Seuil minimum *', 'Seuil critique *', 'Stock initial', 'Coût unitaire initial'];
    const first = `Import ${fx.s} A`;
    const bad = await workbook(headers, [
      [first, fx.category.name, fx.uom.abbreviation, 5, 2, 10, '3,5'],
      [first.toUpperCase(), 'CATEGORIE-INCONNUE', fx.uom.abbreviation, 1, 0, 0, ''],
    ]);
    const sim = await send('articles', bad, true);
    expect(sim.status).toBe(200);
    expect(sim.body.data).toMatchObject({ simulated: true, total: 2, valid: 1, invalid: 1, created: 0 });
    const errors = sim.body.data.rows[1].errors.join(' | ');
    expect(errors).toMatch(/Catégorie : « CATEGORIE-INCONNUE » introuvable/);
    expect(errors).toMatch(/en double dans le fichier \(ligne 2\)/);
    // Import refusé en bloc : rien n'est créé
    expect((await send('articles', bad, false)).body.data.created).toBe(0);
    expect(await prisma.article.count({ where: { designation: { startsWith: `Import ${fx.s}` } } })).toBe(0);

    const good = await workbook(headers, [
      [first, fx.category.name, fx.uom.abbreviation, 5, 2, 10, '3,5'],
      [`Import ${fx.s} B`, fx.category.name, fx.uom.name, 1, 0, '', ''],
    ]);
    const res = await send('articles', good, false);
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ simulated: false, created: 2 });
    const a = await prisma.article.findFirstOrThrow({ where: { designation: first } });
    expect(a.initialStock).toBe(10);
    expect(Number(a.initialUnitCost)).toBe(3.5);
    // Réimport : les désignations sont désormais prises
    expect((await send('articles', good, true)).body.data.rows[0].errors.join()).toMatch(/existe déjà/);
  });

  it('importe des bénéficiaires depuis le département, l’unité et le service', async () => {
    const headers = ['Nom *', 'Prénom *', 'Fonction', 'Département *', 'Unité *', 'Service *'];
    const file = await workbook(headers, [
      [`mbuyi${fx.s}`, 'paul', 'Comptable', fx.dep.name, fx.unit.name, fx.service.name],
      [`tshala${fx.s}`, 'anne', '', fx.dep.name.toUpperCase(), fx.unit.name, fx.service.name],
    ]);
    const wrong = await send('beneficiaries', await workbook(headers, [[`a${fx.s}`, 'b', '', fx.dep.name, 'Unité inconnue', fx.service.name]]), true);
    expect(wrong.body.data.rows[0].errors.join()).toMatch(/introuvable ou inactif dans l'unité « Unité inconnue »/);
    const res = await send('beneficiaries', file, false);
    expect(res.status).toBe(201);
    expect(res.body.data.created).toBe(2);
    const b = await prisma.beneficiary.findFirstOrThrow({ where: { lastName: `MBUYI${fx.s}`, serviceId: fx.service.id } });
    expect(b).toMatchObject({ firstName: 'Paul', serviceId: fx.service.id, unitId: fx.unit.id, departmentId: fx.dep.id });
    expect((await send('beneficiaries', file, true)).body.data.invalid).toBe(2);
  });

  it("contrôle le fichier et les droits", async () => {
    expect((await send('articles', Buffer.from('pas un classeur'), true)).body.message).toMatch(/modèle Excel/);
    const missing = await workbook(['Désignation *'], [['X']]);
    expect((await send('articles', missing, true)).status).toBe(400);
    expect((await send('articles', await workbook(['Désignation *'], []), true, admin)).status).toBe(403);
  });
});

describe('Mot de passe oublié', () => {
  it("répond de la même façon que le compte existe ou non, et crée un lien à usage unique", async () => {
    const user = await createTestUser('GESMAT');
    const unknown = await request(app).post('/api/auth/forgot-password').send({ email: `inconnu-${fx.s}@exemple.cd` });
    const known = await request(app).post('/api/auth/forgot-password').send({ email: user.email });
    expect(unknown.status).toBe(200);
    expect(known.body.message).toBe(unknown.body.message);
    // Le lien est créé en arrière-plan, après la réponse
    await vi.waitFor(async () => expect(await prisma.passwordResetToken.count({ where: { userId: user.id, usedAt: null } })).toBe(1), { timeout: 5000 });
    // Une nouvelle demande invalide la précédente
    await request(app).post('/api/auth/forgot-password').send({ email: user.email });
    await vi.waitFor(async () => expect(await prisma.passwordResetToken.count({ where: { userId: user.id } })).toBe(2), { timeout: 5000 });
    expect(await prisma.passwordResetToken.count({ where: { userId: user.id, usedAt: null } })).toBe(1);
  });

  it('change le mot de passe, débloque le compte, ferme les sessions et refuse un second usage', async () => {
    const user = await createTestUser('GESMAT');
    const { token: session } = await loginAs(app, user.email);
    await prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: 5, lockedUntil: new Date(Date.now() + 3_600_000) } });
    const token = randomBytes(32).toString('base64url');
    await prisma.passwordResetToken.create({ data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 60_000) } });

    expect((await request(app).post('/api/auth/reset-password').send({ token, newPassword: 'court' })).status).toBe(400);
    const ok = await request(app).post('/api/auth/reset-password').send({ token, newPassword: 'NouveauSecret2026' });
    expect(ok.status).toBe(200);
    expect((await request(app).get('/api/auth/me').set(bearer(session))).status).toBe(401);
    expect((await request(app).post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(401);
    expect((await loginAs(app, user.email, 'NouveauSecret2026')).token).toBeTruthy();
    const again = await request(app).post('/api/auth/reset-password').send({ token, newPassword: 'AutreSecret2026' });
    expect(again.status).toBe(400);
    expect(again.body.code).toBe('LIEN_INVALIDE');

    const expired = randomBytes(32).toString('base64url');
    await prisma.passwordResetToken.create({ data: { userId: user.id, tokenHash: hashToken(expired), expiresAt: new Date(Date.now() - 1000) } });
    expect((await request(app).post('/api/auth/reset-password').send({ token: expired, newPassword: 'AutreSecret2026' })).status).toBe(400);
  });
});
