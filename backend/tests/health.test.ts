import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';

const app = createApp();

describe('API - socle', () => {
  it('GET /api/health répond avec le statut API et base de données', async () => {
    const res = await request(app).get('/api/health');
    expect([200, 503]).toContain(res.status);
    expect(res.body.application).toBe('GESTOCK IT');
    expect(res.body.api).toBe('ok');
  });

  it('renvoie une 404 en français pour une route inconnue hors API', async () => {
    const res = await request(app).get('/inexistant');
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toMatch(/Route introuvable/);
  });

  it("n'expose pas l'en-tête X-Powered-By", async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});
