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

const createEntry = (token: string, body: object) => request(app).post('/api/entries').set(bearer(token)).send(body);

const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

describe("Entrées de stock", () => {
  it('le GESMAT enregistre une entrée multi-articles : stock mis à jour, numéro, audit', async () => {
    const a = await fx.article(5);
    const b = await fx.article(0);
    const res = await createEntry(gesmat, {
      supplierId: fx.supplier.id, invoiceNumber: 'FAC-001', observation: 'Livraison complète',
      lines: [{ articleId: a.id, quantity: 10, unitPrice: 12.5 }, { articleId: b.id, quantity: 3 }],
    });
    expect(res.status).toBe(201);
    const m = res.body.data;
    expect(m.number).toMatch(/^BE-BE-\d{4}-\d{5}$/);
    expect(m).toMatchObject({ type: 'ENTREE', status: 'VALIDE', invoiceNumber: 'FAC-001', supplier: { id: fx.supplier.id } });
    expect(m.totals).toEqual({ lines: 2, quantity: 13, value: 125 });
    const lineA = m.items.find((i: { articleId: string }) => i.articleId === a.id);
    expect(lineA).toMatchObject({ stockBefore: 5, stockAfter: 15, direction: 'ENTRANT' });
    expect(await fx.stock(a.id)).toBe(15);
    expect(await fx.stock(b.id)).toBe(3);
    const audits = await prisma.auditLog.findMany({ where: { movementRef: m.number, action: 'ENTREE_STOCK' } });
    expect(audits).toHaveLength(2);
    expect(audits.find((x) => x.articleId === a.id)).toMatchObject({ quantityBefore: 5, quantityAfter: 15, userRole: 'GESMAT' });
  });

  it("l'Administrateur consulte mais ne peut ni enregistrer ni annuler une entrée", async () => {
    const a = await fx.article(0);
    expect((await createEntry(admin, { supplierId: fx.supplier.id, lines: [{ articleId: a.id, quantity: 1 }] })).status).toBe(403);
    const m = (await createEntry(gesmat, { supplierId: fx.supplier.id, lines: [{ articleId: a.id, quantity: 1 }] })).body.data;
    expect((await request(app).get('/api/entries').set(bearer(admin))).status).toBe(200);
    expect((await request(app).get(`/api/entries/${m.id}`).set(bearer(admin))).status).toBe(200);
    expect((await request(app).post(`/api/entries/${m.id}/cancel`).set(bearer(admin)).send({ reason: 'Tentative non autorisée' })).status).toBe(403);
    expect(await fx.stock(a.id)).toBe(1);
  });

  it('valide les données : lignes, quantités, doublons, date future, fournisseur', async () => {
    const a = await fx.article(0);
    const base = { supplierId: fx.supplier.id };
    const cases = [
      { ...base, lines: [] },
      { ...base, lines: [{ articleId: a.id, quantity: 0 }] },
      { ...base, lines: [{ articleId: a.id, quantity: 2.5 }] },
      { ...base, lines: [{ articleId: a.id, quantity: 1 }, { articleId: a.id, quantity: 2 }] },
      { ...base, lines: [{ articleId: a.id, quantity: 1, unitPrice: -4 }] },
      { ...base, movementDate: new Date(Date.now() + 86_400_000).toISOString(), lines: [{ articleId: a.id, quantity: 1 }] },
      { lines: [{ articleId: a.id, quantity: 1 }] },
    ];
    for (const body of cases) expect((await createEntry(gesmat, body)).status).toBe(400);
    expect(await fx.stock(a.id)).toBe(0);
  });

  it('refuse un article ou un fournisseur désactivé', async () => {
    const a = await fx.article(0);
    await request(app).patch(`/api/articles/${a.id}/status`).set(bearer(gesmat)).send({ status: 'INACTIF' });
    const res = await createEntry(gesmat, { supplierId: fx.supplier.id, lines: [{ articleId: a.id, quantity: 1 }] });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/désactivé/);
  });

  it('enregistre une date antérieure et numérote selon l’année du bon', async () => {
    const a = await fx.article(0);
    const res = await createEntry(gesmat, { supplierId: fx.supplier.id, movementDate: '2025-12-30T10:00:00Z', lines: [{ articleId: a.id, quantity: 4 }] });
    expect(res.status).toBe(201);
    expect(res.body.data.number).toMatch(/^BE-BE-2025-/);
  });

  it('génère le bon PDF', async () => {
    const a = await fx.article(0);
    const m = (await createEntry(gesmat, { supplierId: fx.supplier.id, lines: [{ articleId: a.id, quantity: 2, unitPrice: 3 }] })).body.data;
    const res = await request(app).get(`/api/entries/${m.id}/pdf`).set(bearer(admin)).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect((res.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    expect((res.body as Buffer).length).toBeGreaterThan(1500);
  });
});

describe('Pièces justificatives', () => {
  it('accepte un PDF réel, le rattache au bon et le restitue', async () => {
    const up = await request(app).post('/api/attachments').set(bearer(gesmat)).attach('file', PDF_BYTES, { filename: 'facture.pdf', contentType: 'application/pdf' });
    expect(up.status).toBe(201);
    const a = await fx.article(0);
    const m = (await createEntry(gesmat, { supplierId: fx.supplier.id, attachmentIds: [up.body.data.id], lines: [{ articleId: a.id, quantity: 1 }] })).body.data;
    expect(m.attachments).toHaveLength(1);
    const dl = await request(app).get(`/api/attachments/${up.body.data.id}`).set(bearer(admin));
    expect(dl.status).toBe(200);
    expect(dl.headers['content-type']).toBe('application/pdf');
    // Une pièce ne peut pas être rattachée à un second bon
    const again = await createEntry(gesmat, { supplierId: fx.supplier.id, attachmentIds: [up.body.data.id], lines: [{ articleId: a.id, quantity: 1 }] });
    expect(again.status).toBe(400);
  });

  it("refuse une pièce d'un autre budget, ou non rattachée et déposée par un autre", async () => {
    const up = await request(app).post('/api/attachments').set(bearer(gesmat)).attach('file', PDF_BYTES, { filename: 'f.pdf', contentType: 'application/pdf' });
    // Pas encore rattachée : seul le déposant la lit
    expect((await request(app).get(`/api/attachments/${up.body.data.id}`).set(bearer(admin))).status).toBe(404);
    expect((await request(app).get(`/api/attachments/${up.body.data.id}`).set(bearer(gesmat))).status).toBe(200);
    const a = await fx.article(0);
    const m = (await createEntry(gesmat, { supplierId: fx.supplier.id, attachmentIds: [up.body.data.id], lines: [{ articleId: a.id, quantity: 1 }] })).body.data;
    // Consultant limité à l'autre budget : la pièce lui est invisible
    const other = await createTestUser('ADMIN');
    await prisma.user.update({ where: { id: other.id }, data: { accessInvestment: m.budget !== 'INVESTISSEMENT', accessOperating: m.budget !== 'EXPLOITATION' } });
    const { token } = await loginAs(app, other.email);
    expect((await request(app).get(`/api/attachments/${up.body.data.id}`).set(bearer(token))).status).toBe(404);
  });

  it('refuse un fichier déguisé (extension .pdf mais contenu exécutable)', async () => {
    const fake = Buffer.from('MZ\x90\x00 programme exécutable');
    const res = await request(app).post('/api/attachments').set(bearer(gesmat)).attach('file', fake, { filename: 'facture.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/Format non autorisé/);
  });

  it("refuse le téléversement à l'Administrateur", async () => {
    const res = await request(app).post('/api/attachments').set(bearer(admin)).attach('file', PDF_BYTES, 'f.pdf');
    expect(res.status).toBe(403);
  });
});

describe('Annulation', () => {
  it('exige un motif, restitue le stock, est tracée et ne se fait qu’une fois', async () => {
    const a = await fx.article(2);
    const m = (await createEntry(gesmat, { supplierId: fx.supplier.id, lines: [{ articleId: a.id, quantity: 8 }] })).body.data;
    expect(await fx.stock(a.id)).toBe(10);
    expect((await request(app).post(`/api/entries/${m.id}/cancel`).set(bearer(gesmat)).send({ reason: 'court' })).status).toBe(400);

    const res = await request(app).post(`/api/entries/${m.id}/cancel`).set(bearer(gesmat)).send({ reason: 'Erreur de saisie de la quantité' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'ANNULE', cancelReason: 'Erreur de saisie de la quantité' });
    expect(await fx.stock(a.id)).toBe(2);
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { movementRef: m.number, action: 'ANNULATION' } });
    expect(audit).toMatchObject({ quantityBefore: 10, quantityAfter: 2 });

    expect((await request(app).post(`/api/entries/${m.id}/cancel`).set(bearer(gesmat)).send({ reason: 'Deuxième tentative' })).status).toBe(409);
  });

  it("refuse d'annuler une entrée dont la marchandise est déjà sortie", async () => {
    const a = await fx.article(0);
    const m = (await createEntry(gesmat, { supplierId: fx.supplier.id, lines: [{ articleId: a.id, quantity: 5 }] })).body.data;
    const exit = await request(app).post('/api/exits').set(bearer(gesmat)).send({
      beneficiaryId: fx.beneficiary.id, reason: 'Dotation', lines: [{ articleId: a.id, quantity: 4 }],
    });
    expect(exit.status).toBe(201);
    const res = await request(app).post(`/api/entries/${m.id}/cancel`).set(bearer(gesmat)).send({ reason: 'Tentative après consommation' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('ANNULATION_IMPOSSIBLE');
    expect(await fx.stock(a.id)).toBe(1);
  });
});

describe('Consultation', () => {
  it('filtre par fournisseur, recherche par numéro et période', async () => {
    const a = await fx.article(0);
    const m = (await createEntry(gesmat, { supplierId: fx.supplier.id, invoiceNumber: `INV-${fx.s}`, lines: [{ articleId: a.id, quantity: 1 }] })).body.data;
    const bySupplier = await request(app).get(`/api/entries?supplierId=${fx.supplier.id}`).set(bearer(admin));
    expect(bySupplier.body.data.every((x: { supplier: { id: string } }) => x.supplier.id === fx.supplier.id)).toBe(true);
    const byNumber = await request(app).get(`/api/entries?search=${m.number}`).set(bearer(admin));
    expect(byNumber.body.data.map((x: { id: string }) => x.id)).toEqual([m.id]);
    const byInvoice = await request(app).get(`/api/entries?search=INV-${fx.s}`).set(bearer(admin));
    expect(byInvoice.body.data).toHaveLength(1);
    const old = await request(app).get('/api/entries?from=2000-01-01&to=2000-12-31').set(bearer(admin));
    expect(old.body.data).toHaveLength(0);
    // Une sortie n'est pas accessible par la route des entrées
    const exitId = (await prisma.stockMovement.findFirstOrThrow({ where: { type: 'SORTIE' } })).id;
    expect((await request(app).get(`/api/entries/${exitId}`).set(bearer(admin))).status).toBe(404);
  });
});
