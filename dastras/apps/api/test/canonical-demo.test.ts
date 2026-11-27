/**
 * The canonical demo numbers (CLAUDE.md): a Rs 2,500 task → customer pays Rs 2,649 →
 * Tasker gets Rs 2,250 → Dastras earns Rs 399 → ledger sums to zero.
 * Built from the Phase 1 primitives only; Phase 5 repeats it through HTTP.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { rupees } from '@dastras/shared';
import {
  createHold,
  createOffer,
  createTask,
  transitionHold,
  transitionOffer,
  transitionTask,
  SYSTEM,
} from '../src/core/state';
import {
  Accounts,
  acceptEntry,
  owed,
  payoutEntry,
  post,
  releaseEntry,
  trialBalance,
} from '../src/modules/payments/ledger';
import { connectionFeeFor, loadFeeRules, serviceRate } from '../src/modules/payments/fees';
import { MOCK_WALLET_START_BALANCE, MockWallet } from '../src/modules/payments/mock-wallet';
import type { DB } from '../src/db/client';
import { describeDb, openTestDb, resetDb } from './helpers/db';

describeDb('canonical demo: Rs 2,500 tap repair', () => {
  let db: DB;
  let ayesha: string;
  let bilal: string;

  beforeAll(async () => {
    db = openTestDb();
    const { users } = await resetDb(db);
    ayesha = users.get('ayesha')!;
    bilal = users.get('bilal')!;
  });
  afterAll(() => db.destroy());

  it('accept → release → payout gives the exact numbers and a zero trial balance', async () => {
    const owner = { id: ayesha, role: 'owner' as const };
    const taskId = await db.transaction().execute(async (trx) => {
      const task = await createTask(
        trx,
        {
          owner_id: ayesha,
          title: 'Fix leaking kitchen tap',
          budget: rupees(2500),
          is_online: true,
        },
        owner,
      );
      await transitionTask(trx, task.id, 'post', owner);
      return task.id;
    });
    const offerId = await db.transaction().execute(async (trx) => {
      const offer = await createOffer(
        trx,
        { task_id: taskId, tasker_id: bilal, amount: rupees(2500), message: 'I can fix it today.' },
        { id: bilal, role: 'tasker' },
      );
      return offer.id;
    });

    // Accept & pay (the Phase 5 transaction, reduced to its money core)
    await db.transaction().execute(async (trx) => {
      const rules = await loadFeeRules(trx);
      const fee = connectionFeeFor(rules, rupees(2500));
      const rate = await serviceRate(trx, rules, bilal, rupees(2500));
      expect(fee).toBe(rupees(149));
      expect(rate.rateBps).toBe(1000);

      const charge = await new MockWallet(trx).charge(
        ayesha,
        rupees(2500) + fee,
        `accept:${taskId}`,
      );
      expect(charge.ok).toBe(true);
      await createHold(trx, taskId, rupees(2500), SYSTEM);
      await post(
        trx,
        acceptEntry({
          taskId,
          customerId: ayesha,
          price: rupees(2500),
          connectionFee: fee,
          creditsUsed: 0,
        }),
      );
      await transitionHold(trx, taskId, 'provider_confirms', SYSTEM);
      await transitionOffer(trx, offerId, 'accept', owner);
      await transitionTask(trx, taskId, 'accept_offer', owner, {
        set: {
          tasker_id: bilal,
          assigned_offer_id: offerId,
          price_current: rupees(2500),
          connection_fee: fee,
          tasker_fee_rate: rate.rateBps,
          fee_rule_version: rules.version,
        },
      });
    });

    expect(await new MockWallet(db).balance(ayesha)).toBe(MOCK_WALLET_START_BALANCE - rupees(2649));
    expect(await owed(db, Accounts.held(taskId))).toBe(rupees(2500));

    // Tasker requests payment, customer releases at the LOCKED rate
    await db
      .transaction()
      .execute((trx) =>
        transitionTask(trx, taskId, 'request_payment', { id: bilal, role: 'tasker' }),
      );
    await db.transaction().execute(async (trx) => {
      const task = await trx
        .selectFrom('tasks')
        .selectAll()
        .where('id', '=', taskId)
        .executeTakeFirstOrThrow();
      await post(
        trx,
        releaseEntry({
          taskId,
          taskerId: bilal,
          held: task.price_current!,
          rateBps: task.tasker_fee_rate!,
          connectionFee: task.connection_fee!,
        }),
      );
      await transitionHold(trx, taskId, 'release', SYSTEM);
      await transitionTask(trx, taskId, 'release', owner);
    });

    expect(await owed(db, Accounts.payable(bilal))).toBe(rupees(2250));
    const revenue =
      (await owed(db, Accounts.revenueService)) + (await owed(db, Accounts.revenueConnection));
    expect(revenue).toBe(rupees(399));
    expect(await trialBalance(db)).toBe(0);

    // Payout empties the payable
    await db
      .transaction()
      .execute((trx) =>
        post(
          trx,
          payoutEntry({ payoutId: crypto.randomUUID(), taskerId: bilal, amount: rupees(2250) }),
        ),
      );
    expect(await owed(db, Accounts.payable(bilal))).toBe(0);
    expect(await trialBalance(db)).toBe(0);

    const task = await db
      .selectFrom('tasks')
      .select(['status', 'tasker_fee_rate', 'connection_fee'])
      .where('id', '=', taskId)
      .executeTakeFirstOrThrow();
    expect(task).toEqual({ status: 'CLOSED', tasker_fee_rate: 1000, connection_fee: rupees(149) });
  });

  it('MockWallet: idempotent charges, insufficient funds, and rollback', async () => {
    const wallet = new MockWallet(db);
    const before = await wallet.balance(ayesha);
    await db.transaction().execute(async (trx) => {
      const w = new MockWallet(trx);
      const a = await w.charge(ayesha, rupees(100), 'test:idem');
      const b = await w.charge(ayesha, rupees(100), 'test:idem');
      expect(a.providerRef).toBe(b.providerRef);
    });
    expect(await wallet.balance(ayesha)).toBe(before - rupees(100));

    const tooMuch = await db
      .transaction()
      .execute((trx) => new MockWallet(trx).charge(ayesha, rupees(10_000_000), 'test:big'));
    expect(tooMuch).toMatchObject({ ok: false, failureCode: 'INSUFFICIENT_FUNDS' });

    await expect(
      db.transaction().execute(async (trx) => {
        await new MockWallet(trx).charge(ayesha, rupees(500), 'test:rollback');
        throw new Error('payment step failed later');
      }),
    ).rejects.toThrow('payment step failed later');
    expect(await wallet.balance(ayesha)).toBe(before - rupees(100));
  });
});
