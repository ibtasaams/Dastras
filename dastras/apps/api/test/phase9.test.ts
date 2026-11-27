/**
 * Phase 9: task alerts (§19.6), invites (S12) and rebooking (§4.1 repeat fee, S27).
 */
import request from 'supertest';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Express } from 'express';
import { alertWords, stem } from '@dastras/shared';
import type { DB } from '../src/db/client';
import { matchAlerts } from '../src/modules/alerts';
import { Accounts, owed, trialBalance } from '../src/modules/payments/ledger';
import { runJob } from '../src/modules/jobs';
import { describeDb, openTestDb, resetDb } from './helpers/db';
import { testApp } from './helpers/app';

vi.setConfig({ testTimeout: 240_000 });

describe('alert words (pure)', () => {
  it('lowercases, drops stop-words and stems both sides the same way', () => {
    expect(alertWords('Fix my leaking Taps in the kitchen')).toEqual([
      'fix',
      'leak',
      'tap',
      'kitchen',
    ]);
    expect(stem('switches')).toBe('switch');
    expect(stem('batteries')).toBe('battery');
    expect(alertWords('nalka theek karna hai')).toEqual(['nalka', 'theek']);
    expect(alertWords('نلکا ٹھیک')).toEqual(['نلکا', 'ٹھیک']);
  });
});

describeDb('Phase 9: alerts, invites, rebooking', () => {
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
  async function postTask(
    owner: string,
    p: { title: string; online?: boolean; lat?: number; lng?: number; budget?: number },
  ) {
    const d = await request(app)
      .post('/api/v1/tasks')
      .set(as(owner))
      .send({
        title: p.title,
        details: 'Details long enough to pass validation for this task.',
        categoryId: cats.get('tap-leak-repair'),
        dateType: 'flexible',
        isOnline: p.online ?? false,
        ...(p.online
          ? {}
          : {
              lat: p.lat ?? 33.6686,
              lng: p.lng ?? 72.995,
              areaText: 'G-11',
              city: 'Islamabad',
              addressText: 'House 1',
            }),
        budget: p.budget ?? 2500,
      })
      .expect(201);
    await request(app).post(`/api/v1/tasks/${d.body.id}/post`).set(as(owner)).expect(200);
    return d.body.id as string;
  }

  beforeAll(async () => {
    db = openTestDb();
    cats = (await resetDb(db)).categories;
    app = testApp({ db }).app;
    await login('owner', '03215559001');
    await login('tasker', '03215559002');
    await login('far', '03215559003');
    for (const k of ['tasker', 'far'])
      await request(app)
        .post('/api/v1/me/tasker-setup')
        .set(as(k))
        .send({ avatarUrl: 'http://localhost:4000/uploads/x.webp', skills: ['plumbing'] })
        .expect(200);
  });
  afterAll(() => db.destroy());

  it('§19.6 alerts: keyword, category, mode, radius, owner exclusion', async () => {
    // tasker: "tap" within 10 km of G-11 · far: keyword match but centred in Lahore (5 km)
    await request(app)
      .post('/api/v1/me/task-alerts')
      .set(as('tasker'))
      .send({ keywords: 'leaking taps', areaName: 'G-10', radiusKm: 10, mode: 'in_person' })
      .expect(201);
    await request(app)
      .post('/api/v1/me/task-alerts')
      .set(as('far'))
      .send({ keywords: 'tap', areaName: 'DHA Phase 2', radiusKm: 5, mode: 'both' })
      .expect(201);
    // the owner's own alert must never fire on their task
    await request(app)
      .post('/api/v1/me/task-alerts')
      .set(as('owner'))
      .send({ keywords: 'tap' })
      .expect(201);
    // an empty alert is refused
    await request(app)
      .post('/api/v1/me/task-alerts')
      .set(as('owner'))
      .send({ keywords: 'the' })
      .expect(422);

    const inPerson = await postTask('owner', { title: 'Fix a leaking tap in kitchen' });
    expect(await matchAlerts(db, inPerson)).toEqual([uid.tasker]);

    // online task: the in_person alert is skipped; "far" (mode both, no distance for online) matches
    const online = await postTask('owner', { title: 'Advice on a tap brand', online: true });
    expect((await matchAlerts(db, online)).sort()).toEqual([uid.far].sort());

    // unrelated words, but a category alert matches by category
    await request(app)
      .post('/api/v1/me/task-alerts')
      .set(as('far'))
      .send({ keywords: '', categoryId: cats.get('tap-leak-repair'), mode: 'online' })
      .expect(201);
    const cat = await postTask('owner', { title: 'Washer replacement please', online: true });
    expect(await matchAlerts(db, cat)).toEqual([uid.far]);

    const list = await request(app).get('/api/v1/me/task-alerts').set(as('far')).expect(200);
    expect(list.body).toHaveLength(2);
    await request(app)
      .patch(`/api/v1/me/task-alerts/${list.body[0].id}`)
      .set(as('far'))
      .send({ active: false })
      .expect(204);
    await request(app)
      .delete(`/api/v1/me/task-alerts/${list.body[1].id}`)
      .set(as('owner'))
      .expect(404);
  });

  it('S12 invite Taskers: recommendations exclude the owner; invite notifies once', async () => {
    const taskId = await postTask('owner', { title: 'Replace kitchen tap cartridge' });
    const rec = await request(app)
      .get(`/api/v1/tasks/${taskId}/recommended-taskers`)
      .set(as('owner'))
      .expect(200);
    const ids = rec.body.map((r: { id: string }) => r.id);
    expect(ids).toContain(uid.tasker);
    expect(ids).not.toContain(uid.owner);
    await request(app)
      .get(`/api/v1/tasks/${taskId}/recommended-taskers`)
      .set(as('tasker'))
      .expect(404);
    await request(app)
      .post(`/api/v1/tasks/${taskId}/invites`)
      .set(as('owner'))
      .send({ taskerId: uid.tasker })
      .expect(204);
    await request(app)
      .post(`/api/v1/tasks/${taskId}/invites`)
      .set(as('owner'))
      .send({ taskerId: uid.tasker })
      .expect(204);
    const rows = await db
      .selectFrom('task_invites')
      .select('tasker_id')
      .where('task_id', '=', taskId)
      .execute();
    expect(rows).toEqual([{ tasker_id: uid.tasker }]);
    const out = await db
      .selectFrom('outbox')
      .select('id')
      .where('event', '=', 'task.invited')
      .where(sql<boolean>`payload->>'taskId' = ${taskId}`)
      .execute();
    expect(out).toHaveLength(1);
  });

  it('rebooking: only past contacts; private offer → accept at Rs 49 + 3%; ledger sums to zero', async () => {
    // Not a contact yet
    await request(app)
      .post('/api/v1/rebookings')
      .set(as('owner'))
      .send({ taskerId: uid.tasker })
      .expect(403);
    await db
      .insertInto('contacts')
      .values({ customer_id: uid.owner!, tasker_id: uid.tasker!, completed_tasks: 1 })
      .execute();

    const rb = await request(app)
      .post('/api/v1/rebookings')
      .set(as('owner'))
      .send({ taskerId: uid.tasker, note: 'Same again next week?' })
      .expect(201);
    await request(app)
      .post('/api/v1/rebookings')
      .set(as('owner'))
      .send({ taskerId: uid.tasker })
      .expect(409);
    const contacts = await request(app).get('/api/v1/me/contacts').set(as('tasker')).expect(200);
    expect(contacts.body.pastCustomers[0]).toMatchObject({
      id: uid.owner,
      pendingRebookId: rb.body.id,
    });

    const po = await request(app)
      .post('/api/v1/private-offers')
      .set(as('tasker'))
      .send({
        customerId: uid.owner,
        title: 'Service the kitchen tap again',
        details: 'Same tap as last time, new washer and cartridge.',
        price: 2000,
        rebookingId: rb.body.id,
      })
      .expect(201);
    const reb = await db
      .selectFrom('rebooking_requests')
      .select(['status', 'task_id'])
      .where('id', '=', rb.body.id)
      .executeTakeFirstOrThrow();
    expect(reb).toEqual({ status: 'OFFERED', task_id: po.body.taskId });
    const task = await db
      .selectFrom('tasks')
      .select(['status', 'is_private', 'is_rebooking', 'owner_id'])
      .where('id', '=', po.body.taskId)
      .executeTakeFirstOrThrow();
    expect(task).toEqual({
      status: 'OPEN',
      is_private: true,
      is_rebooking: true,
      owner_id: uid.owner,
    });

    const quote = await request(app)
      .get(`/api/v1/tasks/${po.body.taskId}/accept-quote`)
      .query({ offerId: po.body.offerId })
      .set(as('owner'))
      .expect(200);
    expect(quote.body).toMatchObject({ price: 200_000, connectionFee: 4_900, total: 204_900 });
    await request(app)
      .post(`/api/v1/tasks/${po.body.taskId}/accept`)
      .set(as('owner'))
      .set('Idempotency-Key', `rebook-accept-${Date.now()}`)
      .send({ offerId: po.body.offerId })
      .expect(200);
    const locked = await db
      .selectFrom('tasks')
      .select(['tasker_fee_rate', 'connection_fee'])
      .where('id', '=', po.body.taskId)
      .executeTakeFirstOrThrow();
    expect(locked).toEqual({ tasker_fee_rate: 300, connection_fee: 4_900 });

    await request(app)
      .post(`/api/v1/tasks/${po.body.taskId}/request-payment`)
      .set(as('tasker'))
      .send({})
      .expect(204);
    const rel = await request(app)
      .post(`/api/v1/tasks/${po.body.taskId}/release`)
      .set(as('owner'))
      .set('Idempotency-Key', `rebook-release-${Date.now()}`)
      .send({})
      .expect(200);
    expect(rel.body).toMatchObject({
      released: 200_000,
      serviceFee: 6_000,
      taskerReceives: 194_000,
    });
    expect(await owed(db, Accounts.held(po.body.taskId))).toBe(0);
    expect(await trialBalance(db)).toBe(0);
  });

  it('§20 rebook.auto_decline: unanswered after 24 h, no-op once answered', async () => {
    await db
      .insertInto('contacts')
      .values({ customer_id: uid.far!, tasker_id: uid.tasker!, completed_tasks: 2 })
      .execute();
    const rb = await request(app)
      .post('/api/v1/rebookings')
      .set(as('far'))
      .send({ taskerId: uid.tasker })
      .expect(201);
    expect(await runJob(db, 'rebook.auto_decline', rb.body.id)).toEqual({ changed: true });
    expect(await runJob(db, 'rebook.auto_decline', rb.body.id)).toEqual({ changed: false });
    const r = await db
      .selectFrom('rebooking_requests')
      .select('status')
      .where('id', '=', rb.body.id)
      .executeTakeFirstOrThrow();
    expect(r.status).toBe('AUTO_DECLINED');
  });
});
