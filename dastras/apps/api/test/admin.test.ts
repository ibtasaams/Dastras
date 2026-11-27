/** Phase 7: admin console, verification, disputes (§14, §6.2, §16.1, §18). */
import request from 'supertest';
import sharp from 'sharp';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Express } from 'express';
import type { DB } from '../src/db/client';
import { Accounts, owed, trialBalance, unbalancedEntries } from '../src/modules/payments/ledger';
import { describeDb, openTestDb, resetDb } from './helpers/db';
import { testApp } from './helpers/app';

describeDb('Phase 7: admin, verification, disputes', () => {
  let db: DB;
  let app: Express;
  let cats: Map<string, string>;
  const tok: Record<string, string> = {};
  const uid: Record<string, string> = {};
  const as = (k: string) => ({ Authorization: `Bearer ${tok[k]}` });
  let seq = 0;

  async function login(key: string, phone: string) {
    await request(app).post('/api/v1/auth/otp/send').send({ phone });
    const r = await request(app)
      .post('/api/v1/auth/otp/verify')
      .send({ phone, code: '123456', acceptTerms: true });
    tok[key] = r.body.accessToken;
    uid[key] = r.body.user.id;
  }

  /** Post a Rs `price` task, get one offer at that price, accept it. Returns the task id. */
  async function assigned(price: number): Promise<string> {
    const d = await request(app)
      .post('/api/v1/tasks')
      .set(as('customer'))
      .send({
        title: 'Fix the bathroom geyser',
        details: 'Gas geyser lights but the water stays cold all morning.',
        categoryId: cats.get('bathroom-fittings'),
        dateType: 'flexible',
        isOnline: true,
        budget: price,
      })
      .expect(201);
    await request(app).post(`/api/v1/tasks/${d.body.id}/post`).set(as('customer')).expect(200);
    const o = await request(app)
      .post(`/api/v1/tasks/${d.body.id}/offers`)
      .set(as('tasker'))
      .send({ amount: price, message: 'Can do.' })
      .expect(201);
    await request(app)
      .post(`/api/v1/tasks/${d.body.id}/accept`)
      .set(as('customer'))
      .set('Idempotency-Key', `adm-accept-${++seq}-${Date.now()}`)
      .send({ offerId: o.body.mine.id })
      .expect(200);
    return d.body.id;
  }
  const form = (toTasker: number) => ({
    agreed: 'Fix the geyser so hot water works.',
    statement: 'Only half of the job was finished.',
    proposedToTasker: toTasker,
    evidenceKeys: [],
  });

  beforeAll(async () => {
    db = openTestDb();
    cats = (await resetDb(db)).categories;
    app = testApp({ db }).app;
    await login('admin', '+923001110000'); // seeded super admin
    await login('customer', '03215555001');
    await login('tasker', '03215555002');
    await login('finance2', '03215555003');
    await db
      .updateTable('users')
      .set({ roles: ['finance'] })
      .where('id', '=', uid.finance2!)
      .execute();
    await request(app)
      .post('/api/v1/me/tasker-setup')
      .set(as('tasker'))
      .send({ avatarUrl: 'http://localhost:4000/uploads/x.webp', skills: ['plumbing'] })
      .expect(200);
  });
  afterAll(() => db.destroy());

  it('non-staff get 403 on every admin route', async () => {
    const routes: [string, string][] = [
      ['get', '/api/v1/admin/overview'],
      ['get', '/api/v1/admin/moderation'],
      ['get', '/api/v1/admin/verifications'],
      ['get', '/api/v1/admin/disputes'],
      ['get', '/api/v1/admin/ledger'],
      ['get', '/api/v1/admin/ledger/summary'],
      ['get', '/api/v1/admin/payouts'],
      ['post', '/api/v1/admin/payouts/run'],
      ['get', '/api/v1/admin/audit'],
      ['get', '/api/v1/admin/users'],
      ['post', '/api/v1/admin/credits'],
    ];
    for (const [method, path] of routes) {
      const r = await (request(app) as unknown as Record<string, (p: string) => request.Test>)[
        method
      ]!(path)
        .set(as('customer'))
        .send({});
      expect(r.status, `${method} ${path}`).toBe(403);
    }
    await request(app).get('/api/v1/admin/overview').expect(401);
  }, 300_000);

  it('A01 overview returns the §7 KPIs and a balanced ledger', async () => {
    const r = await request(app).get('/api/v1/admin/overview').set(as('admin')).expect(200);
    expect(r.body).toMatchObject({
      trialBalance: 0,
      openDisputes: expect.any(Number),
      moneyHeldNow: expect.any(Number),
    });
  }, 300_000);

  it('verification: private docs, masked CNIC, approval releases a HELD_ID payout', async () => {
    const png = await sharp({ create: { width: 30, height: 20, channels: 3, background: '#888' } })
      .png()
      .toBuffer();
    const keys: string[] = [];
    for (let i = 0; i < 3; i++) {
      const up = await request(app)
        .post('/api/v1/uploads/private')
        .set(as('tasker'))
        .attach('file', png, { filename: 'cnic.png', contentType: 'image/png' })
        .expect(201);
      expect(up.body.key).toMatch(new RegExp(`^${uid.tasker}/`));
      expect(up.body.url).toBeUndefined(); // never a public URL
      keys.push(up.body.key);
    }
    // Someone else's document keys are refused
    await request(app)
      .post('/api/v1/verifications')
      .set(as('customer'))
      .send({ type: 'id', docKeys: keys, cnicNumber: '35202-1234567-1' })
      .expect(422);
    await request(app)
      .post('/api/v1/verifications')
      .set(as('tasker'))
      .send({ type: 'id', docKeys: keys, cnicNumber: '35202-1234567-1' })
      .expect(201);

    // A finished task leaves Rs 2,250 owed to the (unverified) Tasker → payout held for ID
    const t = await assigned(2500);
    await request(app)
      .post(`/api/v1/tasks/${t}/request-payment`)
      .set(as('tasker'))
      .send({})
      .expect(204);
    await request(app)
      .post(`/api/v1/tasks/${t}/release`)
      .set(as('customer'))
      .set('Idempotency-Key', `adm-release-${Date.now()}`)
      .send({})
      .expect(200);
    await request(app)
      .post('/api/v1/admin/payouts/run')
      .set(as('admin'))
      .set('Idempotency-Key', 'adm-key-98-' + Date.now())
      .send({ reason: 'daily' })
      .expect(200);
    let p = await db
      .selectFrom('payouts')
      .select('status')
      .where('tasker_id', '=', uid.tasker!)
      .executeTakeFirstOrThrow();
    expect(p.status).toBe('HELD_ID');

    const queue = await request(app)
      .get('/api/v1/admin/verifications')
      .set(as('admin'))
      .expect(200);
    const v = queue.body.find((x: { user: { id: string } }) => x.user.id === uid.tasker);
    expect(v.cnicMasked).toBe('•••••-••••567-1');
    expect(JSON.stringify(v)).not.toContain('1234567');
    // Documents are only reachable through the signed link, and a tampered one fails
    const doc = new URL(v.documents[0], 'http://x');
    await request(app)
      .get(`${doc.pathname}${doc.search}`)
      .expect(200)
      .expect('Content-Type', /image\/jpeg/);
    await request(app)
      .get(`${doc.pathname}${doc.search.replace(/sig=[^&]+/, 'sig=AAAA')}`)
      .expect(403);

    await request(app)
      .post(`/api/v1/admin/verifications/${v.id}/decide`)
      .set(as('customer'))
      .send({ approve: true })
      .expect(403);
    const decided = await request(app)
      .post(`/api/v1/admin/verifications/${v.id}/decide`)
      .set(as('admin'))
      .send({ approve: true })
      .expect(200);
    expect(decided.body.releasedPayouts).toBe(1);
    const profile = await request(app).get(`/api/v1/users/${uid.tasker}`).expect(200);
    expect(profile.body.badges.map((b: { type: string }) => b.type)).toContain('id_verified');

    await request(app)
      .post('/api/v1/admin/payouts/run')
      .set(as('admin'))
      .set('Idempotency-Key', 'adm-key-117-' + Date.now())
      .send({ reason: 'after verification' })
      .expect(200);
    p = await db
      .selectFrom('payouts')
      .select('status')
      .where('tasker_id', '=', uid.tasker!)
      .executeTakeFirstOrThrow();
    expect(p.status).toBe('SENT');
    expect(await owed(db, Accounts.payable(uid.tasker!))).toBe(0);
  }, 300_000);

  it('dispute: release blocked while disputed; §18 split Rs 2,000 / Rs 1,000 balances', async () => {
    const t = await assigned(3000);
    // Not eligible without the two ticks
    const no = await request(app)
      .post(`/api/v1/tasks/${t}/disputes`)
      .set(as('customer'))
      .send({ ...form(1000), workStarted: false, triedToResolve: true });
    expect(no.body.error.code).toBe('NOT_ELIGIBLE');
    const opened = await request(app)
      .post(`/api/v1/tasks/${t}/disputes`)
      .set(as('customer'))
      .send({ ...form(1000), workStarted: true, triedToResolve: true })
      .expect(201);
    const hold = await db
      .selectFrom('payment_holds')
      .select('status')
      .where('task_id', '=', t)
      .executeTakeFirstOrThrow();
    expect(hold.status).toBe('FROZEN');
    const rel = await request(app)
      .post(`/api/v1/tasks/${t}/release`)
      .set(as('customer'))
      .set('Idempotency-Key', `adm-rel-${Date.now()}`)
      .send({});
    expect(rel.status).toBe(409);

    // Tasker's form moves the case to review
    const v = await request(app)
      .post(`/api/v1/disputes/${opened.body.id}/submission`)
      .set(as('tasker'))
      .send(form(2500))
      .expect(200);
    expect(v.body.status).toBe('UNDER_REVIEW');
    expect(v.body.forms).toHaveLength(2);

    // Split must add up to the held amount
    await request(app)
      .post(`/api/v1/admin/disputes/${opened.body.id}/decide`)
      .set(as('admin'))
      .send({ toTasker: 2000, refund: 500, reason: 'partial' })
      .expect(422);
    const d = await request(app)
      .post(`/api/v1/admin/disputes/${opened.body.id}/decide`)
      .set(as('admin'))
      .send({ toTasker: 2000, refund: 1000, reason: 'Half the job was done' })
      .expect(200);
    expect(d.body).toMatchObject({ toTasker: 200_000, refund: 100_000, serviceFee: 20_000 });

    const task = await db
      .selectFrom('tasks')
      .select('status')
      .where('id', '=', t)
      .executeTakeFirstOrThrow();
    expect(task.status).toBe('CLOSED');
    expect(await owed(db, Accounts.held(t))).toBe(0);
    expect(await owed(db, Accounts.feeDeferred(t))).toBe(0);
    expect(await owed(db, Accounts.credit(uid.customer!))).toBeGreaterThanOrEqual(100_000);
    const lines = await sql<{
      s: string;
    }>`SELECT COALESCE(SUM(l.amount),0) AS s FROM ledger_lines l JOIN ledger_entries e ON e.id = l.entry_id WHERE e.kind = 'dispute_split' AND e.task_id = ${t}`.execute(
      db,
    );
    expect(Number(lines.rows[0]!.s)).toBe(0);
    expect(await trialBalance(db)).toBe(0);
  }, 300_000);

  it('dispute: full refund and misconduct both balance', async () => {
    const t1 = await assigned(1800);
    const o1 = await request(app)
      .post(`/api/v1/tasks/${t1}/disputes`)
      .set(as('tasker'))
      .send({ ...form(1800), workStarted: true, triedToResolve: true })
      .expect(201);
    await request(app)
      .post(`/api/v1/admin/disputes/${o1.body.id}/decide`)
      .set(as('admin'))
      .send({ toTasker: 0, refund: 1800, reason: 'Job never started' })
      .expect(200);
    expect(
      (await db.selectFrom('tasks').select('status').where('id', '=', t1).executeTakeFirstOrThrow())
        .status,
    ).toBe('CANCELLED');

    const t2 = await assigned(2200);
    const o2 = await request(app)
      .post(`/api/v1/tasks/${t2}/disputes`)
      .set(as('customer'))
      .send({ ...form(0), workStarted: true, triedToResolve: true })
      .expect(201);
    const m = await request(app)
      .post(`/api/v1/admin/disputes/${o2.body.id}/decide`)
      .set(as('admin'))
      .send({ toTasker: 0, refund: 0, reason: 'Abusive messages', misconductBy: 'customer' })
      .expect(200);
    expect(m.body.toTasker).toBe(220_000);
    const ds = await db
      .selectFrom('disputes')
      .select('status')
      .where('id', '=', o2.body.id)
      .executeTakeFirstOrThrow();
    expect(ds.status).toBe('ENDED_FOR_MISCONDUCT');
    expect(await trialBalance(db)).toBe(0);
    expect(await unbalancedEntries(db)).toEqual([]);
  }, 300_000);

  it('credits above Rs 20,000 need a second admin', async () => {
    const big = await request(app)
      .post('/api/v1/admin/credits')
      .set(as('admin'))
      .set('Idempotency-Key', 'adm-key-171-' + Date.now())
      .send({ userId: uid.customer, amount: 25_000, reason: 'Service failure goodwill' })
      .expect(201);
    expect(big.body.needsApproval).toBe(true);
    const r = await request(app)
      .post(`/api/v1/admin/credits/${big.body.id}/approve`)
      .set(as('admin'))
      .set('Idempotency-Key', 'adm-key-173-' + Date.now())
      .send({ reason: 'self approve' });
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('TWO_PERSON');
    const before = await owed(db, Accounts.credit(uid.customer!));
    await request(app)
      .post(`/api/v1/admin/credits/${big.body.id}/approve`)
      .set(as('finance2'))
      .set('Idempotency-Key', 'adm-key-177-' + Date.now())
      .send({ reason: 'Checked the case' })
      .expect(200);
    expect(await owed(db, Accounts.credit(uid.customer!))).toBe(before + 2_500_000);
    const small = await request(app)
      .post('/api/v1/admin/credits')
      .set(as('admin'))
      .set('Idempotency-Key', 'adm-key-179-' + Date.now())
      .send({ userId: uid.customer, amount: 500, reason: 'Late Tasker' })
      .expect(201);
    expect(small.body.needsApproval).toBe(false);
    expect(await trialBalance(db)).toBe(0);
  }, 300_000);

  it('moderation remove + warn hides the content, warns the author and is audited', async () => {
    const d = await request(app)
      .post('/api/v1/tasks')
      .set(as('customer'))
      .send({
        title: 'Paint the boundary wall',
        details: 'Boundary wall needs two coats of paint before the wedding.',
        dateType: 'flexible',
        isOnline: true,
        budget: 6000,
      })
      .expect(201);
    await request(app).post(`/api/v1/tasks/${d.body.id}/post`).set(as('customer')).expect(200);
    await request(app)
      .post(`/api/v1/tasks/${d.body.id}/questions`)
      .set(as('tasker'))
      .send({ body: 'whatsapp me 0333 1234567' })
      .expect(201);
    const queue = await request(app).get('/api/v1/admin/moderation').set(as('admin')).expect(200);
    const flag = queue.body.flags.find(
      (f: { taskId: string; targetType: string }) =>
        f.taskId === d.body.id && f.targetType === 'question',
    );
    expect(flag.original).toContain('0333 1234567');
    await request(app)
      .post(`/api/v1/admin/moderation/flag/${flag.id}`)
      .set(as('admin'))
      .send({ action: 'remove_warn' })
      .expect(422); // reason required
    await request(app)
      .post(`/api/v1/admin/moderation/flag/${flag.id}`)
      .set(as('admin'))
      .send({ action: 'remove_warn', reason: 'Contact details in a question' })
      .expect(204);
    const q = await request(app).get(`/api/v1/tasks/${d.body.id}/questions`).expect(200);
    expect(q.body).toHaveLength(0);
    const u = await db
      .selectFrom('users')
      .select('status')
      .where('id', '=', uid.tasker!)
      .executeTakeFirstOrThrow();
    expect(u.status).toBe('WARNED');
  }, 300_000);

  it('every admin mutation above wrote audit_log; CSV export works; users search finds by CNIC last 4', async () => {
    const actions = (await db.selectFrom('audit_log').select('action').execute()).map(
      (a) => a.action,
    );
    for (const a of [
      'payouts.run',
      'verification.approve',
      'dispute.decide',
      'dispute.misconduct',
      'credit.request',
      'credit.apply',
      'moderation.remove_warn',
    ]) {
      expect(actions, a).toContain(a);
    }
    const csv = await request(app)
      .get('/api/v1/admin/audit')
      .query({ format: 'csv' })
      .set(as('admin'))
      .expect(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.text.split('\n')[0]).toBe('id,action,target,before,after,reason,at,admin');
    const found = await request(app)
      .get('/api/v1/admin/users')
      .query({ q: '5671' })
      .set(as('admin'))
      .expect(200);
    expect(found.body.map((u: { id: string }) => u.id)).toContain(uid.tasker);
    await request(app)
      .post(`/api/v1/admin/users/${uid.tasker}/actions`)
      .set(as('admin'))
      .send({ action: 'limit', reason: 'Repeated contact sharing' })
      .expect(204);
    const offer = await request(app)
      .post(`/api/v1/tasks/${'0'.repeat(8)}-0000-4000-8000-000000000001/offers`)
      .set(as('tasker'))
      .send({ amount: 2500, message: 'hi' });
    expect(offer.body.error.code).toBe('ACCOUNT_LIMITED');
  }, 300_000);
});
