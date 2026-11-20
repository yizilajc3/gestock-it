import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { resolvePeriod } from '../src/modules/analytics/period';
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

const TZ = 'Africa/Kinshasa'; // UTC+1

describe('Périodes', () => {
  const now = new Date('2026-11-19T23:30:00Z'); // jeudi 20/11 00:30 à Kinshasa

  it('calcule les bornes dans le fuseau de l’organisation', () => {
    const today = resolvePeriod({ period: 'today' }, TZ, now);
    expect(today.fromDate).toBe('2026-11-20');
    expect(today.from.toISOString()).toBe('2026-11-19T23:00:00.000Z');
    expect(today.to.toISOString()).toBe('2026-11-20T22:59:59.999Z');
    expect(today.days).toBe(1);
  });

  it('commence la semaine le lundi, le mois le 1er', () => {
    expect(resolvePeriod({ period: 'week' }, TZ, now).fromDate).toBe('2026-11-16');
    expect(resolvePeriod({ period: 'month' }, TZ, now).fromDate).toBe('2026-11-01');
  });

  it('couvre 15 et 30 jours en incluant aujourd’hui', () => {
    expect(resolvePeriod({ period: '15d' }, TZ, now)).toMatchObject({ fromDate: '2026-11-06', toDate: '2026-11-20', days: 15 });
    expect(resolvePeriod({ period: '30d' }, TZ, now)).toMatchObject({ fromDate: '2026-10-22', days: 30 });
  });

  it('valide la période personnalisée', () => {
    expect(resolvePeriod({ period: 'custom', from: '2026-01-01', to: '2026-01-31' }, TZ, now).days).toBe(31);
    expect(() => resolvePeriod({ period: 'custom', from: '2026-02-01' }, TZ, now)).toThrow(/dates/);
    expect(() => resolvePeriod({ period: 'custom', from: '2026-03-01', to: '2026-02-01' }, TZ, now)).toThrow(/précéder/);
  });
});

describe('Tableau de bord', () => {
  it('compte entrées et sorties de la période et distingue quantité et nombre de bons', async () => {
    const a = await fx.article(0, `Dash A ${fx.s}`);
    const b = await fx.article(0, `Dash B ${fx.s}`);
    // Jour unique par exécution : la base de test est conservée entre deux lancements
    const day = `${2001 + Math.floor(Math.random() * 20)}-${String(1 + Math.floor(Math.random() * 12)).padStart(2, '0')}-${String(1 + Math.floor(Math.random() * 28)).padStart(2, '0')}`;
    const post = (path: string, body: object) => request(app).post(`/api/${path}`).set(bearer(gesmat)).send({ movementDate: `${day}T10:00:00Z`, ...body });
    await post('entries', { supplierId: fx.supplier.id, lines: [{ articleId: a.id, quantity: 100 }, { articleId: b.id, quantity: 10 }] });
    // A : 1 bon de 50 unités ; B : 5 bons d'une unité
    await post('exits', { beneficiaryId: fx.beneficiary.id, reason: 'Gros besoin', lines: [{ articleId: a.id, quantity: 50 }] });
    for (let i = 0; i < 5; i++) await post('exits', { beneficiaryId: fx.beneficiary.id, reason: 'Petit besoin', lines: [{ articleId: b.id, quantity: 1 }] });
    // Sortie annulée : ignorée
    const cancelled = (await post('exits', { beneficiaryId: fx.beneficiary.id, reason: 'Erreur', lines: [{ articleId: a.id, quantity: 7 }] })).body.data;
    await request(app).post(`/api/exits/${cancelled.id}/cancel`).set(bearer(gesmat)).send({ reason: 'Sortie saisie par erreur' });

    const res = await request(app).get(`/api/analytics/dashboard?period=custom&from=${day}&to=${day}`).set(bearer(admin));
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d.kpis.entries).toEqual({ vouchers: 1, quantity: 110 });
    expect(d.kpis.exits).toEqual({ vouchers: 6, quantity: 55 });
    expect(d.series.points).toEqual([{ date: day, entries: 110, exits: 55, entryVouchers: 1, exitVouchers: 6 }]);
    const top = d.topArticles.filter((t: { articleId: string }) => [a.id, b.id].includes(t.articleId));
    expect(top[0]).toMatchObject({ articleId: a.id, quantity: 50, movements: 1 });
    expect(top[1]).toMatchObject({ articleId: b.id, quantity: 5, movements: 5 });
    expect(d.consumption.service.find((s: { id: string }) => s.id === fx.service.id)).toMatchObject({ quantity: 55, movements: 6, beneficiaries: 1 });
  });

  it('renvoie une série continue (jours sans mouvement à zéro)', async () => {
    const res = await request(app).get('/api/analytics/dashboard?period=custom&from=2025-06-08&to=2025-06-12').set(bearer(admin));
    expect(res.body.data.series.points.map((p: { date: string }) => p.date)).toEqual(['2025-06-08', '2025-06-09', '2025-06-10', '2025-06-11', '2025-06-12']);
  });

  it('regroupe par semaine au-delà de deux mois', async () => {
    const res = await request(app).get('/api/analytics/dashboard?period=custom&from=2025-01-01&to=2025-12-31').set(bearer(admin));
    expect(res.body.data.series.bucket).toBe('week');
  });

  it('refuse une période invalide', async () => {
    expect((await request(app).get('/api/analytics/dashboard?period=custom&from=2025-01-01').set(bearer(admin))).status).toBe(400);
    expect((await request(app).get('/api/analytics/dashboard?period=annee').set(bearer(admin))).status).toBe(400);
  });
});
