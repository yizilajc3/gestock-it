import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { bearer, createTestUser, loginAs } from './helpers/auth';
import { stockFixture } from './helpers/stock';

/**
 * Filtres « du … au … » en journées LOCALES de l'organisation (Africa/Kinshasa, UTC+1) :
 * 23:30 UTC le dernier jour du mois = 00:30 le 1er du mois suivant à Kinshasa.
 */
const app = createApp();
let admin: string;
let gesmat: string;
let fx: Awaited<ReturnType<typeof stockFixture>>;
// Année aléatoire passée : données isolées d'une exécution à l'autre sur la base de test persistante
const year = 2001 + Math.floor(Math.random() * 20);

beforeAll(async () => {
  const sa = (await loginAs(app, (await createTestUser('SUPER_ADMIN')).email)).token;
  admin = (await loginAs(app, (await createTestUser('ADMIN')).email)).token;
  gesmat = (await loginAs(app, (await createTestUser('GESMAT')).email)).token;
  fx = await stockFixture(app, sa);
});
afterAll(() => prisma.$disconnect());

describe('Historique des mouvements : période en journées locales', () => {
  it('inclut 00:30 heure locale du 1er février et exclut 00:30 heure locale du 1er mars', async () => {
    const a = await fx.article(50, `Fuseau mouvements ${fx.s}`);
    const exit = (date: string, reason: string) => request(app).post('/api/exits').set(bearer(gesmat))
      .send({ beneficiaryId: fx.beneficiary.id, reason, movementDate: date, lines: [{ articleId: a.id, quantity: 1 }] });
    expect((await exit(`${year}-01-31T23:30:00Z`, 'Premier février, heure locale')).status).toBe(201);
    expect((await exit(`${year}-02-28T23:30:00Z`, 'Premier mars, heure locale')).status).toBe(201);

    const feb = await request(app).get(`/api/movements?articleId=${a.id}&from=${year}-02-01&to=${year}-02-28`).set(bearer(admin));
    expect(feb.status).toBe(200);
    expect(feb.body.data.map((m: { reason: string }) => m.reason)).toEqual(['Premier février, heure locale']);

    // Mêmes critères pour l'export Excel
    const xlsx = await request(app).get(`/api/reports/movements.xlsx?articleId=${a.id}&from=${year}-02-01&to=${year}-02-28`).set(bearer(admin))
      .buffer(true).parse((res, cb) => { const chunks: Buffer[] = []; res.on('data', (c: Buffer) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks))); });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsx.body as unknown as ArrayBuffer);
    const ws = wb.worksheets.filter((w) => w.name !== 'Synthèse')[0];
    expect(String(ws.getCell(2, 1).value)).toMatch(new RegExp(`^Du 01/02/${year} au 28/02/${year} - Généré le`));
    expect(ws.rowCount - 4).toBe(1); // une seule ligne de données sous l'en-tête
    // Excel n'a pas de fuseau : la cellule porte l'heure de Kinshasa (01/02 00:30), pas l'heure UTC (31/01 23:30)
    expect((ws.getCell(5, 2).value as Date).toISOString()).toBe(`${year}-02-01T00:30:00.000Z`);
    // Le nom du fichier porte la période filtrée
    expect(xlsx.headers['content-disposition']).toBe(`attachment; filename="mouvements-${year}-02-01-au-${year}-02-28.xlsx"`);

    expect((await request(app).get(`/api/movements?from=${year}-03-01&to=${year}-02-01`).set(bearer(admin))).status).toBe(400);
    expect((await request(app).get('/api/movements?from=01/02/2026').set(bearer(admin))).status).toBe(400);
  });
});

describe("Journal d'audit : période en journées locales", () => {
  it('applique les mêmes bornes locales', async () => {
    const tag = `Fuseau audit ${fx.s}`;
    await prisma.auditLog.createMany({
      data: [
        { action: 'EXPORT', category: 'RAPPORT', description: `${tag} : premier février local`, createdAt: new Date(`${year}-01-31T23:30:00Z`) },
        { action: 'EXPORT', category: 'RAPPORT', description: `${tag} : premier mars local`, createdAt: new Date(`${year}-02-28T23:30:00Z`) },
      ],
    });
    const res = await request(app).get(`/api/audit?search=${encodeURIComponent(tag)}&from=${year}-02-01&to=${year}-02-28`).set(bearer(admin));
    expect(res.status).toBe(200);
    expect(res.body.data.map((l: { description: string }) => l.description)).toEqual([`${tag} : premier février local`]);
  });
});
