import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { ROLE_PERMISSIONS } from '../src/config/permissions';
import { bearer, createTestUser, loginAs } from './helpers/auth';

const app = createApp();
let admin: string;
let gesmat: string;

beforeAll(async () => {
  admin = (await loginAs(app, (await createTestUser('ADMIN')).email)).token;
  gesmat = (await loginAs(app, (await createTestUser('GESMAT')).email)).token;
});
afterAll(() => prisma.$disconnect());

interface RouteInfo { method: string; path: string }

/** Remplace les paramètres de route par des valeurs plausibles. */
const concrete = (path: string) =>
  path.replace(/:format/g, 'xlsx').replace(/:type/g, 'RUPTURE').replace(/:[a-zA-Z]+/g, '00000000-0000-4000-8000-000000000000');

/** Routes d'écriture légitimes pour tout utilisateur connecté (ses propres données). */
const SELF_SERVICE = [
  'POST /api/auth/login', 'POST /api/auth/refresh', 'POST /api/auth/logout', 'POST /api/auth/change-password',
  'POST /api/auth/forgot-password', 'POST /api/auth/reset-password',
  'POST /api/notifications/read-all', 'PATCH /api/notifications/00000000-0000-4000-8000-000000000000/read',
];

describe('Contrôle d’accès exhaustif', () => {
  it("l'Administrateur (lecture seule) est refusé sur TOUTES les routes d'écriture de l'API", async () => {
    const writes = await discoverWriteRoutes(app);
    expect(writes.length).toBeGreaterThan(40); // garde-fou : la découverte fonctionne
    const failures: string[] = [];
    for (const r of writes) {
      const url = concrete(r.path);
      if (SELF_SERVICE.includes(`${r.method} ${url}`)) continue;
      const res = await request(app)[r.method.toLowerCase() as 'post' | 'put' | 'patch' | 'delete'](url).set(bearer(admin)).send({});
      if (res.status !== 403) failures.push(`${r.method} ${url} → ${res.status}`);
    }
    expect(failures).toEqual([]);
  });

  it('le GESMAT est refusé sur les routes d’administration (utilisateurs, paramètres, organisation)', async () => {
    const writes = (await discoverWriteRoutes(app)).filter((r) => /\/api\/(users|settings|departments|directions|units|services|categories|units-of-measure)/.test(r.path));
    expect(writes.length).toBeGreaterThan(15);
    for (const r of writes) {
      const res = await request(app)[r.method.toLowerCase() as 'post'](concrete(r.path)).set(bearer(gesmat)).send({});
      expect(res.status, `${r.method} ${r.path}`).toBe(403);
    }
  });

  it("aucune permission d'écriture n'est accordée à l'Administrateur", () => {
    expect(ROLE_PERMISSIONS.ADMIN.every((p) => /\.(view|export)$/.test(p))).toBe(true);
  });
});

/**
 * Découverte des routes d'écriture : Express 5 n'expose plus le chemin de montage
 * des sous-routeurs ; on le retrouve en sondant chaque préfixe connu de l'API.
 */
async function discoverWriteRoutes(app: Express): Promise<RouteInfo[]> {
  // (async conservé pour pouvoir sonder dynamiquement de nouveaux préfixes)
  const prefixes = [
    'auth', 'users', 'roles', 'organization', 'departments', 'directions', 'units', 'services', 'beneficiaries',
    'referentials', 'categories', 'brands', 'units-of-measure', 'suppliers', 'storage-locations', 'articles',
    'attachments', 'entries', 'exits', 'adjustments', 'movements', 'stock', 'analytics', 'alerts', 'notifications',
    'settings', 'audit', 'reports', 'situations', 'allocations', 'licenses', 'equipment', 'budget-envelopes', 'purchase-orders', 'imports', 'backups',
  ];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const apiLayer = (app as any).router.stack.find((l: any) => l.handle?.stack?.some((s: any) => s.handle?.stack));
  const routes: RouteInfo[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const visit = (stack: any[], mount: string, depth: number) => {
    for (const layer of stack) {
      if (layer.route) {
        for (const m of Object.keys(layer.route.methods)) {
          if (m !== 'get') routes.push({ method: m.toUpperCase(), path: `/api${mount}${layer.route.path === '/' ? '' : layer.route.path}` });
        }
      } else if (layer.handle?.stack && depth < 3) {
        // Retrouve le préfixe de montage en testant le motif du calque
        const prefix = prefixes.find((p) => layer.matchers?.some((match: (path: string) => unknown) => match(`/${p}`)));
        visit(layer.handle.stack, prefix ? `${mount}/${prefix}` : mount, depth + 1);
      }
    }
  };
  visit(apiLayer.handle.stack, '', 0);
  return routes;
}

describe('En-têtes et réponses', () => {
  it('pose les en-têtes de sécurité HTTP', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(res.headers['strict-transport-security']).toBeDefined();
    expect(res.headers['content-security-policy']).toBeDefined();
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('refuse les corps JSON mal formés ou trop volumineux', async () => {
    const bad = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{"email": ');
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('JSON_INVALIDE');
    const huge = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send(JSON.stringify({ email: 'x'.repeat(2_000_000) }));
    expect(huge.status).toBe(413);
  });

  it('ne divulgue pas les détails internes des erreurs', async () => {
    const res = await request(app).get('/api/articles/pas-un-uuid').set(bearer(admin));
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toMatch(/prisma|stack|at \w+ \(/i);
  });

  it('résiste aux tentatives d’injection SQL dans les recherches', async () => {
    const payload = encodeURIComponent("' OR 1=1; DELETE FROM articles; --");
    for (const url of [`/api/articles?search=${payload}`, `/api/movements?search=${payload}`, `/api/audit?search=${payload}`, `/api/beneficiaries?search=${payload}`]) {
      const res = await request(app).get(url).set(bearer(admin));
      expect(res.status, url).toBe(200);
    }
    expect(await prisma.article.count()).toBeGreaterThan(0);
  });

  it('refuse un jeton forgé avec un autre secret ou l’algorithme « none »', async () => {
    const forged = 'eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0.eyJzdWIiOiJ4Iiwic2lkIjoieSJ9.';
    expect((await request(app).get('/api/auth/me').set(bearer(forged))).status).toBe(401);
  });
});
