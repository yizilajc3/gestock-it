import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { mkdir, rm, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { BACKUP_ROOT, lastScheduledInstant, runScheduledBackupIfDue } from '../src/modules/backups/backups.service';
import { bearer, createTestUser, loginAs } from './helpers/auth';

const app = createApp();

/** Empreinte et recherche de motifs en flux (l'export de la base de test peut peser plusieurs centaines de Mo). */
function scan(file: string, patterns: string[]) {
  return new Promise<{ sha: string; found: Record<string, boolean> }>((resolve, reject) => {
    const h = createHash('sha256');
    const found = Object.fromEntries(patterns.map((p) => [p, false]));
    let tail = '';
    createReadStream(file).on('data', (d) => {
      const buf = d as Buffer;
      h.update(buf);
      const text = tail + buf.toString('latin1');
      for (const p of patterns) if (!found[p] && text.includes(p)) found[p] = true;
      tail = text.slice(-200);
    }).on('end', () => resolve({ sha: h.digest('hex'), found })).on('error', reject);
  });
}
let sa: string;
let gesmat: string;

beforeAll(async () => {
  sa = (await loginAs(app, (await createTestUser('SUPER_ADMIN')).email)).token;
  gesmat = (await loginAs(app, (await createTestUser('GESMAT')).email)).token;
});
afterAll(async () => {
  await request(app).put('/api/backups/settings').set(bearer(sa)).send({ enabled: true, time: '02:30', retentionDays: 30 });
  // Les exports de la base de test sont volumineux : rien n'est laissé sur le disque
  if (path.basename(BACKUP_ROOT) === 'backups-test') await rm(BACKUP_ROOT, { recursive: true, force: true });
  await prisma.$disconnect();
});

describe('Échéance des sauvegardes', () => {
  it("prend l'heure du jour si elle est passée, sinon celle de la veille (fuseau de l'application)", () => {
    const tz = 'Africa/Kinshasa'; // UTC+1
    expect(lastScheduledInstant('02:30', tz, new Date('2026-06-10T03:00:00Z')).toISOString()).toBe('2026-06-10T01:30:00.000Z');
    expect(lastScheduledInstant('02:30', tz, new Date('2026-06-10T01:00:00Z')).toISOString()).toBe('2026-06-09T01:30:00.000Z');
    expect(lastScheduledInstant('23:00', tz, new Date('2026-03-01T10:00:00Z')).toISOString()).toBe('2026-02-28T22:00:00.000Z');
  });
});

describe('Sauvegardes', () => {
  it('sauvegarde la base à la demande, avec empreinte vérifiable, et purge les anciens fichiers', { timeout: 180_000 }, async () => {
    await mkdir(BACKUP_ROOT, { recursive: true });
    const old = path.join(BACKUP_ROOT, 'gestock_20000101_000000.sql');
    const other = path.join(BACKUP_ROOT, 'a-garder.sql');
    await writeFile(old, '-- ancien');
    await writeFile(other, '-- autre fichier');
    const past = new Date('2000-01-01');
    await utimes(old, past, past);
    await utimes(other, past, past);

    expect((await request(app).post('/api/backups/run').set(bearer(gesmat))).status).toBe(403);
    const res = await request(app).post('/api/backups/run').set(bearer(sa));
    expect(res.status).toBe(201);
    const run = res.body.data;
    expect(run).toMatchObject({ status: 'REUSSIE', trigger: 'MANUELLE' });
    const file = path.join(BACKUP_ROOT, run.fileName);
    const { sha, found } = await scan(file, ['CREATE TABLE `backup_runs`', 'trg_movements_no_delete', 'Dump completed']);
    expect(found).toEqual({ 'CREATE TABLE `backup_runs`': true, trg_movements_no_delete: true, 'Dump completed': true });
    expect(sha).toBe(run.sha256);
    expect(readFileSync(path.join(BACKUP_ROOT, run.fileName.replace('.sql', '.sha256')), 'ascii')).toContain(`${run.sha256}  ${run.fileName}`);
    expect(existsSync(old)).toBe(false);
    expect(existsSync(other)).toBe(true);

    const status = await request(app).get('/api/backups').set(bearer(sa));
    expect(status.body.data).toMatchObject({ stale: false, running: false });
    expect(status.body.data.runs[0]).toMatchObject({ id: run.id, triggeredBy: expect.any(String) });
  });

  it('valide et trace la configuration', async () => {
    expect((await request(app).put('/api/backups/settings').set(bearer(sa)).send({ enabled: true, time: '25:00', retentionDays: 30 })).status).toBe(400);
    expect((await request(app).put('/api/backups/settings').set(bearer(sa)).send({ enabled: true, time: '01:00', retentionDays: 3 })).status).toBe(400);
    const ok = await request(app).put('/api/backups/settings').set(bearer(sa)).send({ enabled: true, time: '00:00', retentionDays: 60 });
    expect(ok.status).toBe(200);
    expect(ok.body.data.config).toEqual({ enabled: true, time: '00:00', retentionDays: 60 });
    // Les paramètres de sauvegarde ne passent pas par le formulaire général
    expect(Object.keys((await request(app).get('/api/settings/general').set(bearer(sa))).body.data).some((k) => k.startsWith('backup.'))).toBe(false);
  });

  it("lance la sauvegarde automatique une seule fois par échéance, et pas si elle est désactivée", { timeout: 180_000 }, async () => {
    await prisma.backupRun.deleteMany({ where: { trigger: 'AUTOMATIQUE' } });
    await request(app).put('/api/backups/settings').set(bearer(sa)).send({ enabled: false, time: '00:00', retentionDays: 30 });
    expect(await runScheduledBackupIfDue()).toEqual({ skipped: true });
    await request(app).put('/api/backups/settings').set(bearer(sa)).send({ enabled: true, time: '00:00', retentionDays: 30 });
    const first = await runScheduledBackupIfDue();
    expect(first.skipped).toBe(false);
    expect(first.run).toMatchObject({ status: 'REUSSIE', trigger: 'AUTOMATIQUE' });
    expect(await runScheduledBackupIfDue()).toEqual({ skipped: true });
  });
});
