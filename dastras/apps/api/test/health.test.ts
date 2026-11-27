import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { MemoryKV } from '../src/lib/kv';
import { testApp } from './helpers/app';

class DeadKV extends MemoryKV {
  override async ping(): Promise<string> {
    throw new Error('down');
  }
}

describe('GET /api/v1/health', () => {
  it('reports db and redis ok', async () => {
    const { app } = testApp();
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', db: 'ok', redis: 'ok' });
    expect(res.headers['x-request-id']).toBeTruthy();
  });

  it('reports degraded when redis is down', async () => {
    const { app } = testApp({ kv: new DeadKV() });
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ status: 'degraded', db: 'ok', redis: 'error' });
  });

  it('returns the standard error shape for unknown routes', async () => {
    const { app } = testApp();
    const res = await request(app).get('/api/v1/nope');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: { code: 'NOT_FOUND', message: 'No route for GET /api/v1/nope' },
    });
  });

  it('protected routes need a token', async () => {
    const { app } = testApp();
    const res = await request(app).get('/api/v1/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });
});
