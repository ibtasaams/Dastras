/**
 * Phase 10.3: regression tests for the independent review's confirmed findings.
 */
import request from 'supertest';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { Express } from 'express';
import type { DB } from '../src/db/client';
import { describeDb, openTestDb, resetDb } from './helpers/db';
import { testApp } from './helpers/app';

vi.setConfig({ testTimeout: 240_000 });

describeDb('review fixes (Phase 10.3)', () => {
  let db: DB;
  let app: Express;
  let cats: Map<string, string>;
  const tok: Record<string, string> = {};
  const uid: Record<string, string> = {};
  const as = (k: string) => ({ Authorization: `Bearer ${tok[k]}` });

  async function login(k: string, phone: string) {
    await request(app).post('/api/v1/auth/otp/send').send({ phone });
    const r = await request(app)
      .post('/api/v1/auth/otp/verify')
      .send({ phone, code: '123456', acceptTerms: true });
    tok[k] = r.body.accessToken;
    uid[k] = r.body.user.id;
  }

  beforeAll(async () => {
    db = openTestDb();
    cats = (await resetDb(db)).categories;
    app = testApp({ db }).app;
    await login('admin', '+923001110000');
    await login('cust', '03215557001');
    await login('other', '03215557002');
    await login('tasker', '03215557003');
    await request(app)
      .post('/api/v1/me/tasker-setup')
      .set(as('tasker'))
      .send({ avatarUrl: 'http://localhost:4000/uploads/x.webp', skills: ['plumbing'] })
      .expect(200);
  });
  afterAll(() => db.destroy());

  it('#3 admin credit needs an Idempotency-Key and a replay issues one credit', async () => {
    await request(app)
      .post('/api/v1/admin/credits')
      .set(as('admin'))
      .send({ userId: uid.cust, amount: 1500, reason: 'Late Tasker goodwill' })
      .expect(400);
    const key = `credit-${Date.now()}`;
    const a = await request(app)
      .post('/api/v1/admin/credits')
      .set(as('admin'))
      .set('Idempotency-Key', key)
      .send({ userId: uid.cust, amount: 1500, reason: 'Late Tasker goodwill' })
      .expect(201);
    const b = await request(app)
      .post('/api/v1/admin/credits')
      .set(as('admin'))
      .set('Idempotency-Key', key)
      .send({ userId: uid.cust, amount: 1500, reason: 'Late Tasker goodwill' })
      .expect(201);
    expect(b.headers['idempotent-replay']).toBe('true');
    expect(b.body.id).toBe(a.body.id);
    const rows = await db
      .selectFrom('refunds')
      .select(['id', 'status'])
      .where('user_id', '=', uid.cust!)
      .execute();
    expect(rows).toEqual([{ id: a.body.id, status: 'PROCESSED' }]);
    // The status change went through the refund machine (event row written)
    const ev = await db
      .selectFrom('entity_events')
      .select(['event', 'to_status'])
      .where('entity_id', '=', a.body.id)
      .orderBy('at')
      .execute();
    expect(ev.map((e) => e.to_status)).toEqual(['PENDING', 'PROCESSED']);
  });

  it('#5 staff removing someone else’s question needs a reason and is audited', async () => {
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
    await request(app).post(`/api/v1/tasks/${d.body.id}/post`).set(as('cust')).expect(200);
    const q = await request(app)
      .post(`/api/v1/tasks/${d.body.id}/questions`)
      .set(as('tasker'))
      .send({ body: 'Is it a mixer tap or a single tap?' })
      .expect(201);
    const qid = q.body.questions?.[0]?.id ?? q.body.id;
    await request(app).delete(`/api/v1/questions/${qid}`).set(as('admin')).send({}).expect(422);
    await request(app)
      .delete(`/api/v1/questions/${qid}`)
      .set(as('admin'))
      .send({ reason: 'Spam link' })
      .expect(204);
    const audit = await db
      .selectFrom('audit_log')
      .select(['action', 'reason'])
      .where('target', '=', `task_question:${qid}`)
      .execute();
    expect(audit).toEqual([{ action: 'question.remove', reason: 'Spam link' }]);
  });

  it('rebooking: a request for one customer can’t be attached to another', async () => {
    await db
      .insertInto('contacts')
      .values([
        { customer_id: uid.cust!, tasker_id: uid.tasker!, completed_tasks: 1 },
        { customer_id: uid.other!, tasker_id: uid.tasker!, completed_tasks: 1 },
      ])
      .execute();
    const rb = await request(app)
      .post('/api/v1/rebookings')
      .set(as('cust'))
      .send({ taskerId: uid.tasker })
      .expect(201);
    const bad = await request(app).post('/api/v1/private-offers').set(as('tasker')).send({
      customerId: uid.other,
      title: 'Another tap job',
      details: 'Same kind of job as last time.',
      price: 1500,
      rebookingId: rb.body.id,
    });
    expect(bad.status).toBe(422);
    expect(bad.body.error.code).toBe('BAD_REBOOKING');
    const contacts = await request(app).get('/api/v1/me/contacts').set(as('tasker')).expect(200);
    expect(contacts.body.repeatRateBps).toBe(300);
  });
});
