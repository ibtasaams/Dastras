/**
 * Phase 5 (the money core) through HTTP against the real database.
 * Canonical numbers: Rs 2,500 → customer charged Rs 2,649 → Tasker Rs 2,250 → Dastras Rs 399.
 */
import request from 'supertest';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Express } from 'express';
import type { DB } from '../src/db/client';
import { Accounts, owed, post, trialBalance } from '../src/modules/payments/ledger';
import { MockWallet, MOCK_WALLET_START_BALANCE } from '../src/modules/payments/mock-wallet';
import { describeDb, openTestDb, resetDb } from './helpers/db';
import { testApp } from './helpers/app';
import { makeUser } from './helpers/fixtures';

describeDb('Phase 5: Protected Payment, release, payout, reviews', () => {
  let db: DB;
  let app: Express;
  let cats: Map<string, string>;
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
      .send({ avatarUrl: 'http://localhost:4000/uploads/x.webp', skills: ['plumbing'] })
      .expect(200);
  }
  async function postTask(owner: string, budget = 2500): Promise<string> {
    const d = await request(app)
      .post('/api/v1/tasks')
      .set(as(owner))
      .send({
        title: 'Fix leaking kitchen tap',
        details: 'Kitchen mixer tap drips all day; probably needs a new cartridge.',
        categoryId: cats.get('tap-leak-repair'),
        dateType: 'flexible',
        isOnline: true,
        budget,
      })
      .expect(201);
    await request(app).post(`/api/v1/tasks/${d.body.id}/post`).set(as(owner)).expect(200);
    return d.body.id;
  }
  async function offer(tasker: string, taskId: string, amount = 2500): Promise<string> {
    const r = await request(app)
      .post(`/api/v1/tasks/${taskId}/offers`)
      .set(as(tasker))
      .send({ amount, message: 'I can do it.' })
      .expect(201);
    return r.body.mine.id;
  }
  const accept = (
    owner: string,
    taskId: string,
    offerId: string,
    key: string,
    useCredits = false,
  ) =>
    request(app)
      .post(`/api/v1/tasks/${taskId}/accept`)
      .set(as(owner))
      .set('Idempotency-Key', key)
      .send({ offerId, useCredits });

  beforeAll(async () => {
    db = openTestDb();
    cats = (await resetDb(db)).categories;
    app = testApp({ db }).app;
    await login('owner', '03215553001');
    await login('tasker', '03215553002');
    await login('admin', '+923001110000'); // seeded super admin
    await makeTasker('tasker');
  });
  afterAll(() => db.destroy());

  let taskId: string;
  let offerId: string;

  it('canonical: accept a Rs 2,500 offer → Rs 2,649 charged, fees locked, payment held', async () => {
    taskId = await postTask('owner');
    offerId = await offer('tasker', taskId);
    const quote = await request(app)
      .get(`/api/v1/tasks/${taskId}/accept-quote`)
      .query({ offerId })
      .set(as('owner'))
      .expect(200);
    expect(quote.body).toMatchObject({
      price: 250_000,
      connectionFee: 14_900,
      total: 264_900,
      walletBalance: MOCK_WALLET_START_BALANCE,
    });

    const before = await new MockWallet(db).balance(uid.owner!);
    const res = await accept('owner', taskId, offerId, 'accept-key-canonical-1').expect(200);
    expect(res.body).toMatchObject({
      status: 'ASSIGNED',
      price: 250_000,
      connectionFee: 14_900,
      charged: 264_900,
      creditsUsed: 0,
    });
    expect(await new MockWallet(db).balance(uid.owner!)).toBe(before - 264_900);

    const task = await db
      .selectFrom('tasks')
      .select([
        'status',
        'tasker_id',
        'price_current',
        'connection_fee',
        'tasker_fee_rate',
        'fee_rule_version',
      ])
      .where('id', '=', taskId)
      .executeTakeFirstOrThrow();
    expect(task).toEqual({
      status: 'ASSIGNED',
      tasker_id: uid.tasker,
      price_current: 250_000,
      connection_fee: 14_900,
      tasker_fee_rate: 1000,
      fee_rule_version: 1,
    });
    const hold = await db
      .selectFrom('payment_holds')
      .select(['status', 'amount'])
      .where('task_id', '=', taskId)
      .executeTakeFirstOrThrow();
    expect(hold).toEqual({ status: 'HELD', amount: 250_000 });
    expect(await owed(db, Accounts.held(taskId))).toBe(250_000);
    expect(await owed(db, Accounts.feeDeferred(taskId))).toBe(14_900);
    // A conversation opened with a system message
    const msgs = await db
      .selectFrom('messages')
      .select(['kind', 'body'])
      .where('task_id', '=', taskId)
      .execute();
    expect(msgs[0]).toMatchObject({ kind: 'system' });
  });

  it('the same Idempotency-Key replays the response and charges once', async () => {
    const before = await new MockWallet(db).balance(uid.owner!);
    const again = await accept('owner', taskId, offerId, 'accept-key-canonical-1').expect(200);
    expect(again.headers['idempotent-replay']).toBe('true');
    expect(again.body).toMatchObject({ charged: 264_900, status: 'ASSIGNED' });
    expect(await new MockWallet(db).balance(uid.owner!)).toBe(before);
    const entries = await db
      .selectFrom('ledger_entries')
      .select('id')
      .where('task_id', '=', taskId)
      .where('kind', '=', 'accept')
      .execute();
    expect(entries).toHaveLength(1);
    // A new key on an already-assigned task is refused, not charged
    const fresh = await accept('owner', taskId, offerId, 'accept-key-canonical-2');
    expect(fresh.status).toBe(409);
    expect(await new MockWallet(db).balance(uid.owner!)).toBe(before);
  });

  it('release is refused before the Tasker requests payment', async () => {
    const r = await request(app)
      .post(`/api/v1/tasks/${taskId}/release`)
      .set(as('owner'))
      .set('Idempotency-Key', 'release-early-1')
      .send({});
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('NOT_COMPLETED');
    // Only the assigned Tasker can request payment
    await request(app)
      .post(`/api/v1/tasks/${taskId}/request-payment`)
      .set(as('owner'))
      .send({})
      .expect(403);
    await request(app)
      .post(`/api/v1/tasks/${taskId}/request-payment`)
      .set(as('tasker'))
      .send({})
      .expect(204);
  });

  it('canonical: release → Tasker Rs 2,250, Dastras Rs 399, trial balance 0; second release replays', async () => {
    const r = await request(app)
      .post(`/api/v1/tasks/${taskId}/release`)
      .set(as('owner'))
      .set('Idempotency-Key', 'release-key-1')
      .send({})
      .expect(200);
    expect(r.body).toMatchObject({
      status: 'CLOSED',
      released: 250_000,
      serviceFee: 25_000,
      taskerReceives: 225_000,
    });
    const again = await request(app)
      .post(`/api/v1/tasks/${taskId}/release`)
      .set(as('owner'))
      .set('Idempotency-Key', 'release-key-1')
      .send({})
      .expect(200);
    expect(again.body).toEqual(r.body);
    const fresh = await request(app)
      .post(`/api/v1/tasks/${taskId}/release`)
      .set(as('owner'))
      .set('Idempotency-Key', 'release-key-2')
      .send({});
    expect(fresh.body.error.code).toBe('ALREADY_RELEASED');

    expect(await owed(db, Accounts.payable(uid.tasker!))).toBe(225_000);
    const revenue = await sql<{ s: string }>`
      SELECT COALESCE(-SUM(l.amount), 0) AS s FROM ledger_lines l JOIN ledger_entries e ON e.id = l.entry_id
      WHERE e.task_id = ${taskId} AND l.account_code LIKE 'revenue:%'`.execute(db);
    expect(Number(revenue.rows[0]!.s)).toBe(39_900);
    expect(await owed(db, Accounts.held(taskId))).toBe(0);
    expect(await owed(db, Accounts.feeDeferred(taskId))).toBe(0);
    expect(await trialBalance(db)).toBe(0);

    const hold = await db
      .selectFrom('payment_holds')
      .select('status')
      .where('task_id', '=', taskId)
      .executeTakeFirstOrThrow();
    expect(hold.status).toBe('RELEASED');
    const earn = await db
      .selectFrom('earnings_events')
      .select('amount')
      .where('task_id', '=', taskId)
      .executeTakeFirstOrThrow();
    expect(earn.amount).toBe(250_000);
    const receipt = await request(app)
      .get(`/api/v1/tasks/${taskId}/receipt`)
      .set(as('owner'))
      .expect(200);
    expect(receipt.body).toMatchObject({
      price: 250_000,
      connectionFee: 14_900,
      totalCharged: 264_900,
      serviceFee: 25_000,
      taskerReceives: 225_000,
    });
  });

  it('payout: held until ID is verified, then paid; tasker:payable goes to 0', async () => {
    await request(app).post('/api/v1/admin/payouts/run').set(as('tasker')).send({}).expect(403);
    const held = await request(app)
      .post('/api/v1/admin/payouts/run')
      .set(as('admin'))
      .set('Idempotency-Key', `run-${Date.now()}`)
      .send({ reason: 'test run' })
      .expect(200);
    expect(held.body.heldForId).toBeGreaterThanOrEqual(1);
    const payouts = await db
      .selectFrom('payouts')
      .select(['status', 'amount'])
      .where('tasker_id', '=', uid.tasker!)
      .execute();
    expect(payouts).toEqual([{ status: 'HELD_ID', amount: 225_000 }]);
    const earnings = await request(app).get('/api/v1/me/earnings').set(as('tasker')).expect(200);
    expect(earnings.body).toMatchObject({ available: 225_000, heldForId: 225_000, paidOut: 0 });

    // Phase 7's verification approval releases HELD_ID payouts; simulate it here.
    await db
      .updateTable('tasker_profiles')
      .set({ id_verified: true })
      .where('user_id', '=', uid.tasker!)
      .execute();
    await db.deleteFrom('payouts').where('tasker_id', '=', uid.tasker!).execute();
    const sent = await request(app)
      .post('/api/v1/admin/payouts/run')
      .set(as('admin'))
      .set('Idempotency-Key', `run-after-verify-${Date.now()}`)
      .send({ reason: 'test run' })
      .expect(200);
    expect(sent.body.sent).toBeGreaterThanOrEqual(1);
    expect(await owed(db, Accounts.payable(uid.tasker!))).toBe(0);
    expect(await trialBalance(db)).toBe(0);
    const audit = await db
      .selectFrom('audit_log')
      .select('action')
      .where('action', '=', 'payouts.run')
      .execute();
    expect(audit.length).toBe(2);
  });

  it('reviews are double-blind: hidden until both sides review', async () => {
    const first = await request(app)
      .post(`/api/v1/tasks/${taskId}/reviews`)
      .set(as('owner'))
      .send({ stars: 5, body: 'Fixed it fast and cleaned up.' })
      .expect(201);
    expect(first.body.mine.status).toBe('HIDDEN');
    expect(first.body.theirs).toBeNull();
    let profile = await request(app)
      .get(`/api/v1/users/${uid.tasker}/reviews`)
      .query({ role: 'tasker' })
      .expect(200);
    expect(profile.body.items).toHaveLength(0);
    await request(app)
      .post(`/api/v1/tasks/${taskId}/reviews`)
      .set(as('owner'))
      .send({ stars: 4 })
      .expect(409);

    const second = await request(app)
      .post(`/api/v1/tasks/${taskId}/reviews`)
      .set(as('tasker'))
      .send({ stars: 4 })
      .expect(201);
    expect(second.body.mine.status).toBe('PUBLISHED');
    expect(second.body.theirs).toMatchObject({ stars: 5, body: 'Fixed it fast and cleaned up.' });
    profile = await request(app)
      .get(`/api/v1/users/${uid.tasker}/reviews`)
      .query({ role: 'tasker' })
      .expect(200);
    expect(profile.body.items[0]).toMatchObject({
      stars: 5,
      body: 'Fixed it fast and cleaned up.',
    });
    // A star without text still counts toward the average
    const owner = await request(app).get(`/api/v1/users/${uid.owner}`).expect(200);
    expect(owner.body.asCustomer).toMatchObject({ rating: 4, ratingCount: 1 });
  });

  it('insufficient wallet → 402, task stays OPEN, nothing written; the same key works after topping up', async () => {
    await login('poor', '03215553009');
    const t = await postTask('poor');
    const o = await offer('tasker', t);
    await db
      .insertInto('mock_wallet_txns')
      .values({
        user_id: uid.poor!,
        kind: 'charge',
        amount: -MOCK_WALLET_START_BALANCE + 1000,
        idempotency_key: `drain:${uid.poor}`,
      })
      .execute();

    const r = await accept('poor', t, o, 'accept-poor-key-1');
    expect(r.status).toBe(402);
    expect(r.body.error.code).toBe('PAYMENT_FAILED');
    const task = await db
      .selectFrom('tasks')
      .select('status')
      .where('id', '=', t)
      .executeTakeFirstOrThrow();
    expect(task.status).toBe('OPEN');
    expect(
      await db.selectFrom('ledger_entries').select('id').where('task_id', '=', t).execute(),
    ).toHaveLength(0);
    expect(
      await db.selectFrom('payments').select('id').where('task_id', '=', t).execute(),
    ).toHaveLength(0);
    expect(
      await db.selectFrom('payment_holds').select('task_id').where('task_id', '=', t).execute(),
    ).toHaveLength(0);
    const offerRow = await db
      .selectFrom('offers')
      .select('status')
      .where('id', '=', o)
      .executeTakeFirstOrThrow();
    expect(offerRow.status).toBe('PENDING');

    await new MockWallet(db).fund(uid.poor!, 1_000_000, `topup:${uid.poor}`);
    await accept('poor', t, o, 'accept-poor-key-1').expect(200);
  });

  it('10 parallel accepts on one task: exactly one wins, one charge, one ledger entry', async () => {
    await login('busy', '03215553010');
    const t = await postTask('busy');
    const offerIds: string[] = [];
    for (let i = 0; i < 10; i++) {
      const taskerId = await makeUser(db, `T${i}`);
      const row = await db
        .insertInto('offers')
        .values({ task_id: t, tasker_id: taskerId, amount: 250_000 + i * 100, message: 'Parallel' })
        .returning('id')
        .executeTakeFirstOrThrow();
      offerIds.push(row.id);
    }
    const before = await new MockWallet(db).balance(uid.busy!);
    const results = await Promise.all(
      offerIds.map((o, i) => accept('busy', t, o, `parallel-key-${i}-${t.slice(0, 8)}`)),
    );
    const statuses = results.map((r) => r.status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(9);

    const winner = results.find((r) => r.status === 200)!.body;
    expect(await new MockWallet(db).balance(uid.busy!)).toBe(before - winner.charged);
    const charges = await db
      .selectFrom('mock_wallet_txns')
      .select('id')
      .where('idempotency_key', '=', `accept:${t}`)
      .execute();
    expect(charges).toHaveLength(1);
    const entries = await db
      .selectFrom('ledger_entries')
      .select('id')
      .where('task_id', '=', t)
      .execute();
    expect(entries).toHaveLength(1);
    const offers = await db
      .selectFrom('offers')
      .select('status')
      .where('task_id', '=', t)
      .execute();
    expect(offers.filter((o) => o.status === 'ACCEPTED')).toHaveLength(1);
    expect(offers.filter((o) => o.status === 'NOT_SELECTED')).toHaveLength(9);
    expect(await trialBalance(db)).toBe(0);
  }, 120_000);

  it('credits are used before the wallet', async () => {
    await login('credit', '03215553011');
    const t = await postTask('credit');
    const o = await offer('tasker', t);
    // Give the customer Rs 1,000 of credit (as a refund would)
    await db.transaction().execute((trx) =>
      post(trx, {
        key: `test-credit:${uid.credit}`,
        kind: 'test_credit',
        description: 'test credit',
        lines: [
          { account: Accounts.cash, amount: 100_000 },
          { account: Accounts.credit(uid.credit!), amount: -100_000 },
        ],
      }),
    );
    const r = await accept('credit', t, o, 'accept-credit-key-1', true).expect(200);
    expect(r.body).toMatchObject({ creditsUsed: 100_000, charged: 164_900 });
    expect(await owed(db, Accounts.credit(uid.credit!))).toBe(0);
    expect(await trialBalance(db)).toBe(0);
  });

  it('accept needs an Idempotency-Key', async () => {
    const r = await request(app)
      .post(`/api/v1/tasks/${taskId}/accept`)
      .set(as('owner'))
      .send({ offerId });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
  });
});
