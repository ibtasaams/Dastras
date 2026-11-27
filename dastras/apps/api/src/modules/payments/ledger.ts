/**
 * Double-entry ledger (§18, CLAUDE.md rule 3).
 *  - Lines are insert-only (DB triggers block UPDATE/DELETE).
 *  - Every entry's lines sum to zero (checked here and again by a deferred DB trigger).
 *  - Every entry has a unique idempotency key; posting the same key twice returns the first entry.
 *  - Balances are always computed from lines. Debit = +, credit = −.
 */
import { sql, type Kysely } from 'kysely';
import { assertPaisa, percentOf, type Paisa } from '@dastras/shared';
import type { Database, LedgerEntry, LedgerLine } from '../../db/types';
import { DomainError } from '../../core/errors';

type Executor = Kysely<Database>;

// ───────────── accounts ─────────────
export const Accounts = {
  cash: 'cash_at_partner',
  held: (taskId: string) => `task:${taskId}:held`,
  feeDeferred: (taskId: string) => `task:${taskId}:fee_deferred`,
  credit: (customerId: string) => `customer:${customerId}:credit`,
  payable: (taskerId: string) => `tasker:${taskerId}:payable`,
  revenueConnection: 'revenue:connection',
  revenueService: 'revenue:service',
  revenueCancellation: 'revenue:cancellation',
  tax: 'tax:payable',
} as const;

export type AccountType = 'asset' | 'liability' | 'income';

export function accountType(code: string): AccountType {
  if (code === Accounts.cash) return 'asset';
  if (code.startsWith('revenue:')) return 'income';
  if (
    code === Accounts.tax ||
    /^task:[0-9a-f-]+:(held|fee_deferred)$/.test(code) ||
    /^customer:[0-9a-f-]+:credit$/.test(code) ||
    /^tasker:[0-9a-f-]+:payable$/.test(code)
  ) {
    return 'liability';
  }
  throw new Error(`Unknown ledger account "${code}"`);
}

// ───────────── entries ─────────────
export interface Line {
  account: string;
  amount: Paisa;
}

export interface EntryDraft {
  key: string;
  kind: string;
  description: string;
  taskId?: string | null;
  /** Set only by reverse(). */
  reverses?: string;
  lines: Line[];
}

export interface PostedEntry {
  entry: LedgerEntry;
  lines: LedgerLine[];
  /** false when the key already existed and the stored entry was returned. */
  created: boolean;
}

/** Validate a draft: integer paisa, at least two non-zero lines, sum exactly zero. */
export function validateDraft(draft: EntryDraft): Line[] {
  const lines = draft.lines.filter((l) => assertPaisa(l.amount, `${draft.kind} line`) !== 0);
  if (lines.length < 2) {
    throw new DomainError(
      'LEDGER_INVALID',
      `Entry ${draft.key} needs at least two non-zero lines`,
      500,
    );
  }
  const sum = lines.reduce((acc, l) => acc + l.amount, 0);
  if (sum !== 0) {
    throw new DomainError(
      'LEDGER_UNBALANCED',
      `Entry ${draft.key} does not sum to zero (${sum})`,
      500,
    );
  }
  for (const l of lines) accountType(l.account);
  return lines;
}

/** ledger.post(): insert an entry with its lines, or return the existing entry for this key. */
export async function post(
  db: Executor,
  draft: EntryDraft,
  createdBy: string | null = null,
): Promise<PostedEntry> {
  const lines = validateDraft(draft);

  const inserted = await db
    .insertInto('ledger_entries')
    .values({
      idempotency_key: draft.key,
      kind: draft.kind,
      description: draft.description,
      task_id: draft.taskId ?? null,
      reverses_entry_id: draft.reverses ?? null,
      created_by: createdBy,
    })
    .onConflict((oc) => oc.column('idempotency_key').doNothing())
    .returningAll()
    .executeTakeFirst();

  if (!inserted) {
    const entry = await db
      .selectFrom('ledger_entries')
      .selectAll()
      .where('idempotency_key', '=', draft.key)
      .executeTakeFirstOrThrow();
    const existing = await db
      .selectFrom('ledger_lines')
      .selectAll()
      .where('entry_id', '=', entry.id)
      .orderBy('id')
      .execute();
    return { entry, lines: existing, created: false };
  }

  const codes = [...new Set(lines.map((l) => l.account))];
  await db
    .insertInto('ledger_accounts')
    .values(codes.map((code) => ({ code, type: accountType(code) })))
    .onConflict((oc) => oc.column('code').doNothing())
    .execute();

  const posted = await db
    .insertInto('ledger_lines')
    .values(
      lines.map((l) => ({ entry_id: inserted.id, account_code: l.account, amount: l.amount })),
    )
    .returningAll()
    .execute();

  return { entry: inserted, lines: posted, created: true };
}

/** Post the exact negation of an entry. Mistakes are fixed this way, never by UPDATE. */
export async function reverse(
  db: Executor,
  entryId: string,
  reason: string,
  createdBy: string | null = null,
): Promise<PostedEntry> {
  const original = await db
    .selectFrom('ledger_entries')
    .selectAll()
    .where('id', '=', entryId)
    .executeTakeFirst();
  if (!original) throw new DomainError('NOT_FOUND', 'Ledger entry not found', 404);
  const lines = await db
    .selectFrom('ledger_lines')
    .selectAll()
    .where('entry_id', '=', entryId)
    .execute();
  return post(
    db,
    {
      key: `reverse:${entryId}`,
      kind: 'reversal',
      description: `Reversal of ${original.idempotency_key}: ${reason}`,
      taskId: original.task_id,
      reverses: entryId,
      lines: lines.map((l) => ({ account: l.account_code, amount: -l.amount })),
    },
    createdBy,
  );
}

// ───────────── balances ─────────────
/** Raw balance (debits − credits). Liabilities/income are naturally negative. */
export async function balance(db: Executor, account: string): Promise<Paisa> {
  const row = await db
    .selectFrom('ledger_lines')
    .select(sql<string>`COALESCE(SUM(amount), 0)`.as('total'))
    .where('account_code', '=', account)
    .executeTakeFirstOrThrow();
  return Number(row.total);
}

/** What the platform owes on a liability account, as a positive number. */
export async function owed(db: Executor, account: string): Promise<Paisa> {
  return 0 - (await balance(db, account)); // 0 - x, not -x: avoids -0 for empty accounts
}

/** Sum of every line ever posted. Must always be 0. */
export async function trialBalance(db: Executor): Promise<Paisa> {
  const row = await db
    .selectFrom('ledger_lines')
    .select(sql<string>`COALESCE(SUM(amount), 0)`.as('total'))
    .executeTakeFirstOrThrow();
  return Number(row.total);
}

/** Entries whose own lines don't sum to zero (should be empty). */
export async function unbalancedEntries(db: Executor): Promise<string[]> {
  const rows = await db
    .selectFrom('ledger_lines')
    .select('entry_id')
    .groupBy('entry_id')
    .having(sql`SUM(amount)`, '<>', 0)
    .execute();
  return rows.map((r) => r.entry_id);
}

/** Sum of balances for all accounts matching a LIKE pattern (e.g. 'task:%:held'). */
export async function balanceLike(db: Executor, pattern: string): Promise<Paisa> {
  const row = await db
    .selectFrom('ledger_lines')
    .select(sql<string>`COALESCE(SUM(amount), 0)`.as('total'))
    .where('account_code', 'like', pattern)
    .executeTakeFirstOrThrow();
  return Number(row.total);
}

// ───────────── §18 entry patterns (pure builders) ─────────────
// Each returns a draft; callers post it inside their business transaction.

/** 1) Accept & pay. Credits are used first; the wallet is charged the rest. */
export function acceptEntry(p: {
  taskId: string;
  customerId: string;
  price: Paisa;
  connectionFee: Paisa;
  creditsUsed: Paisa;
}): EntryDraft {
  const charged = p.price + p.connectionFee - p.creditsUsed;
  if (charged < 0) throw new DomainError('LEDGER_INVALID', 'Credits exceed the total', 500);
  return {
    key: `accept:${p.taskId}`,
    kind: 'accept',
    description: 'Accept offer: Protected Payment held',
    taskId: p.taskId,
    lines: [
      { account: Accounts.cash, amount: charged },
      { account: Accounts.credit(p.customerId), amount: p.creditsUsed },
      { account: Accounts.held(p.taskId), amount: -p.price },
      { account: Accounts.feeDeferred(p.taskId), amount: -p.connectionFee },
    ],
  };
}

/** Service fee at the locked rate, in paisa. */
export function serviceFee(amount: Paisa, rateBps: number): Paisa {
  return percentOf(amount, rateBps);
}

/** 2) Release: held → tasker payable minus service fee; deferred connection fee → revenue. */
export function releaseEntry(p: {
  taskId: string;
  taskerId: string;
  held: Paisa;
  rateBps: number;
  connectionFee: Paisa;
}): EntryDraft {
  const fee = serviceFee(p.held, p.rateBps);
  return {
    key: `release:${p.taskId}`,
    kind: 'release',
    description: 'Release payment to Tasker',
    taskId: p.taskId,
    lines: [
      { account: Accounts.held(p.taskId), amount: p.held },
      { account: Accounts.payable(p.taskerId), amount: -(p.held - fee) },
      { account: Accounts.revenueService, amount: -fee },
      { account: Accounts.feeDeferred(p.taskId), amount: p.connectionFee },
      { account: Accounts.revenueConnection, amount: -p.connectionFee },
    ],
  };
}

/** Release bonus: charged on release and passed to the Tasker in full (no service fee). */
export function bonusEntry(p: { taskId: string; taskerId: string; bonus: Paisa }): EntryDraft {
  return {
    key: `bonus:${p.taskId}`,
    kind: 'bonus',
    description: 'Bonus paid on release',
    taskId: p.taskId,
    lines: [
      { account: Accounts.cash, amount: p.bonus },
      { account: Accounts.payable(p.taskerId), amount: -p.bonus },
    ],
  };
}

/** 3) Payout: tasker payable → out of the partner account. */
export function payoutEntry(p: { payoutId: string; taskerId: string; amount: Paisa }): EntryDraft {
  return {
    key: `payout:${p.payoutId}`,
    kind: 'payout',
    description: 'Payout to Tasker',
    lines: [
      { account: Accounts.payable(p.taskerId), amount: p.amount },
      { account: Accounts.cash, amount: -p.amount },
    ],
  };
}

/** Cancel, Customer responsible: price back as credit; connection fee kept as cancellation fee. */
export function cancelCustomerResponsibleEntry(p: {
  taskId: string;
  customerId: string;
  held: Paisa;
  connectionFee: Paisa;
}): EntryDraft {
  return {
    key: `cancel:${p.taskId}`,
    kind: 'cancel_customer',
    description: 'Cancelled (Customer responsible): price refunded as credit',
    taskId: p.taskId,
    lines: [
      { account: Accounts.held(p.taskId), amount: p.held },
      { account: Accounts.credit(p.customerId), amount: -p.held },
      { account: Accounts.feeDeferred(p.taskId), amount: p.connectionFee },
      { account: Accounts.revenueCancellation, amount: -p.connectionFee },
    ],
  };
}

/** Cancel, Tasker responsible: full refund incl. fee; Tasker charged a fee = connection fee. */
export function cancelTaskerResponsibleEntry(p: {
  taskId: string;
  customerId: string;
  taskerId: string;
  held: Paisa;
  connectionFee: Paisa;
}): EntryDraft {
  return {
    key: `cancel:${p.taskId}`,
    kind: 'cancel_tasker',
    description: 'Cancelled (Tasker responsible): full refund; Tasker cancellation fee',
    taskId: p.taskId,
    lines: [
      { account: Accounts.held(p.taskId), amount: p.held },
      { account: Accounts.feeDeferred(p.taskId), amount: p.connectionFee },
      { account: Accounts.credit(p.customerId), amount: -(p.held + p.connectionFee) },
      { account: Accounts.payable(p.taskerId), amount: p.connectionFee },
      { account: Accounts.revenueCancellation, amount: -p.connectionFee },
    ],
  };
}

/** Cancel, nobody responsible (unsafe/illegal): full refund, no fees. */
export function cancelNobodyEntry(p: {
  taskId: string;
  customerId: string;
  held: Paisa;
  connectionFee: Paisa;
}): EntryDraft {
  return {
    key: `cancel:${p.taskId}`,
    kind: 'cancel_nobody',
    description: 'Cancelled (extenuating circumstances): full refund, no fees',
    taskId: p.taskId,
    lines: [
      { account: Accounts.held(p.taskId), amount: p.held },
      { account: Accounts.feeDeferred(p.taskId), amount: p.connectionFee },
      { account: Accounts.credit(p.customerId), amount: -(p.held + p.connectionFee) },
    ],
  };
}

/**
 * Dispute split. toTasker + refund must equal the held amount. Service fee only on the Tasker
 * part at the locked rate. Connection fee is earned when the Tasker receives anything; on a
 * full refund it is refunded too.
 */
export function disputeSplitEntry(p: {
  taskId: string;
  customerId: string;
  taskerId: string;
  held: Paisa;
  toTasker: Paisa;
  refund: Paisa;
  rateBps: number;
  connectionFee: Paisa;
}): EntryDraft {
  if (p.toTasker < 0 || p.refund < 0 || p.toTasker + p.refund !== p.held) {
    throw new DomainError(
      'SPLIT_MISMATCH',
      'Amount to the Tasker plus the refund must equal the held amount',
      422,
    );
  }
  const fee = serviceFee(p.toTasker, p.rateBps);
  const feeTo = p.toTasker > 0 ? Accounts.revenueConnection : Accounts.credit(p.customerId);
  return {
    key: `dispute:${p.taskId}`,
    kind: 'dispute_split',
    description: `Dispute decision: Tasker ${p.toTasker}, refund ${p.refund}`,
    taskId: p.taskId,
    lines: [
      { account: Accounts.held(p.taskId), amount: p.held },
      { account: Accounts.payable(p.taskerId), amount: -(p.toTasker - fee) },
      { account: Accounts.revenueService, amount: -fee },
      { account: Accounts.credit(p.customerId), amount: -p.refund },
      { account: Accounts.feeDeferred(p.taskId), amount: p.connectionFee },
      { account: feeTo, amount: -p.connectionFee },
    ],
  };
}

/** Price increase paid: added to the hold. Service fee is taken at release at the locked rate. */
export function priceIncreaseEntry(p: {
  requestId: string;
  taskId: string;
  customerId: string;
  amount: Paisa;
  creditsUsed?: Paisa;
}): EntryDraft {
  const credits = p.creditsUsed ?? 0;
  return {
    key: `price-increase:${p.requestId}`,
    kind: 'price_increase',
    description: 'Price increase added to the Protected Payment',
    taskId: p.taskId,
    lines: [
      { account: Accounts.cash, amount: p.amount - credits },
      { account: Accounts.credit(p.customerId), amount: credits },
      { account: Accounts.held(p.taskId), amount: -p.amount },
    ],
  };
}
