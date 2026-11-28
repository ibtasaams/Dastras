/** Live job tracker, safety report and admin analytics. */
import request from 'supertest';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { Express } from 'express';
import type { DB } from '../src/db/client';
import { describeDb, openTestDb, resetDb } from './helpers/db';
import { testApp } from './helpers/app';

vi.setConfig({ testTimeout: 240_000 });

describeDb('job tracker, safety, analytics', () => {
  let db: DB;
  let app: Express;
  let cats: Map<string, string>;
  const tok: Record<string, string> = {};
  const as = (k: string) => ({ Authorization: `Bearer ${tok[k]}` });
  let taskId = '';

  async function login(k: string, phone: string) {
    await request(app).post('/api/v1/auth/otp/send').send({ phone });
    const r = await request(app)
      .post('/api/v1/auth/otp/verify')
      .send({ phone, code: '123456', acceptTerms: true });
    tok[k] = r.body.accessToken;
  }

  beforeAll(async () => {
    db = openTestDb();
    cats = (await resetDb(db)).categories;
    app = testApp({ db }).app;
    await login('admin', '+923001110000');
    await login('cust', '03215556001');
    await login('tasker', '03215556002');
    await login('stranger', '03215556003');
    await request(app)
      .post('/api/v1/me/tasker-setup')
      .set(as('tasker'))
      .send({ avatarUrl: 'http://localhost:4000/uploads/x.webp', skills: ['plumbing'] })
      .expect(200);
    const d = await request(app)
      .post('/api/v1/tasks')
      .set(as('cust'))
      .send({
        title: 'Fix kitchen tap drip',
        details: 'Kitchen tap drips all day and needs a new washer.',
        categoryId: cats.get('tap-leak-repair'),
        dateType: 'flexible',
        isOnline: true,
        budget: 2000,
      })
      .expect(201);
    taskId = d.body.id;
    await request(app).post(`/api/v1/tasks/${taskId}/post`).set(as('cust')).expect(200);
    const o = await request(app)
      .post(`/api/v1/tasks/${taskId}/offers`)
      .set(as('tasker'))
      .send({ amount: 2000, message: 'Can do.' })
      .expect(201);
    await request(app)
      .post(`/api/v1/tasks/${taskId}/accept`)
      .set(as('cust'))
      .set('Idempotency-Key', `inno-accept-${Date.now()}`)
      .send({ offerId: o.body.mine.id })
      .expect(200);
  });
  afterAll(() => db.destroy());

  it('only the assigned Tasker moves the job forward, in order', async () => {
    const step = (who: string, stage: string, etaMinutes?: number) =>
      request(app)
        .post(`/api/v1/tasks/${taskId}/progress`)
        .set(as(who))
        .send({ stage, etaMinutes });
    await step('cust', 'on_the_way').expect(403);
    await step('stranger', 'on_the_way').expect(404);
    await step('tasker', 'arrived').expect(201); // skipping ahead is allowed
    await step('tasker', 'on_the_way', 20).expect(409); // going back is not
    await step('tasker', 'started').expect(201);
    await step('tasker', 'started').expect(409);
    const p = await request(app)
      .get(`/api/v1/tasks/${taskId}/progress`)
      .set(as('cust'))
      .expect(200);
    expect(p.body.updates.map((u: { stage: string }) => u.stage)).toEqual(['arrived', 'started']);
    const status = await db
      .selectFrom('tasks')
      .select('status')
      .where('id', '=', taskId)
      .executeTakeFirstOrThrow();
    expect(status.status).toBe('ASSIGNED'); // progress never touches the status
  });

  it('a safety report becomes an urgent support ticket', async () => {
    await request(app)
      .post(`/api/v1/tasks/${taskId}/safety`)
      .set(as('cust'))
      .send({ note: 'Tasker asked me to pay cash outside the app' })
      .expect(201);
    const t = await db
      .selectFrom('support_tickets')
      .select(['source', 'subject'])
      .where('task_id', '=', taskId)
      .executeTakeFirstOrThrow();
    expect(t.source).toBe('safety');
    expect(t.subject).toMatch(/^URGENT/);
  });

  it('admin analytics: 30 days, payments and revenue add up', async () => {
    await request(app).get('/api/v1/admin/analytics').set(as('cust')).expect(403);
    const a = await request(app).get('/api/v1/admin/analytics').set(as('admin')).expect(200);
    expect(a.body.days).toHaveLength(30);
    expect(a.body.totals.gmv).toBeGreaterThanOrEqual(200_000);
    expect(a.body.totals.posted).toBeGreaterThanOrEqual(1);
    expect(a.body.totals.assigned).toBeGreaterThanOrEqual(1);
  });
});
