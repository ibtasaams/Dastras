import request from 'supertest';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Express } from 'express';
import type { DB } from '../src/db/client';
import { MemoryKV } from '../src/lib/kv';
import { ConsoleSms } from '../src/adapters/sms';
import { enqueue } from '../src/core/outbox';
import { OutboxDispatcher } from '../src/modules/notifications/dispatcher';
import { canJoin } from '../src/realtime/socket';
import { describeDb, openTestDb, resetDb } from './helpers/db';
import { testApp } from './helpers/app';
import { makeTask } from './helpers/fixtures';

describeDb('Phase 6: outbox dispatcher, messaging, notifications', () => {
  let db: DB;
  let app: Express;
  const emitted: { room: string; event: string; data: unknown }[] = [];
  const tok: Record<string, string> = {};
  const uid: Record<string, string> = {};
  const as = (k: string) => ({ Authorization: `Bearer ${tok[k]}` });

  async function login(key: string, phone: string) {
    await request(app).post('/api/v1/auth/otp/send').send({ phone });
    const r = await request(app)
      .post('/api/v1/auth/otp/verify')
      .send({ phone, code: '123456', acceptTerms: true });
    tok[key] = r.body.accessToken;
    uid[key] = r.body.user.id;
  }

  beforeAll(async () => {
    db = openTestDb();
    await resetDb(db);
    const t = testApp({ db });
    app = t.app;
    await login('customer', '03215554001');
    await login('tasker', '03215554002');
    await login('stranger', '03215554003');
  });
  afterAll(() => db.destroy());

  const dispatcher = () =>
    new OutboxDispatcher(db, new MemoryKV(), new ConsoleSms(), (room, event, data) =>
      emitted.push({ room, event, data }),
    );

  it('turns an outbox row into a notification + live events, exactly once', async () => {
    const taskId = await makeTask(db, { ownerId: uid.customer!, status: 'OPEN' });
    await sql`DELETE FROM outbox`.execute(db);
    await enqueue(db, 'offer.created', {
      taskId,
      offerId: crypto.randomUUID(),
      ownerId: uid.customer,
      taskerId: uid.tasker,
      amount: 250_000,
    });

    const d = dispatcher();
    expect(await d.drain()).toBe(1);
    const notes = await db
      .selectFrom('notifications')
      .selectAll()
      .where('user_id', '=', uid.customer!)
      .execute();
    expect(notes).toHaveLength(1);
    expect(notes[0]!.title).toMatch(/offered Rs 2,500/);
    expect(
      emitted.some((e) => e.room === `user:${uid.customer}` && e.event === 'notification:new'),
    ).toBe(true);
    expect(emitted.some((e) => e.room === `task:${taskId}` && e.event === 'offer:updated')).toBe(
      true,
    );

    // Processing the same row again (as if a retry raced) never creates a second notification.
    await sql`UPDATE outbox SET processed_at = NULL`.execute(db);
    await d.drain();
    const again = await db
      .selectFrom('notifications')
      .select('id')
      .where('user_id', '=', uid.customer!)
      .execute();
    expect(again).toHaveLength(1);
    const row = await db
      .selectFrom('outbox')
      .select(['processed_at', 'attempts'])
      .executeTakeFirstOrThrow();
    expect(row.processed_at).not.toBeNull();
  });

  it('respects notification prefs (in-app off → no row)', async () => {
    await db
      .insertInto('notification_prefs')
      .values({ user_id: uid.tasker!, type: 'payments', channel: 'in_app', enabled: false })
      .execute();
    const taskId = await makeTask(db, { ownerId: uid.customer!, status: 'OPEN' });
    await enqueue(db, 'payment.released', {
      taskId,
      ownerId: uid.customer,
      taskerId: uid.tasker,
      net: 225_000,
    });
    await dispatcher().drain();
    const notes = await db
      .selectFrom('notifications')
      .select('type')
      .where('user_id', '=', uid.tasker!)
      .execute();
    expect(notes.map((n) => n.type)).not.toContain('payment.released');
  });

  it('a bad row backs off without blocking the rest of the batch', async () => {
    await sql`DELETE FROM outbox`.execute(db);
    const taskId = await makeTask(db, { ownerId: uid.customer!, status: 'OPEN' });
    // review.published with a non-uuid user id fails on insert (FK / type) → that row retries later
    await enqueue(db, 'review.published', { taskId, userIds: ['not-a-uuid'] });
    await enqueue(db, 'question.asked', {
      taskId,
      questionId: crypto.randomUUID(),
      ownerId: uid.customer,
      askerId: uid.tasker,
    });
    await dispatcher().drain();
    const rows = await db
      .selectFrom('outbox')
      .select(['event', 'processed_at', 'attempts', 'last_error'])
      .orderBy('id')
      .execute();
    expect(rows[0]).toMatchObject({ event: 'review.published', processed_at: null, attempts: 1 });
    expect(rows[0]!.last_error).toBeTruthy();
    expect(rows[1]).toMatchObject({ event: 'question.asked' });
    expect(rows[1]!.processed_at).not.toBeNull();
  });

  it('messaging: only the two participants can read, send or join the room', async () => {
    const [low, high] = [uid.customer!, uid.tasker!].sort();
    const conv = await db
      .insertInto('conversations')
      .values({ user_low: low!, user_high: high! })
      .returning('id')
      .executeTakeFirstOrThrow();

    await request(app)
      .get(`/api/v1/conversations/${conv.id}/messages`)
      .set(as('stranger'))
      .expect(404);
    await request(app)
      .post(`/api/v1/conversations/${conv.id}/messages`)
      .set(as('stranger'))
      .send({ body: 'hi' })
      .expect(404);
    expect(await canJoin(db, uid.stranger!, `conversation:${conv.id}`)).toBe(false);
    expect(await canJoin(db, uid.tasker!, `conversation:${conv.id}`)).toBe(true);
    expect(await canJoin(db, uid.tasker!, 'conversation:not-a-room')).toBe(false);

    const found = await request(app)
      .get(`/api/v1/conversations/with/${uid.tasker}`)
      .set(as('customer'))
      .expect(200);
    expect(found.body.id).toBe(conv.id);
    await request(app)
      .get(`/api/v1/conversations/with/${uid.tasker}`)
      .set(as('stranger'))
      .expect(404);
  });

  it('masking applies until the pair has an assigned task, then contact details flow', async () => {
    const [low, high] = [uid.customer!, uid.tasker!].sort();
    const conv = await db
      .selectFrom('conversations')
      .select('id')
      .where('user_low', '=', low!)
      .where('user_high', '=', high!)
      .executeTakeFirstOrThrow();

    const before = await request(app)
      .post(`/api/v1/conversations/${conv.id}/messages`)
      .set(as('tasker'))
      .send({ body: 'Call me 0300 1234567' })
      .expect(201);
    expect(before.body.body).toBe('Call me [hidden]');

    await makeTask(db, { ownerId: uid.customer!, taskerId: uid.tasker!, status: 'ASSIGNED' });
    const after = await request(app)
      .post(`/api/v1/conversations/${conv.id}/messages`)
      .set(as('tasker'))
      .send({ body: 'Call me 0300 1234567' })
      .expect(201);
    expect(after.body.body).toBe('Call me 0300 1234567');

    const list = await request(app)
      .get(`/api/v1/conversations/${conv.id}/messages`)
      .set(as('customer'))
      .expect(200);
    expect(list.body.items.map((m: { body: string }) => m.body)).toEqual([
      'Call me [hidden]',
      'Call me 0300 1234567',
    ]);

    const inbox = await request(app).get('/api/v1/conversations').set(as('customer')).expect(200);
    expect(inbox.body[0]).toMatchObject({ unread: 2, other: { id: uid.tasker } });
    await request(app)
      .post(`/api/v1/conversations/${conv.id}/read`)
      .set(as('customer'))
      .expect(200);
    const inbox2 = await request(app).get('/api/v1/conversations').set(as('customer')).expect(200);
    expect(inbox2.body[0].unread).toBe(0);
  });

  it('notifications list + mark read', async () => {
    const list = await request(app).get('/api/v1/notifications').set(as('customer')).expect(200);
    expect(list.body.unread).toBeGreaterThan(0);
    await request(app)
      .post('/api/v1/notifications/read')
      .set(as('customer'))
      .send({ all: true })
      .expect(200);
    const after = await request(app).get('/api/v1/notifications').set(as('customer')).expect(200);
    expect(after.body.unread).toBe(0);
  });
});
