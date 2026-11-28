import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rupees } from '@dastras/shared';
import {
  ALL_MACHINES,
  CancellationMachine,
  OfferMachine,
  TaskMachine,
  canTransition,
  createCancellation,
  createHold,
  createOffer,
  createTask,
  findRule,
  transition,
  transitionHold,
  transitionOffer,
  transitionTask,
  type Actor,
  type ActorRole,
  type Machine,
} from '../src/core/state';
import { DomainError } from '../src/core/errors';
import type { DB } from '../src/db/client';
import { describeDb, openTestDb, resetDb } from './helpers/db';
import { makeTask, makeUser } from './helpers/fixtures';

// ───────────── pure: the tables themselves (§16) ─────────────
describe('§16 transition tables', () => {
  it('Task: the blueprint rows are allowed for the right actor', () => {
    const allowed: [string | null, string, ActorRole][] = [
      [null, 'create', 'owner'],
      ['DRAFT', 'post', 'owner'],
      ['OPEN', 'edit', 'owner'],
      ['OPEN', 'accept_offer', 'owner'],
      ['OPEN', 'cancel', 'owner'],
      ['OPEN', 'expire', 'system'],
      ['ASSIGNED', 'request_payment', 'tasker'],
      ['ASSIGNED', 'cancellation_accepted', 'tasker'],
      ['ASSIGNED', 'admin_cancel', 'admin'],
      ['ASSIGNED', 'open_dispute', 'owner'],
      ['COMPLETED', 'open_dispute', 'tasker'],
      ['COMPLETED', 'retract_payment_request', 'admin'],
      ['COMPLETED', 'release', 'owner'],
      ['DISPUTED', 'decide_payout', 'admin'],
      ['DISPUTED', 'decide_refund', 'admin'],
      ['DISPUTED', 'lapse', 'system'],
    ];
    for (const [from, event, role] of allowed) {
      expect(canTransition(TaskMachine, from, event, role), `${from} ${event} ${role}`).toBe(true);
    }
  });

  it('Task: representative illegal moves are rejected', () => {
    const illegal: [string, string, ActorRole][] = [
      ['OPEN', 'release', 'owner'], // can't release before assignment
      ['ASSIGNED', 'release', 'owner'], // release only after request_payment
      ['COMPLETED', 'release', 'tasker'], // only the owner releases
      ['ASSIGNED', 'request_payment', 'owner'], // only the tasker requests payment
      ['CLOSED', 'release', 'owner'], // terminal
      ['CANCELLED', 'post', 'owner'],
      ['EXPIRED', 'accept_offer', 'owner'],
      ['OPEN', 'expire', 'owner'], // expiry is a system event
      ['DISPUTED', 'release', 'owner'], // release blocked while disputed
      ['ASSIGNED', 'cancel', 'owner'], // after assignment cancel needs a request
    ];
    for (const [from, event, role] of illegal) {
      expect(canTransition(TaskMachine, from, event, role), `${from} ${event} ${role}`).toBe(false);
    }
  });

  it('Offer: withdraw only while pending; expired offers can be extended', () => {
    expect(canTransition(OfferMachine, 'PENDING', 'withdraw', 'tasker')).toBe(true);
    expect(canTransition(OfferMachine, 'ACCEPTED', 'withdraw', 'tasker')).toBe(false);
    expect(canTransition(OfferMachine, 'EXPIRED', 'extend', 'tasker')).toBe(true);
    expect(canTransition(OfferMachine, 'EXPIRED', 'accept', 'owner')).toBe(false);
    expect(canTransition(OfferMachine, 'EXPIRED', 'not_selected', 'system')).toBe(true);
  });

  it('every machine has unique (from, event) pairs and only known statuses', () => {
    for (const m of ALL_MACHINES) {
      const seen = new Set<string>();
      for (const r of m.rules) {
        for (const from of r.from ?? [null]) {
          const key = `${from}|${r.event}`;
          expect(seen.has(key), `${m.name}: duplicate ${key}`).toBe(false);
          seen.add(key);
          expect(findRule(m, from, r.event)).toBe(r);
        }
      }
    }
  });
});

// ───────────── DB: every allowed transition, through the real engine ─────────────
describeDb('§16 transitions against the database', () => {
  let db: DB;
  let owner: string;
  let tasker: string;
  let admin: string;

  beforeAll(async () => {
    db = openTestDb();
    await resetDb(db);
    owner = await makeUser(db, 'Owner');
    tasker = await makeUser(db, 'Tasker');
    admin = await makeUser(db, 'Admin');
  });
  afterAll(() => db.destroy());

  /** Insert a row of `machine` at `status`; return its id and the user ids that play each role. */
  async function rowAt(m: Machine, status: string): Promise<{ id: string; user: string }> {
    const anyStatus = status as never;
    switch (m.table) {
      case 'tasks':
        return {
          id: await makeTask(db, {
            ownerId: owner,
            taskerId: tasker,
            status,
            disputedFrom: status === 'DISPUTED' ? 'COMPLETED' : undefined,
          }),
          user: owner,
        };
      case 'offers': {
        const taskId = await makeTask(db, { ownerId: owner, status: 'OPEN' });
        const r = await db
          .insertInto('offers')
          .values({
            task_id: taskId,
            tasker_id: tasker,
            amount: rupees(2000),
            message: 'I can do it',
            status: anyStatus,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        return { id: r.id, user: tasker };
      }
      case 'payment_holds': {
        const taskId = await makeTask(db, { ownerId: owner, taskerId: tasker, status: 'ASSIGNED' });
        await db
          .insertInto('payment_holds')
          .values({ task_id: taskId, amount: rupees(2500), status: anyStatus })
          .execute();
        return { id: taskId, user: owner };
      }
      case 'cancellation_requests': {
        const taskId = await makeTask(db, { ownerId: owner, taskerId: tasker, status: 'ASSIGNED' });
        const r = await db
          .insertInto('cancellation_requests')
          .values({
            task_id: taskId,
            requested_by: owner,
            reason_code: 'customer_no_longer_needs',
            responsible: 'customer',
            status: anyStatus,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        return { id: r.id, user: owner };
      }
      case 'price_change_requests': {
        const taskId = await makeTask(db, { ownerId: owner, taskerId: tasker, status: 'ASSIGNED' });
        const r = await db
          .insertInto('price_change_requests')
          .values({
            task_id: taskId,
            requested_by: owner,
            requested_by_role: 'customer',
            amount_add: rupees(500),
            reason: 'Extra pipe',
            status: anyStatus,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        return { id: r.id, user: owner };
      }
      case 'reschedule_requests': {
        const taskId = await makeTask(db, { ownerId: owner, taskerId: tasker, status: 'ASSIGNED' });
        const r = await db
          .insertInto('reschedule_requests')
          .values({
            task_id: taskId,
            requested_by: owner,
            new_date: '2026-12-05',
            status: anyStatus,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        return { id: r.id, user: owner };
      }
      case 'disputes': {
        const taskId = await makeTask(db, {
          ownerId: owner,
          taskerId: tasker,
          status: 'DISPUTED',
          disputedFrom: 'ASSIGNED',
        });
        const r = await db
          .insertInto('disputes')
          .values({
            task_id: taskId,
            opened_by: owner,
            forms_due_at: new Date(Date.now() + 72 * 3600e3),
            status: anyStatus,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        return { id: r.id, user: owner };
      }
      case 'reviews': {
        const taskId = await makeTask(db, { ownerId: owner, taskerId: tasker, status: 'CLOSED' });
        const r = await db
          .insertInto('reviews')
          .values({
            task_id: taskId,
            reviewer_id: owner,
            reviewee_id: tasker,
            reviewee_role: 'tasker',
            stars: 5,
            status: anyStatus,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        return { id: r.id, user: owner };
      }
      case 'verifications': {
        const r = await db
          .insertInto('verifications')
          .values({ user_id: tasker, type: 'id', status: anyStatus, details: '{}' })
          .returning('id')
          .executeTakeFirstOrThrow();
        return { id: r.id, user: tasker };
      }
      case 'users': {
        const id = await makeUser(db, 'Account');
        await db.updateTable('users').set({ status: anyStatus }).where('id', '=', id).execute();
        return { id, user: id };
      }
      case 'rebooking_requests': {
        const r = await db
          .insertInto('rebooking_requests')
          .values({ customer_id: owner, tasker_id: tasker, status: anyStatus })
          .returning('id')
          .executeTakeFirstOrThrow();
        return { id: r.id, user: owner };
      }
      case 'payments': {
        const r = await db
          .insertInto('payments')
          .values({
            payer_id: owner,
            purpose: 'task',
            amount: rupees(2649),
            idempotency_key: randomUUID(),
            status: anyStatus,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        return { id: r.id, user: owner };
      }
      case 'payouts': {
        const r = await db
          .insertInto('payouts')
          .values({ tasker_id: tasker, amount: rupees(2250), status: anyStatus })
          .returning('id')
          .executeTakeFirstOrThrow();
        return { id: r.id, user: tasker };
      }
      case 'moderation_flags': {
        const r = await db
          .insertInto('moderation_flags')
          .values({
            target_type: 'user',
            target_id: owner,
            rule: 'pk_mobile',
            excerpt: '[hidden]',
            status: anyStatus,
          } as never)
          .returning('id')
          .executeTakeFirstOrThrow();
        return { id: r.id, user: owner };
      }
      case 'reports': {
        const r = await db
          .insertInto('reports')
          .values({
            reporter_id: owner,
            target_type: 'user',
            target_id: tasker,
            reason: 'spam',
            status: anyStatus,
          } as never)
          .returning('id')
          .executeTakeFirstOrThrow();
        return { id: r.id, user: owner };
      }
      case 'refunds': {
        const r = await db
          .insertInto('refunds')
          .values({
            user_id: owner,
            amount: rupees(500),
            destination: 'credit',
            status: anyStatus,
          } as never)
          .returning('id')
          .executeTakeFirstOrThrow();
        return { id: r.id, user: owner };
      }
      case 'support_tickets': {
        const r = await db
          .insertInto('support_tickets')
          .values({ subject: 'Test', body: 'Test ticket', status: anyStatus } as never)
          .returning('id')
          .executeTakeFirstOrThrow();
        return { id: r.id, user: owner };
      }
      default:
        throw new Error(`no fixture for ${m.table}`);
    }
  }

  function actorFor(m: Machine, role: ActorRole, rowUser: string): Actor {
    switch (role) {
      case 'owner':
        return { id: owner, role };
      case 'tasker':
        return { id: tasker, role };
      case 'requester':
        return { id: owner, role };
      case 'other_party':
        return { id: tasker, role };
      case 'user':
        return { id: m.table === 'reviews' ? owner : rowUser, role };
      case 'admin':
        return { id: admin, role };
      case 'system':
        return { id: null, role };
    }
  }

  for (const m of ALL_MACHINES) {
    for (const rule of m.rules) {
      if (rule.from === null) continue;
      for (const from of rule.from) {
        const role = rule.roles[0]!;
        it(`${m.name}: ${from} --${rule.event}--> (${role})`, async () => {
          const { id, user } = await rowAt(m, from);
          const actor = actorFor(m, role, user);
          const row = await db
            .transaction()
            .execute((trx) => transition<Record<string, unknown>>(trx, m, id, rule.event, actor));
          const expected = typeof rule.to === 'function' ? 'COMPLETED' : rule.to;
          expect(row.status).toBe(expected);

          const log =
            m.log === 'task'
              ? await db
                  .selectFrom('task_events')
                  .selectAll()
                  .where('task_id', '=', id)
                  .orderBy('id', 'desc')
                  .executeTakeFirst()
              : await db
                  .selectFrom('entity_events')
                  .selectAll()
                  .where('entity_id', '=', id)
                  .where('entity_type', '=', m.name)
                  .orderBy('id', 'desc')
                  .executeTakeFirst();
          expect(log).toMatchObject({
            event: rule.event,
            from_status: from,
            to_status: expected,
            actor_role: role,
          });
        });
      }
    }
  }

  it('creation rules insert the initial status and log it', async () => {
    await db.transaction().execute(async (trx) => {
      const task = await createTask(
        trx,
        { owner_id: owner, title: 'Assemble a wardrobe', budget: rupees(3000) },
        { id: owner, role: 'owner' },
      );
      expect(task.status).toBe('DRAFT');
      const posted = await transitionTask(
        trx,
        task.id,
        'post',
        { id: owner, role: 'owner' },
        { set: { is_online: true } },
      );
      expect(posted.status).toBe('OPEN');
      expect(posted.posted_at).toBeInstanceOf(Date);
      const offer = await createOffer(
        trx,
        { task_id: task.id, tasker_id: tasker, amount: rupees(2800), message: 'Can do it today' },
        { id: tasker, role: 'tasker' },
      );
      expect(offer.status).toBe('PENDING');
      const hold = await createHold(trx, task.id, rupees(2800), { id: null, role: 'system' });
      expect(hold.status).toBe('PENDING');
      expect(
        (await transitionHold(trx, task.id, 'provider_confirms', { id: null, role: 'system' }))
          .status,
      ).toBe('HELD');
      const events = await trx
        .selectFrom('task_events')
        .select(['event', 'from_status', 'to_status'])
        .where('task_id', '=', task.id)
        .orderBy('id')
        .execute();
      expect(events).toEqual([
        { event: 'create', from_status: null, to_status: 'DRAFT' },
        { event: 'post', from_status: 'DRAFT', to_status: 'OPEN' },
      ]);
    });
  });

  it('open_dispute remembers the previous status and lapse restores it', async () => {
    const id = await makeTask(db, { ownerId: owner, taskerId: tasker, status: 'ASSIGNED' });
    await db.transaction().execute(async (trx) => {
      const disputed = await transitionTask(trx, id, 'open_dispute', {
        id: tasker,
        role: 'tasker',
      });
      expect(disputed).toMatchObject({ status: 'DISPUTED', disputed_from_status: 'ASSIGNED' });
      const lapsed = await transitionTask(trx, id, 'lapse', { id: null, role: 'system' });
      expect(lapsed).toMatchObject({ status: 'ASSIGNED', disputed_from_status: null });
    });
  });

  async function expectDomainError(p: Promise<unknown>, code: string) {
    await expect(p).rejects.toBeInstanceOf(DomainError);
    await p.catch((e: DomainError) => expect(e.code).toBe(code));
  }

  it('illegal transitions throw ILLEGAL_TRANSITION and change nothing', async () => {
    const id = await makeTask(db, { ownerId: owner, taskerId: tasker, status: 'ASSIGNED' });
    await expectDomainError(
      db
        .transaction()
        .execute((trx) => transitionTask(trx, id, 'release', { id: owner, role: 'owner' })),
      'ILLEGAL_TRANSITION',
    );
    const row = await db
      .selectFrom('tasks')
      .select('status')
      .where('id', '=', id)
      .executeTakeFirstOrThrow();
    expect(row.status).toBe('ASSIGNED');
    const events = await db
      .selectFrom('task_events')
      .select('id')
      .where('task_id', '=', id)
      .execute();
    expect(events).toHaveLength(0);
  });

  it('the wrong person is FORBIDDEN even with the right role name', async () => {
    const stranger = await makeUser(db, 'Stranger');
    const id = await makeTask(db, { ownerId: owner, taskerId: tasker, status: 'COMPLETED' });
    await expectDomainError(
      db
        .transaction()
        .execute((trx) => transitionTask(trx, id, 'release', { id: stranger, role: 'owner' })),
      'FORBIDDEN',
    );
    await expectDomainError(
      db
        .transaction()
        .execute((trx) => transitionTask(trx, id, 'release', { id: tasker, role: 'tasker' })),
      'FORBIDDEN',
    );
  });

  it('a requester cannot accept their own cancellation request', async () => {
    const taskId = await makeTask(db, { ownerId: owner, taskerId: tasker, status: 'ASSIGNED' });
    await expectDomainError(
      db.transaction().execute(async (trx) => {
        const req = (await createCancellation(
          trx,
          {
            task_id: taskId,
            requested_by: owner,
            reason_code: 'customer_no_longer_needs',
            responsible: 'customer',
          },
          { id: owner, role: 'requester' },
        )) as { id: string };
        await transition(trx, CancellationMachine, req.id, 'accept', {
          id: owner,
          role: 'other_party',
        });
      }),
      'FORBIDDEN',
    );
  });

  it('passing a status in `set` is refused', async () => {
    const id = await makeTask(db, { ownerId: owner, status: 'OPEN' });
    await expect(
      db
        .transaction()
        .execute((trx) =>
          transitionTask(
            trx,
            id,
            'edit',
            { id: owner, role: 'owner' },
            { set: { status: 'CLOSED' } as never },
          ),
        ),
    ).rejects.toThrow(/Pass the event, not a status/);
  });

  it('offers: a withdrawn offer cannot be withdrawn again', async () => {
    const taskId = await makeTask(db, { ownerId: owner, status: 'OPEN' });
    const offer = await db
      .insertInto('offers')
      .values({ task_id: taskId, tasker_id: tasker, amount: rupees(2000), message: 'hi' })
      .returning('id')
      .executeTakeFirstOrThrow();
    const t = { id: tasker, role: 'tasker' as const };
    await db.transaction().execute((trx) => transitionOffer(trx, offer.id, 'withdraw', t));
    await expectDomainError(
      db.transaction().execute((trx) => transitionOffer(trx, offer.id, 'withdraw', t)),
      'ILLEGAL_TRANSITION',
    );
  });
});
