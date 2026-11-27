/**
 * Generic state-machine engine (§16, CLAUDE.md rule 2).
 *
 * This folder is the ONLY place allowed to write a `status` column. A transition:
 *   1. locks the row (SELECT … FOR UPDATE),
 *   2. finds the rule for (current status, event) and checks the actor's role,
 *   3. updates status + timestamps + any caller-supplied columns,
 *   4. inserts a task_events / entity_events row,
 * all inside the caller's transaction.
 */
/* eslint-disable @typescript-eslint/no-explicit-any -- dynamic table access is contained here */
import type { Transaction } from 'kysely';
import type { Database } from '../../db/types';
import { DomainError } from '../errors';

export type Trx = Transaction<Database>;

export type ActorRole =
  | 'owner' // task owner (Customer)
  | 'tasker' // assigned Tasker, or the Tasker who owns an offer / rebooking
  | 'requester' // whoever created a request (cancellation, price change, reschedule)
  | 'other_party' // the participant who did not create the request
  | 'user' // the user the row belongs to (verification, account)
  | 'admin' // staff; route middleware has already checked the staff role
  | 'system'; // jobs and in-transaction side effects

export interface Actor {
  id: string | null;
  role: ActorRole;
}

export const SYSTEM: Actor = { id: null, role: 'system' };

type Row = Record<string, any>;

export interface Rule {
  /** null = creation (no previous row). */
  from: readonly string[] | null;
  event: string;
  /** Target status, or a function of the locked row (e.g. dispute lapse → previous status). */
  to: string | ((row: Row) => string);
  roles: readonly ActorRole[];
  /** Timestamp columns set to now(). */
  stamp?: readonly string[];
  /** Extra columns derived from the locked row. */
  extra?: (row: Row) => Row;
}

export interface Machine {
  name: string;
  table: keyof Database & string;
  key: string;
  log: 'task' | 'entity';
  rules: readonly Rule[];
  /** Which task this row belongs to (for entity_events.task_id). */
  taskIdOf?: (row: Row) => string | null;
  /** Row-level ownership check for roles that refer to a specific user. */
  authorize?: (row: Row, actor: Actor) => boolean;
}

export interface TransitionOptions {
  /** Extra columns to write in the same UPDATE. Must not contain `status`. */
  set?: Row;
  /** Free-form data stored on the event row. */
  data?: Record<string, unknown>;
}

/** Pure lookup used by the engine and by unit tests. */
export function findRule(machine: Machine, from: string | null, event: string): Rule | undefined {
  return machine.rules.find(
    (r) =>
      r.event === event &&
      (r.from === null ? from === null : from !== null && r.from.includes(from)),
  );
}

export function canTransition(
  machine: Machine,
  from: string | null,
  event: string,
  role: ActorRole,
): boolean {
  const rule = findRule(machine, from, event);
  return !!rule && rule.roles.includes(role);
}

function checkRule(
  machine: Machine,
  from: string | null,
  event: string,
  actor: Actor,
  row?: Row,
): Rule {
  const rule = findRule(machine, from, event);
  if (!rule) {
    throw new DomainError(
      'ILLEGAL_TRANSITION',
      `${machine.name}: cannot "${event}" from ${from ?? 'nothing'}`,
      409,
      { machine: machine.name, from, event },
    );
  }
  if (
    !rule.roles.includes(actor.role) ||
    (row && machine.authorize && !machine.authorize(row, actor))
  ) {
    throw new DomainError('FORBIDDEN', `${machine.name}: you can't "${event}" here`, 403, {
      machine: machine.name,
      event,
      role: actor.role,
    });
  }
  return rule;
}

function stamps(rule: Rule): Row {
  const now = new Date();
  return Object.fromEntries((rule.stamp ?? []).map((col) => [col, now]));
}

function assertNoStatus(set: Row | undefined): void {
  if (set && 'status' in set) {
    throw new Error('Pass the event, not a status: status is decided by the transition table');
  }
}

async function logEvent(
  trx: Trx,
  machine: Machine,
  row: Row,
  event: string,
  from: string | null,
  to: string,
  actor: Actor,
  data: Record<string, unknown> | undefined,
): Promise<void> {
  const common = {
    actor_id: actor.id,
    actor_role: actor.role,
    event,
    from_status: from,
    to_status: to,
    data: JSON.stringify(data ?? {}),
  };
  if (machine.log === 'task') {
    await trx
      .insertInto('task_events')
      .values({ ...common, task_id: row[machine.key] })
      .execute();
  } else {
    await trx
      .insertInto('entity_events')
      .values({
        ...common,
        entity_type: machine.name,
        entity_id: row[machine.key],
        task_id: machine.taskIdOf?.(row) ?? null,
      })
      .execute();
  }
}

/** Apply `event` to the row `id`. Returns the updated row. */
export async function transition<T = Row>(
  trx: Trx,
  machine: Machine,
  id: string,
  event: string,
  actor: Actor,
  opts: TransitionOptions = {},
): Promise<T> {
  assertNoStatus(opts.set);
  const db = trx as any;
  const current: Row | undefined = await db
    .selectFrom(machine.table)
    .selectAll()
    .where(machine.key, '=', id)
    .forUpdate()
    .executeTakeFirst();
  if (!current) throw new DomainError('NOT_FOUND', `${machine.name} not found`, 404);

  const from = current.status as string;
  const rule = checkRule(machine, from, event, actor, current);
  const to = typeof rule.to === 'function' ? rule.to(current) : rule.to;

  const updated: Row = await db
    .updateTable(machine.table)
    .set({ ...(rule.extra?.(current) ?? {}), ...stamps(rule), ...(opts.set ?? {}), status: to })
    .where(machine.key, '=', id)
    .returningAll()
    .executeTakeFirstOrThrow();

  await logEvent(trx, machine, updated, event, from, to, actor, opts.data);
  return updated as T;
}

/** Insert a new row through a creation rule (from = null). Returns the inserted row. */
export async function create<T = Row>(
  trx: Trx,
  machine: Machine,
  event: string,
  values: Row,
  actor: Actor,
  opts: { data?: Record<string, unknown> } = {},
): Promise<T> {
  assertNoStatus(values);
  const rule = checkRule(machine, null, event, actor);
  if (machine.authorize && !machine.authorize(values, actor)) {
    throw new DomainError('FORBIDDEN', `${machine.name}: you can't "${event}" here`, 403);
  }
  const to = typeof rule.to === 'function' ? rule.to(values) : rule.to;
  const inserted: Row = await (trx as any)
    .insertInto(machine.table)
    .values({ ...values, ...stamps(rule), status: to })
    .returningAll()
    .executeTakeFirstOrThrow();
  await logEvent(trx, machine, inserted, event, null, to, actor, opts.data);
  return inserted as T;
}
