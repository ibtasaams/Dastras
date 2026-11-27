/**
 * Phase 8: price increase (S29), reschedule (S30), cancellation (S31 + A06) and §20 jobs,
 * through HTTP against the real database.
 */
import request from 'supertest';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

// Each case builds an assigned task (~40 round trips to the hosted DB).
vi.setConfig({ testTimeout: 240_000 });
import type { Express } from 'express';
import type { DB } from '../src/db/client';
import { Accounts, owed, trialBalance, unbalancedEntries } from '../src/modules/payments/ledger';
import { MockWallet } from '../src/modules/payments/mock-wallet';
import { runJob, sweep } from '../src/modules/jobs';
import { MemoryKV } from '../src/lib/kv';
import { describeDb, openTestDb, resetDb } from './helpers/db';
import { testApp } from './helpers/app';

describeDb('Phase 8: changes, cancellations, timers', () => {
  let db: DB;
  let app: Express;
  let cats: Map<string, string>;
  const tok: Record<string, string> = {};
  const uid: Record<string, string> = {};
  const as = (k: string) => ({ Authorization: `Bearer ${tok[k]}` });
  let n = 0;
  const key = (p: string) => `${p}-${++n}-${Date.now()}`;

  async function login(k: string, phone: string) {
    await request(app).post('/api/v1/auth/otp/send').send({ phone });
    const r = await request(app)
      .post('/api/v1/auth/otp/verify')
      .send({ phone, code: '123456', acceptTerms: true });
    tok[k] = r.body.accessToken;
    uid[k] = r.body.user.id;
  }

  /** A Rs 2,500 task assigned to `tasker` (Rs 149 connection fee, 10% rate). */
  async function assigned(budget = 2500): Promise<string> {
    const d = await request(app)
      .post('/api/v1/tasks')
      .set(as('owner'))
      .send({
        title: 'Fix leaking kitchen tap',
        details: 'Kitchen mixer tap drips all day; probably needs a new cartridge.',
        categoryId: cats.get('tap-leak-repair'),
        dateType: 'flexible',
        isOnline: true,
        budget,
      })
      .expect(201);
    const taskId = d.body.id as string;
    await request(app).post(`/api/v1/tasks/${taskId}/post`).set(as('owner')).expect(200);
    const o = await request(app)
      .post(`/api/v1/tasks/${taskId}/offers`)
      .set(as('tasker'))
      .send({ amount: budget, message: 'I can do it.' })
      .expect(201);
    await request(app)
      .post(`/api/v1/tasks/${taskId}/accept`)
      .set(as('owner'))
      .set('Idempotency-Key', key('accept'))
      .send({ offerId: o.body.mine.id })
      .expect(200);
    return taskId;
  }
  const increase = (who: string, taskId: string, amountAdd: number, k = key('pi')) =>
    request(app)
      .post(`/api/v1/tasks/${taskId}/price-increases`)
      .set(as(who))
      .set('Idempotency-Key', k)
      .send({ amountAdd, reason: 'Extra pipe needed' });

  beforeAll(async () => {
    db = openTestDb();
    cats = (await resetDb(db)).categories;
    app = testApp({ db }).app;
    await login('owner', '03215558001');
    await login('tasker', '03215558002');
    await login('admin', '+923001110000');
    await request(app)
      .post('/api/v1/me/tasker-setup')
      .set(as('tasker'))
      .send({ avatarUrl: 'http://localhost:4000/uploads/x.webp', skills: ['plumbing'] })
      .expect(200);
  });
  afterAll(() => db.destroy());

  it('S29: Customer increase is charged now, added to the hold and the price; key replays', async () => {
    const taskId = await assigned();
    const before = await new MockWallet(db).balance(uid.owner!);
    const k = key('pi');
    const r = await increase('owner', taskId, 500, k).expect(201);
    expect(r.body).toMatchObject({ status: 'APPROVED', newPrice: 300_000 });
    const again = await increase('owner', taskId, 500, k).expect(201);
    expect(again.headers['idempotent-replay']).toBe('true');
    expect(await new MockWallet(db).balance(uid.owner!)).toBe(before - 50_000);
    expect(await owed(db, Accounts.held(taskId))).toBe(300_000);
    const t = await db
      .selectFrom('tasks')
      .select(['price_current', 'price_increase_count', 'connection_fee'])
      .where('id', '=', taskId)
      .executeTakeFirstOrThrow();
    expect(t).toEqual({ price_current: 300_000, price_increase_count: 1, connection_fee: 14_900 });
    const hold = await db
      .selectFrom('payment_holds')
      .select(['status', 'amount'])
      .where('task_id', '=', taskId)
      .executeTakeFirstOrThrow();
    expect(hold).toEqual({ status: 'HELD', amount: 300_000 });

    // Locked 10% rate on everything at release: Rs 3,000 → Tasker Rs 2,700
    await request(app)
      .post(`/api/v1/tasks/${taskId}/request-payment`)
      .set(as('tasker'))
      .send({})
      .expect(204);
    const rel = await request(app)
      .post(`/api/v1/tasks/${taskId}/release`)
      .set(as('owner'))
      .set('Idempotency-Key', key('rel'))
      .send({})
      .expect(200);
    expect(rel.body).toMatchObject({
      released: 300_000,
      serviceFee: 30_000,
      taskerReceives: 270_000,
    });
    // After release nothing can change
    const late = await increase('owner', taskId, 100);
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe('TASK_CLOSED');
    expect(await trialBalance(db)).toBe(0);
  });

  it('S29: Tasker request → PENDING; decline needs a reason; approve pays; limit is 3', async () => {
    const taskId = await assigned();
    const r = await increase('tasker', taskId, 300).expect(201);
    expect(r.body.status).toBe('PENDING');
    // only one pending Tasker request at a time
    expect((await increase('tasker', taskId, 200)).status).toBe(409);
    // the requester can't approve their own request
    await request(app)
      .post(`/api/v1/price-increases/${r.body.id}/approve`)
      .set(as('tasker'))
      .set('Idempotency-Key', key('ap'))
      .expect(403);
    await request(app)
      .post(`/api/v1/price-increases/${r.body.id}/decline`)
      .set(as('owner'))
      .send({})
      .expect(422);
    await request(app)
      .post(`/api/v1/price-increases/${r.body.id}/decline`)
      .set(as('owner'))
      .send({ reason: 'Too much for a washer' })
      .expect(204);

    const r2 = await increase('tasker', taskId, 300).expect(201);
    await request(app)
      .post(`/api/v1/price-increases/${r2.body.id}/approve`)
      .set(as('owner'))
      .set('Idempotency-Key', key('ap'))
      .expect(200);
    expect(await owed(db, Accounts.held(taskId))).toBe(280_000);

    await increase('owner', taskId, 100).expect(201);
    await increase('owner', taskId, 100).expect(201);
    const fourth = await increase('owner', taskId, 100);
    expect(fourth.status).toBe(422);
    expect(fourth.body.error.code).toBe('INCREASE_LIMIT');

    const ch = await request(app)
      .get(`/api/v1/tasks/${taskId}/changes`)
      .set(as('owner'))
      .expect(200);
    expect(ch.body).toMatchObject({ increasesUsed: 3, increasesLeft: 0, canIncrease: false });
    expect(ch.body.priceIncreases).toHaveLength(4);
  });

  it('S29: after Request payment only the Customer can increase (Tasker → 403)', async () => {
    const taskId = await assigned();
    await request(app)
      .post(`/api/v1/tasks/${taskId}/request-payment`)
      .set(as('tasker'))
      .send({})
      .expect(204);
    const t = await increase('tasker', taskId, 200);
    expect(t.status).toBe(403);
    await increase('owner', taskId, 200).expect(201);
  });

  it('S30: reschedule accepted updates the due date; declined leaves it', async () => {
    const taskId = await assigned();
    const r = await request(app)
      .post(`/api/v1/tasks/${taskId}/reschedules`)
      .set(as('tasker'))
      .send({ newDate: '2099-01-15', timeOfDay: 'evening', note: 'Stuck at another job' })
      .expect(201);
    await request(app)
      .post(`/api/v1/reschedules/${r.body.id}/accept`)
      .set(as('tasker'))
      .expect(403);
    await request(app).post(`/api/v1/reschedules/${r.body.id}/accept`).set(as('owner')).expect(204);
    const t = await db
      .selectFrom('tasks')
      .select(['due_date', 'time_of_day'])
      .where('id', '=', taskId)
      .executeTakeFirstOrThrow();
    expect(t).toEqual({ due_date: '2099-01-15', time_of_day: 'evening' });

    const r2 = await request(app)
      .post(`/api/v1/tasks/${taskId}/reschedules`)
      .set(as('owner'))
      .send({ newDate: '2099-02-01' })
      .expect(201);
    await request(app)
      .post(`/api/v1/reschedules/${r2.body.id}/decline`)
      .set(as('tasker'))
      .expect(204);
    const t2 = await db
      .selectFrom('tasks')
      .select('due_date')
      .where('id', '=', taskId)
      .executeTakeFirstOrThrow();
    expect(t2.due_date).toBe('2099-01-15');
    // a past date is refused
    const past = await request(app)
      .post(`/api/v1/tasks/${taskId}/reschedules`)
      .set(as('owner'))
      .send({ newDate: '2001-01-01' });
    expect(past.status).toBe(422);
  });

  async function cancelVia(reasonCode: string, by: 'owner' | 'tasker') {
    const taskId = await assigned();
    const creditBefore = await owed(db, Accounts.credit(uid.owner!));
    const payBefore = await owed(db, Accounts.payable(uid.tasker!));
    const r = await request(app)
      .post(`/api/v1/tasks/${taskId}/cancellations`)
      .set(as(by))
      .send({ reasonCode, details: 'Test' })
      .expect(201);
    const other = by === 'owner' ? 'tasker' : 'owner';
    await request(app).post(`/api/v1/cancellations/${r.body.id}/accept`).set(as(by)).expect(403);
    await request(app).post(`/api/v1/cancellations/${r.body.id}/accept`).set(as(other)).expect(204);
    const t = await db
      .selectFrom('tasks')
      .select(['status', 'cancel_responsible'])
      .where('id', '=', taskId)
      .executeTakeFirstOrThrow();
    const hold = await db
      .selectFrom('payment_holds')
      .select('status')
      .where('task_id', '=', taskId)
      .executeTakeFirstOrThrow();
    return {
      taskId,
      body: r.body,
      task: t,
      hold: hold.status,
      credit: (await owed(db, Accounts.credit(uid.owner!))) - creditBefore,
      payable: (await owed(db, Accounts.payable(uid.tasker!))) - payBefore,
      held: await owed(db, Accounts.held(taskId)),
      deferred: await owed(db, Accounts.feeDeferred(taskId)),
    };
  }

  it('S31: Customer responsible → price back as credit, Rs 149 kept as cancellation fee', async () => {
    const r = await cancelVia('customer_no_longer_needs', 'owner');
    expect(r.body).toMatchObject({ responsible: 'customer', feeAmount: 14_900 });
    expect(r.task).toEqual({ status: 'CANCELLED', cancel_responsible: 'customer' });
    expect(r.hold).toBe('REFUNDED');
    expect(r.credit).toBe(250_000);
    expect(r.payable).toBe(0);
    expect(r.held).toBe(0);
    expect(r.deferred).toBe(0);
  });

  it('S31: Tasker responsible → full refund incl. fee; Tasker owes Rs 149', async () => {
    const r = await cancelVia('tasker_not_responding', 'owner');
    expect(r.task.cancel_responsible).toBe('tasker');
    expect(r.credit).toBe(264_900);
    expect(r.payable).toBe(-14_900);
    expect(r.held).toBe(0);
  });

  it('S31: unsafe or illegal → full refund, no fees', async () => {
    const r = await cancelVia('unsafe_or_illegal', 'tasker');
    expect(r.body).toMatchObject({ responsible: 'nobody', feeAmount: 0 });
    expect(r.credit).toBe(264_900);
    expect(r.payable).toBe(0);
    expect(await trialBalance(db)).toBe(0);
    expect(await unbalancedEntries(db)).toEqual([]);
  });

  it('S31 + A06: rejection escalates; admin resolves with the fee waived (audited)', async () => {
    const taskId = await assigned();
    const r = await request(app)
      .post(`/api/v1/tasks/${taskId}/cancellations`)
      .set(as('owner'))
      .send({ reasonCode: 'tasker_unavailable' })
      .expect(201);
    // a second open request is refused
    await request(app)
      .post(`/api/v1/tasks/${taskId}/cancellations`)
      .set(as('tasker'))
      .send({ reasonCode: 'other' })
      .expect(409);
    await request(app)
      .post(`/api/v1/cancellations/${r.body.id}/reject`)
      .set(as('tasker'))
      .send({ reason: 'I did reply' })
      .expect(204);
    const row = await db
      .selectFrom('cancellation_requests')
      .select('status')
      .where('id', '=', r.body.id)
      .executeTakeFirstOrThrow();
    expect(row.status).toBe('ESCALATED');

    const q = await request(app).get('/api/v1/admin/cancellations').set(as('admin')).expect(200);
    expect(q.body.some((x: { id: string }) => x.id === r.body.id)).toBe(true);
    await request(app)
      .post(`/api/v1/admin/cancellations/${r.body.id}/resolve`)
      .set(as('owner'))
      .send({ outcome: 'cancel', responsible: 'tasker', waiveFee: true, reason: 'x' })
      .expect(403);
    await request(app)
      .post(`/api/v1/admin/cancellations/${r.body.id}/resolve`)
      .set(as('admin'))
      .send({
        outcome: 'cancel',
        responsible: 'tasker',
        waiveFee: true,
        reason: 'Tasker was ill, proof sent',
      })
      .expect(204);
    const t = await db
      .selectFrom('tasks')
      .select(['status', 'cancel_responsible'])
      .where('id', '=', taskId)
      .executeTakeFirstOrThrow();
    expect(t).toEqual({ status: 'CANCELLED', cancel_responsible: 'tasker' });
    const audit = await db
      .selectFrom('audit_log')
      .select('action')
      .where('target', '=', `cancellation_request:${r.body.id}`)
      .execute();
    expect(audit).toEqual([{ action: 'cancellation.resolve' }]);
    expect(await trialBalance(db)).toBe(0);
  });

  it('S31: withdraw allowed only for the requester; COMPLETED tasks cannot be cancelled', async () => {
    const taskId = await assigned();
    const r = await request(app)
      .post(`/api/v1/tasks/${taskId}/cancellations`)
      .set(as('tasker'))
      .send({ reasonCode: 'tasker_unavailable' })
      .expect(201);
    await request(app)
      .post(`/api/v1/cancellations/${r.body.id}/withdraw`)
      .set(as('owner'))
      .expect(403);
    await request(app)
      .post(`/api/v1/cancellations/${r.body.id}/withdraw`)
      .set(as('tasker'))
      .expect(204);
    await request(app)
      .post(`/api/v1/tasks/${taskId}/request-payment`)
      .set(as('tasker'))
      .send({})
      .expect(204);
    const c = await request(app)
      .post(`/api/v1/tasks/${taskId}/cancellations`)
      .set(as('owner'))
      .send({ reasonCode: 'customer_no_longer_needs' });
    expect(c.status).toBe(409);
  });

  it('§20 cancellation.auto_accept fires after 48 h and is a no-op once answered', async () => {
    const taskId = await assigned();
    const r = await request(app)
      .post(`/api/v1/tasks/${taskId}/cancellations`)
      .set(as('owner'))
      .send({ reasonCode: 'customer_no_longer_needs' })
      .expect(201);
    // Not due yet: the sweeper leaves it alone
    await sweep(db, new MemoryKV());
    expect(
      (
        await db
          .selectFrom('cancellation_requests')
          .select('status')
          .where('id', '=', r.body.id)
          .executeTakeFirstOrThrow()
      ).status,
    ).toBe('PENDING');
    // Pretend 49 h passed: the job runs it once, the second run is a no-op
    await sql`UPDATE cancellation_requests SET created_at = now() - interval '49 hours'
              WHERE id = ${r.body.id}`.execute(db);
    await sweep(db, new MemoryKV());
    const row = await db
      .selectFrom('cancellation_requests')
      .select('status')
      .where('id', '=', r.body.id)
      .executeTakeFirstOrThrow();
    expect(row.status).toBe('AUTO_ACCEPTED');
    expect((await runJob(db, 'cancellation.auto_accept', r.body.id)) as object).toEqual({
      changed: false,
    });
    const t = await db
      .selectFrom('tasks')
      .select('status')
      .where('id', '=', taskId)
      .executeTakeFirstOrThrow();
    expect(t.status).toBe('CANCELLED');
  });

  it('§20 task.expire, offer.expire and ledger.reconcile', async () => {
    const d = await request(app)
      .post('/api/v1/tasks')
      .set(as('owner'))
      .send({
        title: 'Hang two picture frames',
        details: 'Two frames in the lounge, wall plugs needed, drill available.',
        categoryId: cats.get('tap-leak-repair'),
        dateType: 'flexible',
        isOnline: true,
        budget: 1500,
      })
      .expect(201);
    const taskId = d.body.id as string;
    await request(app).post(`/api/v1/tasks/${taskId}/post`).set(as('owner')).expect(200);
    const o = await request(app)
      .post(`/api/v1/tasks/${taskId}/offers`)
      .set(as('tasker'))
      .send({ amount: 1500, message: 'Can do.' })
      .expect(201);
    expect(await runJob(db, 'offer.expire', o.body.mine.id)).toEqual({ changed: true });
    expect(await runJob(db, 'task.expire', taskId)).toEqual({ changed: true });
    expect(await runJob(db, 'task.expire', taskId)).toEqual({ changed: false });
    const t = await db
      .selectFrom('tasks')
      .select('status')
      .where('id', '=', taskId)
      .executeTakeFirstOrThrow();
    expect(t.status).toBe('EXPIRED');
    const off = await db
      .selectFrom('offers')
      .select('status')
      .where('id', '=', o.body.mine.id)
      .executeTakeFirstOrThrow();
    expect(off.status).toBe('CLOSED');
    expect(await runJob(db, 'ledger.reconcile', undefined)).toEqual({ trial: 0, unbalanced: 0 });
  });
});
