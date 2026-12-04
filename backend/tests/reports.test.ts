import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { generatePeriodicReport } from '../src/modules/alerts/report.service';
import { outbox } from '../src/modules/mail/mail.service';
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

/** Téléchargement binaire. */
const download = (url: string, token = admin) =>
  request(app).get(url).set(bearer(token)).buffer(true).parse((res, cb) => {
    const chunks: Buffer[] = [];
    res.on('data', (c: Buffer) => chunks.push(c));
    res.on('end', () => cb(null, Buffer.concat(chunks)));
  });

async function workbook(buf: Buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  return wb;
}

describe('Exports Excel et PDF', () => {
  it("exporte l'état du stock filtré en Excel, avec en-têtes et totaux", async () => {
    const a = await fx.article(12, `Export ${fx.s}`);
    await request(app).post('/api/exits').set(bearer(gesmat)).send({ beneficiaryId: fx.beneficiary.id, reason: 'Export', lines: [{ articleId: a.id, quantity: 2 }] });

    const res = await download(`/api/reports/stock-state.xlsx?categoryId=${fx.category.id}&search=${encodeURIComponent(`Export ${fx.s}`)}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('spreadsheetml');
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="situation-du-stock-\d{4}-\d{2}-\d{2}\.xlsx"/);
    const wb = await workbook(res.body as Buffer);
    // Feuille de synthèse en tête : critères et chiffres clés
    expect(wb.worksheets[0].name).toBe('Synthèse');
    const synth = JSON.stringify(wb.worksheets[0].getSheetValues());
    expect(synth).toContain('Chiffres clés');
    expect(synth).toContain(`« Export ${fx.s} »`);
    const ws = wb.worksheets.filter((w) => w.name !== 'Synthèse')[0];
    expect(String(ws.getCell(1, 1).value)).toMatch(/Situation du stock/);
    expect(ws.getRow(4).getCell(1).value).toBe('Désignation'); // plus de colonne Code
    expect(ws.getRow(5).getCell(1).value).toBe(`Export ${fx.s}`);
    expect(ws.getRow(5).getCell(6).value).toBe(2); // sorties (nombre, pas texte)
    expect(ws.getRow(5).getCell(8).value).toBe(10); // disponible
    expect(String(ws.getRow(6).getCell(1).value)).toMatch(/^TOTAL/);
  });

  it("exporte l'état du stock en PDF", async () => {
    const res = await download('/api/reports/stock-state.pdf');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect((res.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('exporte les mouvements filtrés : une ligne par article de chaque bon', async () => {
    const a = await fx.article(0);
    const b = await fx.article(0);
    const m = (await request(app).post('/api/entries').set(bearer(gesmat)).send({
      supplierId: fx.supplier.id, lines: [{ articleId: a.id, quantity: 5, unitPrice: 2.5 }, { articleId: b.id, quantity: 3 }],
    })).body.data;
    const res = await download(`/api/reports/movements.xlsx?type=ENTREE&search=${m.number}`);
    expect(res.status).toBe(200);
    const ws = (await workbook(res.body as Buffer)).worksheets.filter((w) => w.name !== 'Synthèse')[0];
    expect(ws.rowCount).toBe(6); // titre, sous-titre, vide, en-tête + 2 lignes
    const values = [ws.getRow(5), ws.getRow(6)].map((r) => [r.getCell(1).value, r.getCell(8).value]);
    expect(values).toEqual(expect.arrayContaining([[m.number, 5], [m.number, 3]]));
    expect(ws.getRow(5).getCell(2).value).toBeInstanceOf(Date);
  });

  it("exporte le journal d'audit et l'analyse des consommations (plusieurs feuilles)", async () => {
    const audit = await download('/api/reports/audit.xlsx?view=connexions');
    expect(audit.status).toBe(200);
    const aws = (await workbook(audit.body as Buffer)).worksheets.filter((w) => w.name !== 'Synthèse')[0];
    expect(String(aws.getCell(1, 1).value)).toMatch(/Historique des connexions/);
    // Libellés en clair (comme à l'écran), pas les codes internes
    const labels = new Set<string>();
    for (let i = 5; i <= aws.rowCount; i++) labels.add(`${String(aws.getCell(i, 3).value)}|${String(aws.getCell(i, 4).value)}|${String(aws.getCell(i, 5).value)}`);
    expect([...labels].join(' ')).not.toMatch(/SUPER_ADMIN|ECHEC_CONNEXION|AUTHENTIFICATION/);
    expect([...labels].some((l) => l.includes('|Connexion|Authentification'))).toBe(true);

    // Filtres repris en clair dans le sous-titre, période dans le nom du fichier
    const filtered = await download('/api/reports/audit.xlsx?action=SORTIE_STOCK,ANNULATION&category=MOUVEMENT&from=2026-01-01&to=2026-01-31');
    expect(filtered.headers['content-disposition']).toBe('attachment; filename="audit-operations-2026-01-01-au-2026-01-31.xlsx"');
    expect(String((await workbook(filtered.body as Buffer)).worksheets.filter((w) => w.name !== 'Synthèse')[0].getCell(2, 1).value))
      .toMatch(/^Du 01\/01\/2026 au 31\/01\/2026, actions : Sortie de stock, Annulation, types : Mouvements - Généré le/);

    const consumption = await download('/api/reports/consumption.xlsx?period=30d');
    expect(consumption.status).toBe(200);
    expect((await workbook(consumption.body as Buffer)).worksheets.filter((w) => w.name !== 'Synthèse').map((w) => w.name)).toEqual(['Articles', 'Départements', 'Services', 'Bénéficiaires', 'Forte hausse']);
    expect((await download('/api/reports/consumption.pdf?period=15d')).status).toBe(200);
  });

  it('trace chaque export dans le journal d’audit', async () => {
    await download('/api/reports/stock-state.xlsx?stockState=RUPTURE', gesmat);
    const log = await prisma.auditLog.findFirst({ where: { action: 'EXPORT', userRole: 'GESMAT' }, orderBy: { createdAt: 'desc' } });
    expect(log?.description).toMatch(/Export XLSX : situation du stock/);
  });

  it('refuse un format inconnu et les visiteurs anonymes', async () => {
    expect((await download('/api/reports/stock-state.csv')).status).toBe(400);
    expect((await request(app).get('/api/reports/stock-state.xlsx')).status).toBe(401);
  });

  it('exporte le rapport périodique et le joint en PDF à l’email', async () => {
    await request(app).put('/api/settings/email').set(bearer(sa)).send({
      enabled: true, host: 'smtp.test.local', port: 587, secure: false, fromName: 'GESTOCK IT', recipients: ['rapports@test.local'],
    });
    const before = outbox.length;
    const now = new Date(Date.UTC(2100 + Math.floor(Math.random() * 300), Math.floor(Math.random() * 12), 10, 8));
    const { log } = await generatePeriodicReport({ now, force: true });
    const mail = outbox.slice(before).find((m) => m.subject.includes('Rapport de consommation'));
    expect(mail?.attachments?.[0]).toMatchObject({ contentType: 'application/pdf' });
    expect(mail!.attachments![0].content.subarray(0, 5).toString()).toBe('%PDF-');

    const report = log!.payload as { period: { from: string; to: string } };
    expect(mail!.attachments![0].filename).toBe(`rapport-consommation-${report.period.from}-au-${report.period.to}.pdf`);

    const xlsx = await download(`/api/reports/periodic/${log!.id}.xlsx`);
    expect(xlsx.status).toBe(200);
    // Même nom que la pièce jointe, sans date de génération en plus de la période
    expect(xlsx.headers['content-disposition']).toBe(`attachment; filename="rapport-consommation-${report.period.from}-au-${report.period.to}.xlsx"`);
    const wb = await workbook(xlsx.body as Buffer);
    expect(wb.worksheets.filter((w) => w.name !== 'Synthèse')).toHaveLength(5);
    // Aucun en-tête tronqué : chaque colonne est au moins aussi large que son titre
    for (const ws of wb.worksheets.filter((w) => w.name !== 'Synthèse')) {
      ws.getRow(4).eachCell((cell, col) => {
        expect(ws.getColumn(col).width ?? 0, `${ws.name} / ${String(cell.value)}`).toBeGreaterThanOrEqual(String(cell.value).length);
      });
    }
    expect((await download('/api/reports/periodic/00000000-0000-4000-8000-000000000000.pdf')).status).toBe(404);
  });
});
