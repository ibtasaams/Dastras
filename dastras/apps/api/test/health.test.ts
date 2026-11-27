import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { Kysely, DummyDriver, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler } from 'kysely';
import type { Database } from '../src/db/types';
import { createApp } from '../src/http/app';
import type { Redis } from '../src/lib/redis';

function fakeDb(): Kysely<Database> {
  return new Kysely<Database>({
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () => new DummyDriver(),
      createIntrospector: (db) => new PostgresIntrospector(db),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    },
  });
}

const okRedis = { ping: async () => 'PONG' } as unknown as Redis;
const deadRedis = {
  ping: async () => {
    throw new Error('down');
  },
} as unknown as Redis;

describe('GET /api/v1/health', () => {
  it('reports db and redis ok', async () => {
    const app = createApp({ db: fakeDb(), redis: okRedis, webOrigin: 'http://localhost:3000' });
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', db: 'ok', redis: 'ok' });
    expect(res.headers['x-request-id']).toBeTruthy();
  });

  it('reports degraded when redis is down', async () => {
    const app = createApp({ db: fakeDb(), redis: deadRedis, webOrigin: 'http://localhost:3000' });
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ status: 'degraded', db: 'ok', redis: 'error' });
  });

  it('returns the standard error shape for unknown routes', async () => {
    const app = createApp({ db: fakeDb(), redis: okRedis, webOrigin: 'http://localhost:3000' });
    const res = await request(app).get('/api/v1/nope');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: { code: 'NOT_FOUND', message: 'No route for GET /api/v1/nope' },
    });
  });
});
