import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rupees } from '@dastras/shared';
import {
  Accounts,
  acceptEntry,
  balance,
  bonusEntry,
  cancelCustomerResponsibleEntry,
  cancelNobodyEntry,
  cancelTaskerResponsibleEntry,
  disputeSplitEntry,
  owed,
  payoutEntry,
  post,
  priceIncreaseEntry,
  releaseEntry,
  reverse,
  trialBalance,
  unbalancedEntries,
  validateDraft,
  type EntryDraft,
} from '../src/modules/payments/ledger';
import { DomainError } from '../src/core/errors';
import type { DB } from '../src/db/client';
import { describeDb, openTestDb, resetDb } from './helpers/db';
import { makeTask, makeUser } from './helpers/fixtures';

const T = '11111111-1111-4111-8111-111111111111';
const C = '22222222-2222-4222-8222-222222222222';
const K = '33333333-3333-4333-8333-333333333333';
const sum = (d: EntryDraft) => d.lines.reduce((a, l) => a + l.amount, 0);

// ───────────── pure: every §18 pattern balances ─────────────
describe('§18 entry patterns', () => {
  const patterns: [string, EntryDraft][] = [
    [
      'accept',
      acceptEntry({
        taskId: T,
        customerId: C,
        price: rupees(3000),
        connectionFee: rupees(149),
        creditsUsed: 0,
      }),
    ],
    [
      'accept with credits',
      acceptEntry({
        taskId: T,
        customerId: C,
        price: rupees(3000),
        connectionFee: rupees(149),
        creditsUsed: rupees(500),
      }),
    ],
    [
      'release',
      releaseEntry({
        taskId: T,
        taskerId: K,
        held: rupees(3000),
        rateBps: 1000,
        connectionFee: rupees(149),
      }),
    ],
    ['bonus', bonusEntry({ taskId: T, taskerId: K, bonus: rupees(200) })],
    ['payout', payoutEntry({ payoutId: T, taskerId: K, amount: rupees(2700) })],
    [
      'cancel customer',
      cancelCustomerResponsibleEntry({
        taskId: T,
        customerId: C,
        held: rupees(3000),
        connectionFee: rupees(149),
      }),
    ],
    [
      'cancel tasker',
      cancelTaskerResponsibleEntry({
        taskId: T,
        customerId: C,
        taskerId: K,
        held: rupees(3000),
        connectionFee: rupees(149),
      }),
    ],
    [
      'cancel nobody',
      cancelNobodyEntry({
        taskId: T,
        customerId: C,
        held: rupees(3000),
        connectionFee: rupees(149),
      }),
    ],
    [
      'dispute split',
      disputeSplitEntry({
        taskId: T,
        customerId: C,
        taskerId: K,
        held: rupees(3000),
        toTasker: rupees(2000),
        refund: rupees(1000),
        rateBps: 1000,
        connectionFee: rupees(149),
      }),
    ],
    [
      'dispute full refund',
      disputeSplitEntry({
        taskId: T,
        customerId: C,
        taskerId: K,
        held: rupees(3000),
        toTasker: 0,
        refund: rupees(3000),
        rateBps: 1000,
        connectionFee: rupees(149),
      }),
    ],
    [
      'dispute full payout',
      disputeSplitEntry({
        taskId: T,
        customerId: C,
        taskerId: K,
        held: rupees(3000),
        toTasker: rupees(3000),
        refund: 0,
        rateBps: 1000,
        connectionFee: rupees(149),
      }),
    ],
    [
      'price increase',
      priceIncreaseEntry({ requestId: K, taskId: T, customerId: C, amount: rupees(500) }),
    ],
  ];
  for (const [name, draft] of patterns) {
    it(`${name} sums to zero`, () => {
      expect(sum(draft)).toBe(0);
      expect(() => validateDraft(draft)).not.toThrow();
    });
  }

  it('matches the §18 worked example (Rs 3,000, Rs 149 fee, 10%)', () => {
    const lines = (d: EntryDraft) =>
      Object.fromEntries(d.lines.filter((l) => l.amount !== 0).map((l) => [l.account, l.amount]));
    expect(
      lines(
        acceptEntry({
          taskId: T,
          customerId: C,
          price: rupees(3000),
          connectionFee: rupees(149),
          creditsUsed: 0,
        }),
      ),
    ).toEqual({
      [Accounts.cash]: rupees(3149),
      [Accounts.held(T)]: -rupees(3000),
      [Accounts.feeDeferred(T)]: -rupees(149),
    });
    expect(
      lines(
        releaseEntry({
          taskId: T,
          taskerId: K,
          held: rupees(3000),
          rateBps: 1000,
          connectionFee: rupees(149),
        }),
      ),
    ).toEqual({
      [Accounts.held(T)]: rupees(3000),
      [Accounts.payable(K)]: -rupees(2700),
      [Accounts.revenueService]: -rupees(300),
      [Accounts.feeDeferred(T)]: rupees(149),
      [Accounts.revenueConnection]: -rupees(149),
    });
    expect(
      lines(
        disputeSplitEntry({
          taskId: T,
          customerId: C,
          taskerId: K,
          held: rupees(3000),
          toTasker: rupees(2000),
          refund: rupees(1000),
          rateBps: 1000,
          connectionFee: rupees(149),
        }),
      ),
    ).toEqual({
      [Accounts.held(T)]: rupees(3000),
      [Accounts.payable(K)]: -rupees(1800),
      [Accounts.revenueService]: -rupees(200),
      [Accounts.credit(C)]: -rupees(1000),
      [Accounts.feeDeferred(T)]: rupees(149),
      [Accounts.revenueConnection]: -rupees(149),
    });
  });

  it('rejects unbalanced, fractional or one-line entries', () => {
    expect(() =>
      validateDraft({
        key: 'x',
        kind: 'x',
        description: 'x',
        lines: [
          { account: Accounts.cash, amount: 100 },
          { account: Accounts.revenueService, amount: -99 },
        ],
      }),
    ).toThrow(DomainError);
    expect(() =>
      validateDraft({
        key: 'x',
        kind: 'x',
        description: 'x',
        lines: [
          { account: Accounts.cash, amount: 0.5 },
          { account: Accounts.revenueService, amount: -0.5 },
        ],
      }),
    ).toThrow();
    expect(() =>
      validateDraft({
        key: 'x',
        kind: 'x',
        description: 'x',
        lines: [{ account: Accounts.cash, amount: 0 }],
      }),
    ).toThrow();
    expect(() =>
      validateDraft({
        key: 'x',
        kind: 'x',
        description: 'x',
        lines: [
          { account: 'made:up', amount: 1 },
          { account: Accounts.cash, amount: -1 },
        ],
      }),
    ).toThrow(/Unknown ledger account/);
  });

  it('a dispute split must add up to the held amount', () => {
    expect(() =>
      disputeSplitEntry({
        taskId: T,
        customerId: C,
        taskerId: K,
        held: rupees(3000),
        toTasker: rupees(2000),
        refund: rupees(500),
        rateBps: 1000,
        connectionFee: rupees(149),
      }),
    ).toThrow(/must equal the held amount/);
  });
});

// ───────────── DB: posting, idempotency, insert-only, property test ─────────────
describeDb('ledger against the database', () => {
  let db: DB;
  let customer: string;
  let taskerId: string;

  beforeAll(async () => {
    db = openTestDb();
    await resetDb(db);
    customer = await makeUser(db, 'Cust');
    taskerId = await makeUser(db, 'Tasker');
  });
  afterAll(() => db.destroy());

  it('posts an entry and computes balances from lines', async () => {
    const taskId = await makeTask(db, { ownerId: customer, status: 'ASSIGNED', taskerId });
    const res = await db
      .transaction()
      .execute((trx) =>
        post(
          trx,
          acceptEntry({
            taskId,
            customerId: customer,
            price: rupees(3000),
            connectionFee: rupees(149),
            creditsUsed: 0,
          }),
        ),
      );
    expect(res.created).toBe(true);
    expect(await owed(db, Accounts.held(taskId))).toBe(rupees(3000));
    expect(await owed(db, Accounts.feeDeferred(taskId))).toBe(rupees(149));
  });

  it('a repeated idempotency key does not double-post', async () => {
    const taskId = await makeTask(db, { ownerId: customer, status: 'ASSIGNED', taskerId });
    const draft = acceptEntry({
      taskId,
      customerId: customer,
      price: rupees(1000),
      connectionFee: rupees(99),
      creditsUsed: 0,
    });
    const first = await db.transaction().execute((trx) => post(trx, draft));
    const second = await db.transaction().execute((trx) => post(trx, draft));
    expect(second.created).toBe(false);
    expect(second.entry.id).toBe(first.entry.id);
    const lines = await db
      .selectFrom('ledger_lines')
      .select('id')
      .where('entry_id', '=', first.entry.id)
      .execute();
    expect(lines).toHaveLength(3);
    expect(await owed(db, Accounts.held(taskId))).toBe(rupees(1000));
  });

  it('concurrent posts with the same key create exactly one entry', async () => {
    const taskId = await makeTask(db, { ownerId: customer, status: 'ASSIGNED', taskerId });
    const draft = acceptEntry({
      taskId,
      customerId: customer,
      price: rupees(1200),
      connectionFee: rupees(99),
      creditsUsed: 0,
    });
    const results = await Promise.all(
      Array.from({ length: 6 }, () => db.transaction().execute((trx) => post(trx, draft))),
    );
    expect(new Set(results.map((r) => r.entry.id)).size).toBe(1);
    expect(results.filter((r) => r.created)).toHaveLength(1);
    expect(await owed(db, Accounts.held(taskId))).toBe(rupees(1200));
  });

  it('is insert-only: UPDATE and DELETE are refused by the database', async () => {
    const line = await db.selectFrom('ledger_lines').select('id').executeTakeFirstOrThrow();
    await expect(
      db.updateTable('ledger_lines').set({ amount: 1 }).where('id', '=', line.id).execute(),
    ).rejects.toThrow(/insert-only/);
    await expect(db.deleteFrom('ledger_lines').where('id', '=', line.id).execute()).rejects.toThrow(
      /insert-only/,
    );
    await expect(db.deleteFrom('ledger_entries').execute()).rejects.toThrow(/insert-only/);
  });

  it('the database itself refuses an unbalanced entry at commit', async () => {
    await expect(
      db.transaction().execute(async (trx) => {
        const e = await trx
          .insertInto('ledger_entries')
          .values({ idempotency_key: 'bad:1', kind: 'test', description: 'bad' })
          .returning('id')
          .executeTakeFirstOrThrow();
        await trx
          .insertInto('ledger_accounts')
          .values({ code: Accounts.cash, type: 'asset' })
          .onConflict((oc) => oc.doNothing())
          .execute();
        await trx
          .insertInto('ledger_lines')
          .values({ entry_id: e.id, account_code: Accounts.cash, amount: 100 })
          .execute();
      }),
    ).rejects.toThrow(/does not balance/);
  });

  it('reverse() posts the negation and is itself idempotent', async () => {
    const taskId = await makeTask(db, { ownerId: customer, status: 'ASSIGNED', taskerId });
    const { entry } = await db
      .transaction()
      .execute((trx) => post(trx, bonusEntry({ taskId, taskerId, bonus: rupees(300) })));
    const r1 = await db.transaction().execute((trx) => reverse(trx, entry.id, 'test'));
    const r2 = await db.transaction().execute((trx) => reverse(trx, entry.id, 'test'));
    expect(r1.entry.reverses_entry_id).toBe(entry.id);
    expect(r2.created).toBe(false);
    expect(
      await db
        .selectFrom('ledger_lines')
        .select('id')
        .where('account_code', '=', Accounts.payable(taskerId))
        .execute(),
    ).toHaveLength(2);
  });

  it('trial balance is 0 after 50 random operations (property-style)', async () => {
    let seed = 42;
    const rand = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed % n;
    };
    const fees = [rupees(99), rupees(149), rupees(199)];
    for (let i = 0; i < 50; i++) {
      const price = rupees(500 + rand(20_000));
      const fee = fees[rand(3)]!;
      const rate = [700, 800, 900, 1000, 300][rand(5)]!;
      const taskId = await makeTask(db, {
        ownerId: customer,
        taskerId,
        status: 'ASSIGNED',
        price,
        fee,
        rate,
      });
      await db.transaction().execute(async (trx) => {
        await post(
          trx,
          acceptEntry({ taskId, customerId: customer, price, connectionFee: fee, creditsUsed: 0 }),
        );
        const increase = rand(3) === 0 ? rupees(100 + rand(2000)) : 0;
        if (increase)
          await post(
            trx,
            priceIncreaseEntry({
              requestId: crypto.randomUUID(),
              taskId,
              customerId: customer,
              amount: increase,
            }),
          );
        const held = price + increase;
        switch (rand(6)) {
          case 0:
            await post(
              trx,
              releaseEntry({ taskId, taskerId, held, rateBps: rate, connectionFee: fee }),
            );
            break;
          case 1:
            await post(
              trx,
              cancelCustomerResponsibleEntry({
                taskId,
                customerId: customer,
                held,
                connectionFee: fee,
              }),
            );
            break;
          case 2:
            await post(
              trx,
              cancelTaskerResponsibleEntry({
                taskId,
                customerId: customer,
                taskerId,
                held,
                connectionFee: fee,
              }),
            );
            break;
          case 3:
            await post(
              trx,
              cancelNobodyEntry({ taskId, customerId: customer, held, connectionFee: fee }),
            );
            break;
          case 4: {
            const toTasker = rand(2) ? Math.floor(held / 200) * 100 : 0;
            await post(
              trx,
              disputeSplitEntry({
                taskId,
                customerId: customer,
                taskerId,
                held,
                toTasker,
                refund: held - toTasker,
                rateBps: rate,
                connectionFee: fee,
              }),
            );
            break;
          }
          default:
            await post(
              trx,
              releaseEntry({ taskId, taskerId, held, rateBps: rate, connectionFee: fee }),
            );
            await post(trx, bonusEntry({ taskId, taskerId, bonus: rupees(50 + rand(500)) }));
        }
        // every task's hold and deferred fee is fully settled
        expect(await balance(trx, Accounts.held(taskId))).toBe(0);
        expect(await balance(trx, Accounts.feeDeferred(taskId))).toBe(0);
      });
    }
    expect(await trialBalance(db)).toBe(0);
    expect(await unbalancedEntries(db)).toEqual([]);
  }, 300_000);
});
