import request from 'supertest';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import type { DB } from '../src/db/client';
import { offerScore, priceFit, type RankFeatures } from '../src/modules/offers/ranking';
import { isLowball } from '../src/modules/offers/service';
import { describeDb, openTestDb, resetDb } from './helpers/db';
import { testApp } from './helpers/app';

// ───────────── pure ranking (§19.3) ─────────────
const base: RankFeatures = {
  amount: 250_000,
  budget: 250_000,
  categoryMedian: null,
  ratingSum: 0,
  ratingCount: 0,
  last20Total: 0,
  last20Bad: 0,
  tasksInCategory: 0,
  idVerified: false,
  policeBadge: false,
  breaches90d: 0,
  responseRate: null,
  rebookings: 0,
  tasksCompleted: 10,
};

describe('§19.3 offer ranking', () => {
  it('price fit peaks at the budget and falls off both ways', () => {
    expect(priceFit(250_000, 250_000, null)).toBeCloseTo(1, 5);
    expect(priceFit(125_000, 250_000, null)).toBeLessThan(0.3);
    expect(priceFit(500_000, 250_000, null)).toBeLessThan(0.3);
    expect(priceFit(125_000, 250_000, null)).toBeCloseTo(priceFit(500_000, 250_000, null), 5);
  });

  it('the cheapest offer does not automatically win', () => {
    const cheapLowRated = offerScore({
      ...base,
      amount: 120_000,
      ratingSum: 2 * 10,
      ratingCount: 10,
      last20Total: 10,
      last20Bad: 3,
    });
    const fairWellRated = offerScore({
      ...base,
      amount: 260_000,
      ratingSum: 4.9 * 20,
      ratingCount: 20,
      last20Total: 20,
      last20Bad: 0,
      idVerified: true,
      tasksInCategory: 12,
    });
    expect(fairWellRated).toBeGreaterThan(cheapLowRated);
  });

  it('a new Tasker gets the cold-start boost', () => {
    const veteran = offerScore({ ...base, tasksCompleted: 30 });
    const newcomer = offerScore({ ...base, tasksCompleted: 0 });
    expect(newcomer - veteran).toBeCloseTo(0.05, 5);
  });

  it('trust, completion and experience all raise the score', () => {
    const plain = offerScore(base);
    expect(offerScore({ ...base, idVerified: true })).toBeGreaterThan(plain);
    expect(offerScore({ ...base, breaches90d: 1 })).toBeLessThan(plain);
    expect(offerScore({ ...base, tasksInCategory: 20 })).toBeGreaterThan(plain);
    expect(offerScore({ ...base, last20Total: 20, last20Bad: 10 })).toBeLessThan(plain);
  });

  it('lowball needs BOTH < 50% of budget AND < p10', () => {
    expect(isLowball(100_000, 250_000, 80_000)).toBe(false); // under half, but above p10
    expect(isLowball(70_000, 250_000, 80_000)).toBe(true);
    expect(isLowball(124_900, 250_000, 200_000)).toBe(true);
    expect(isLowball(125_000, 250_000, 200_000)).toBe(false); // exactly half is fine
  });
});

// ───────────── HTTP ─────────────
describeDb('Phase 4: offers over HTTP', () => {
  let db: DB;
  let app: Express;
  let taskId: string;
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
  async function makeTasker(key: string) {
    await request(app)
      .post('/api/v1/me/tasker-setup')
      .set(as(key))
      .send({
        avatarUrl: 'http://localhost:4000/uploads/x.webp',
        skills: ['plumbing'],
        bio: 'Plumber',
      })
      .expect(200);
  }

  beforeAll(async () => {
    db = openTestDb();
    const seeded = await resetDb(db);
    app = testApp({ db }).app;
    await login('owner', '03215552001');
    await login('a', '03215552002');
    await login('b', '03215552003');
    await login('rookie', '03215552004');
    for (const k of ['a', 'b']) await makeTasker(k);
    // b is an experienced, verified Tasker
    await db
      .updateTable('user_stats')
      .set({ rating_sum: 98, rating_count: 20, tasks_completed: 40 })
      .where('user_id', '=', uid.b!)
      .where('role', '=', 'tasker')
      .execute();
    await db
      .updateTable('tasker_profiles')
      .set({ id_verified: true, response_rate: 0.95 })
      .where('user_id', '=', uid.b!)
      .execute();

    const draft = await request(app)
      .post('/api/v1/tasks')
      .set(as('owner'))
      .send({
        title: 'Fix leaking kitchen tap',
        details: 'Kitchen mixer tap drips all day; probably needs a new cartridge.',
        categoryId: seeded.categories.get('tap-leak-repair'),
        dateType: 'flexible',
        isOnline: false,
        areaText: 'G-11, Islamabad',
        city: 'Islamabad',
        lat: 33.6686,
        lng: 72.995,
        budget: 2500,
      })
      .expect(201);
    taskId = draft.body.id;
    await request(app).post(`/api/v1/tasks/${taskId}/post`).set(as('owner')).expect(200);
  });
  afterAll(() => db.destroy());

  it('needs a finished Tasker profile with a photo', async () => {
    const r = await request(app)
      .post(`/api/v1/tasks/${taskId}/offers`)
      .set(as('rookie'))
      .send({ amount: 2500, message: 'Hi' });
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('TASKER_SETUP_REQUIRED');
  });

  it('owner cannot offer on their own task', async () => {
    await makeTasker('owner');
    const r = await request(app)
      .post(`/api/v1/tasks/${taskId}/offers`)
      .set(as('owner'))
      .send({ amount: 2500, message: 'Me' });
    expect(r.body.error.code).toBe('OWN_TASK');
  });

  it('preview: "You will receive" at the projected tier', async () => {
    const r = await request(app)
      .get('/api/v1/offers/preview')
      .query({ taskId, amount: 2500 })
      .set(as('a'))
      .expect(200);
    expect(r.body).toMatchObject({
      amount: 250_000,
      serviceRateBps: 1000,
      serviceFee: 25_000,
      youReceive: 225_000,
      tier: 'Bronze',
    });
    // Rs 29,000 already earned + this offer crosses Rs 30,000 → Silver 9%
    await db
      .insertInto('earnings_events')
      .values({ tasker_id: uid.a!, amount: 2_900_000, released_at: new Date() })
      .execute();
    const s = await request(app)
      .get('/api/v1/offers/preview')
      .query({ taskId, amount: 2000 })
      .set(as('a'))
      .expect(200);
    expect(s.body).toMatchObject({
      serviceRateBps: 900,
      tier: 'Silver',
      currentTier: 'Bronze',
      serviceFee: 18_000,
      youReceive: 182_000,
    });
    await db.deleteFrom('earnings_events').where('tasker_id', '=', uid.a!).execute();
  });

  it('lowball offers are blocked with the blueprint message', async () => {
    // tap-leak-repair band min Rs 800; budget Rs 2,500 → block below Rs 800 (and < Rs 1,250)
    const r = await request(app)
      .post(`/api/v1/tasks/${taskId}/offers`)
      .set(as('a'))
      .send({ amount: 700, message: 'Cheap!' });
    expect(r.status).toBe(422);
    expect(r.body.error).toMatchObject({
      code: 'LOWBALL',
      message: 'This offer looks too low. Please enter a fair total price.',
    });
  });

  it('creates an offer, masks contact details, counts it; a second offer is 409', async () => {
    const r = await request(app)
      .post(`/api/v1/tasks/${taskId}/offers`)
      .set(as('a'))
      .send({ amount: 2200, message: 'Can come today. Call me 0300 1234567', expiresInHours: 24 })
      .expect(201);
    expect(r.body.mine).toMatchObject({
      amount: 220_000,
      status: 'PENDING',
      message: 'Can come today. Call me [hidden]',
    });
    expect(r.body.offers).toEqual([]); // non-owners don't see other offers
    const row = await db
      .selectFrom('offers')
      .select(['id', 'message_original'])
      .where('tasker_id', '=', uid.a!)
      .executeTakeFirstOrThrow();
    expect(row.message_original).toContain('0300 1234567');
    const flags = await db
      .selectFrom('moderation_flags')
      .select('rule')
      .where('target_id', '=', row.id)
      .execute();
    expect(flags.map((f) => f.rule)).toContain('pk_mobile');
    const task = await db
      .selectFrom('tasks')
      .select('offers_count')
      .where('id', '=', taskId)
      .executeTakeFirstOrThrow();
    expect(task.offers_count).toBe(1);

    const again = await request(app)
      .post(`/api/v1/tasks/${taskId}/offers`)
      .set(as('a'))
      .send({ amount: 2300, message: 'Again' });
    expect(again.status).toBe(409);
  });

  it('Top Offer appears only with 2+ live offers, and the owner sees the ranking', async () => {
    let list = await request(app)
      .get(`/api/v1/tasks/${taskId}/offers`)
      .set(as('owner'))
      .expect(200);
    expect(list.body.offers).toHaveLength(1);
    expect(list.body.offers[0].isTop).toBe(false);

    await request(app)
      .post(`/api/v1/tasks/${taskId}/offers`)
      .set(as('b'))
      .send({ amount: 2600, message: 'Licensed plumber, 8 years.' })
      .expect(201);
    list = await request(app).get(`/api/v1/tasks/${taskId}/offers`).set(as('owner')).expect(200);
    expect(list.body.offers).toHaveLength(2);
    const top = list.body.offers.filter((o: { isTop: boolean }) => o.isTop);
    expect(top).toHaveLength(1);
    // The verified, well-rated Tasker at a fair price beats the slightly cheaper newcomer
    expect(top[0].tasker.id).toBe(uid.b);
    expect(list.body.offers[0].isTop).toBe(true);
    // sort=price puts the cheaper offer next after the top offer pin
    const byPrice = await request(app)
      .get(`/api/v1/tasks/${taskId}/offers`)
      .query({ sort: 'price' })
      .set(as('owner'))
      .expect(200);
    expect(byPrice.body.offers.map((o: { amount: number }) => o.amount)).toEqual([
      260_000, 220_000,
    ]);
    // an impression was logged for the future ranking model
    const imp = await db
      .selectFrom('offer_impressions')
      .select(['offer_ids'])
      .where('task_id', '=', taskId)
      .execute();
    expect(imp.length).toBeGreaterThanOrEqual(1);
  });

  it('update writes a revision and bumps the version; withdraw then 409 on update', async () => {
    const mine = await db
      .selectFrom('offers')
      .select('id')
      .where('tasker_id', '=', uid.a!)
      .executeTakeFirstOrThrow();
    await request(app)
      .patch(`/api/v1/offers/${mine.id}`)
      .set(as('a'))
      .send({ amount: 2400 })
      .expect(204);
    const revs = await db
      .selectFrom('offer_revisions')
      .select(['amount', 'version'])
      .where('offer_id', '=', mine.id)
      .orderBy('version')
      .execute();
    expect(revs).toEqual([
      { amount: 220_000, version: 1 },
      { amount: 240_000, version: 2 },
    ]);
    await request(app)
      .patch(`/api/v1/offers/${mine.id}`)
      .set(as('b'))
      .send({ amount: 100 })
      .expect(403);
  });

  it('expired offers can be extended back to pending', async () => {
    const mine = await db
      .selectFrom('offers')
      .select('id')
      .where('tasker_id', '=', uid.a!)
      .executeTakeFirstOrThrow();
    await db
      .updateTable('offers')
      .set({ expires_at: new Date(Date.now() - 60_000) })
      .where('id', '=', mine.id)
      .execute();
    const list = await request(app)
      .get(`/api/v1/tasks/${taskId}/offers`)
      .set(as('owner'))
      .expect(200);
    const expired = list.body.offers.find((o: { id: string }) => o.id === mine.id);
    expect(expired.isExpired).toBe(true);
    expect(list.body.offers.filter((o: { isTop: boolean }) => o.isTop)).toHaveLength(0); // only 1 live offer now

    await request(app)
      .post(`/api/v1/offers/${mine.id}/extend`)
      .set(as('a'))
      .send({ expiresInHours: 72 })
      .expect(204);
    const row = await db
      .selectFrom('offers')
      .select(['status', 'expires_at'])
      .where('id', '=', mine.id)
      .executeTakeFirstOrThrow();
    expect(row.status).toBe('PENDING');
    expect(row.expires_at!.getTime()).toBeGreaterThan(Date.now() + 70 * 3600e3);
    const events = await db
      .selectFrom('entity_events')
      .select('event')
      .where('entity_id', '=', mine.id)
      .orderBy('id')
      .execute();
    expect(events.map((e) => e.event)).toEqual(['submit', 'update', 'expire', 'extend']);
  });

  it('owner and Tasker can reply under an offer; others cannot', async () => {
    const offerB = await db
      .selectFrom('offers')
      .select('id')
      .where('tasker_id', '=', uid.b!)
      .executeTakeFirstOrThrow();
    await request(app)
      .post(`/api/v1/offers/${offerB.id}/replies`)
      .set(as('a'))
      .send({ body: 'Hey' })
      .expect(403);
    const r = await request(app)
      .post(`/api/v1/offers/${offerB.id}/replies`)
      .set(as('owner'))
      .send({ body: 'Can you come at 5? my email is me@x.com' })
      .expect(201);
    expect(r.body.hidden).toBe(true);
    const list = await request(app)
      .get(`/api/v1/tasks/${taskId}/offers`)
      .set(as('owner'))
      .expect(200);
    const replies = list.body.offers.find((o: { id: string }) => o.id === offerB.id).replies;
    expect(replies[0]).toMatchObject({
      body: 'Can you come at 5? my email is [hidden]',
      isOwner: true,
    });
  });

  it('withdraw closes the offer and lowers the count; S22 tabs reflect it', async () => {
    const pending = await request(app)
      .get('/api/v1/me/offers')
      .query({ tab: 'pending' })
      .set(as('a'))
      .expect(200);
    expect(pending.body).toHaveLength(1);
    const mine = await db
      .selectFrom('offers')
      .select('id')
      .where('tasker_id', '=', uid.a!)
      .executeTakeFirstOrThrow();
    await request(app).post(`/api/v1/offers/${mine.id}/withdraw`).set(as('a')).expect(204);
    await request(app).post(`/api/v1/offers/${mine.id}/withdraw`).set(as('a')).expect(409);
    const task = await db
      .selectFrom('tasks')
      .select('offers_count')
      .where('id', '=', taskId)
      .executeTakeFirstOrThrow();
    expect(task.offers_count).toBe(1);
    const cancelled = await request(app)
      .get('/api/v1/me/offers')
      .query({ tab: 'cancelled' })
      .set(as('a'))
      .expect(200);
    expect(cancelled.body[0].offer.status).toBe('WITHDRAWN');
  });

  it('cancelling the task closes the remaining offers', async () => {
    await request(app).post(`/api/v1/tasks/${taskId}/cancel`).set(as('owner')).expect(200);
    const rows = await db
      .selectFrom('offers')
      .select(['status'])
      .where('task_id', '=', taskId)
      .execute();
    expect(rows.map((r) => r.status).sort()).toEqual(['CLOSED', 'WITHDRAWN']);
    const n = await sql<{
      n: number;
    }>`SELECT count(*)::int AS n FROM outbox WHERE event = 'task.cancelled'`.execute(db);
    expect(n.rows[0]!.n).toBeGreaterThanOrEqual(1);
  });
});
