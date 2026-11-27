/**
 * MockWallet: the demo stand-in for a licensed payment partner (PaymentAdapter, §22).
 *
 * Bound to the caller's DB executor, so a charge made inside the accept transaction is rolled
 * back with it (a real partner would use authorise-then-capture instead). Balances are computed
 * from mock_wallet_txns; every call is idempotent on its key.
 */
import { sql, type Kysely } from 'kysely';
import { assertPaisa, formatRs, type Paisa } from '@dastras/shared';
import type { Database } from '../../db/types';
import type { ChargeResult, PaymentAdapter, PayoutResult } from '../../adapters/payment';

type Executor = Kysely<Database>;

export const MOCK_WALLET_START_BALANCE: Paisa = 100_000 * 100; // Rs 100,000 for seed users

export class MockWallet implements PaymentAdapter {
  constructor(private readonly db: Executor) {}

  /** Serialise wallet operations per user within the current transaction. */
  private async lock(userId: string): Promise<void> {
    await sql`SELECT pg_advisory_xact_lock(hashtext(${'wallet:' + userId}))`.execute(this.db);
  }

  private async existing(idemKey: string) {
    return this.db
      .selectFrom('mock_wallet_txns')
      .selectAll()
      .where('idempotency_key', '=', idemKey)
      .executeTakeFirst();
  }

  async balance(userId: string): Promise<Paisa> {
    const row = await this.db
      .selectFrom('mock_wallet_txns')
      .select(sql<string>`COALESCE(SUM(amount), 0)`.as('total'))
      .where('user_id', '=', userId)
      .executeTakeFirstOrThrow();
    return Number(row.total);
  }

  async fund(userId: string, amount: Paisa, idemKey: string): Promise<ChargeResult> {
    assertPaisa(amount);
    await this.db
      .insertInto('mock_wallet_txns')
      .values({ user_id: userId, kind: 'fund', amount, idempotency_key: idemKey })
      .onConflict((oc) => oc.column('idempotency_key').doNothing())
      .execute();
    return { ok: true, providerRef: `mock:${idemKey}` };
  }

  async charge(payerId: string, amount: Paisa, idemKey: string): Promise<ChargeResult> {
    assertPaisa(amount);
    if (amount < 0) throw new RangeError('charge amount must be >= 0');
    if (amount === 0) return { ok: true, providerRef: null };
    await this.lock(payerId);
    const prior = await this.existing(idemKey);
    if (prior) return { ok: true, providerRef: `mock:${prior.id}` };
    const available = await this.balance(payerId);
    if (available < amount) {
      return {
        ok: false,
        providerRef: null,
        failureCode: 'INSUFFICIENT_FUNDS',
        failureMessage: `Your Dastras Wallet (demo) has ${formatRs(available)}; ${formatRs(amount)} is needed.`,
      };
    }
    const txn = await this.db
      .insertInto('mock_wallet_txns')
      .values({ user_id: payerId, kind: 'charge', amount: -amount, idempotency_key: idemKey })
      .returning('id')
      .executeTakeFirstOrThrow();
    return { ok: true, providerRef: `mock:${txn.id}` };
  }

  async refund(payerId: string, amount: Paisa, idemKey: string): Promise<ChargeResult> {
    assertPaisa(amount);
    await this.lock(payerId);
    const prior = await this.existing(idemKey);
    if (prior) return { ok: true, providerRef: `mock:${prior.id}` };
    const txn = await this.db
      .insertInto('mock_wallet_txns')
      .values({ user_id: payerId, kind: 'refund', amount, idempotency_key: idemKey })
      .returning('id')
      .executeTakeFirstOrThrow();
    return { ok: true, providerRef: `mock:${txn.id}` };
  }

  async payout(taskerId: string, amount: Paisa, idemKey: string): Promise<PayoutResult> {
    assertPaisa(amount);
    await this.lock(taskerId);
    const prior = await this.existing(idemKey);
    if (prior) return { ok: true, providerRef: `mock:${prior.id}` };
    const txn = await this.db
      .insertInto('mock_wallet_txns')
      .values({ user_id: taskerId, kind: 'payout', amount, idempotency_key: idemKey })
      .returning('id')
      .executeTakeFirstOrThrow();
    return { ok: true, providerRef: `mock:${txn.id}` };
  }
}
