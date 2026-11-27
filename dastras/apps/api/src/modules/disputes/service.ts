/**
 * Disputes (§6.2, S32, A07, §16.1 open_dispute/decide/lapse, §16.3 FROZEN, §18 dispute split).
 * Opening freezes the hold and blocks release. A decision pays out through ONE ledger entry
 * (held → tasker part minus service fee at the LOCKED rate + refund as credit).
 */
import type { DB } from '../../db/client';
import { DomainError } from '../../core/errors';
import { enqueue } from '../../core/outbox';
import {
  SYSTEM,
  createDispute,
  transitionDispute,
  transitionHold,
  transitionTask,
  type Actor,
  type Trx,
} from '../../core/state';
import { Accounts, disputeSplitEntry, owed, post } from '../payments/ledger';
import { maskText } from '../trust/moderation';

export const FORMS_DUE_HOURS = 72;
export const REVIEW_SLA_DAYS = 14;

export interface DisputeForm {
  agreed: string;
  statement: string;
  /** Whole rupees the submitter thinks the Tasker should get. */
  proposedToTasker: number;
  evidenceKeys: string[];
}

async function lockTask(trx: Trx, taskId: string) {
  const t = await trx
    .selectFrom('tasks')
    .selectAll()
    .where('id', '=', taskId)
    .forUpdate()
    .executeTakeFirst();
  if (!t) throw new DomainError('NOT_FOUND', 'Task not found', 404);
  return t;
}

function assertForm(f: DisputeForm, held: number) {
  if (f.proposedToTasker * 100 > held || f.proposedToTasker < 0) {
    throw new DomainError(
      'BAD_SPLIT',
      'The amount to the Tasker can’t be more than the payment held.',
      422,
    );
  }
}

export async function openDispute(
  db: DB,
  p: {
    taskId: string;
    userId: string;
    workStarted: boolean;
    triedToResolve: boolean;
    form: DisputeForm;
  },
): Promise<string> {
  if (!p.workStarted || !p.triedToResolve) {
    throw new DomainError(
      'NOT_ELIGIBLE',
      'Disputes are for jobs that have started, after both sides tried to sort it out for about 48 hours. Try messaging, a reschedule, a price change or a cancellation request first.',
      422,
    );
  }
  return db.transaction().execute(async (trx) => {
    const t = await lockTask(trx, p.taskId);
    const role = p.userId === t.owner_id ? 'owner' : p.userId === t.tasker_id ? 'tasker' : null;
    if (!role)
      throw new DomainError(
        'FORBIDDEN',
        'Only the Customer and the assigned Tasker can open a dispute.',
        403,
      );
    const held = await owed(trx, Accounts.held(t.id));
    assertForm(p.form, held);
    const actor: Actor = { id: p.userId, role };

    await transitionTask(trx, t.id, 'open_dispute', actor);
    await transitionHold(trx, t.id, 'dispute_opened', SYSTEM);
    const dispute = (await createDispute(
      trx,
      {
        task_id: t.id,
        opened_by: p.userId,
        forms_due_at: new Date(Date.now() + FORMS_DUE_HOURS * 3600e3),
      },
      actor,
    )) as { id: string };
    await insertForm(trx, dispute.id, p.userId, p.form);
    await enqueue(trx, 'dispute.opened', {
      taskId: t.id,
      disputeId: dispute.id,
      userIds: [t.owner_id, t.tasker_id],
    });
    return dispute.id;
  });
}

async function insertForm(trx: Trx, disputeId: string, userId: string, f: DisputeForm) {
  await trx
    .insertInto('dispute_submissions')
    .values({
      dispute_id: disputeId,
      user_id: userId,
      agreed: maskText(f.agreed).masked,
      statement: maskText(f.statement).masked,
      proposed_to_tasker: f.proposedToTasker * 100,
      evidence_keys: f.evidenceKeys,
    })
    .execute();
}

/** The other side's form; when both are in, the case moves to review (14-day SLA starts). */
export async function submitForm(
  db: DB,
  disputeId: string,
  userId: string,
  form: DisputeForm,
): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const d = await trx
      .selectFrom('disputes')
      .selectAll()
      .where('id', '=', disputeId)
      .forUpdate()
      .executeTakeFirst();
    if (!d) throw new DomainError('NOT_FOUND', 'Dispute not found', 404);
    const t = await trx
      .selectFrom('tasks')
      .select(['owner_id', 'tasker_id'])
      .where('id', '=', d.task_id)
      .executeTakeFirstOrThrow();
    if (userId !== t.owner_id && userId !== t.tasker_id)
      throw new DomainError('FORBIDDEN', 'Not your dispute.', 403);
    if (d.status !== 'AWAITING_FORMS')
      throw new DomainError('FORMS_CLOSED', 'Forms are closed for this dispute.', 409);
    const existing = await trx
      .selectFrom('dispute_submissions')
      .select('id')
      .where('dispute_id', '=', disputeId)
      .where('user_id', '=', userId)
      .executeTakeFirst();
    if (existing) throw new DomainError('ALREADY_SUBMITTED', 'You already sent your side.', 409);
    assertForm(form, await owed(trx, Accounts.held(d.task_id)));
    await insertForm(trx, disputeId, userId, form);
    const count = await trx
      .selectFrom('dispute_submissions')
      .select('id')
      .where('dispute_id', '=', disputeId)
      .execute();
    if (count.length >= 2) await transitionDispute(trx, disputeId, 'start_review', SYSTEM);
    await enqueue(trx, 'dispute.updated', {
      taskId: d.task_id,
      disputeId,
      userIds: [t.owner_id, t.tasker_id],
    });
  });
}

/**
 * A07 decision. toTasker + refund must equal the held amount.
 * Any payout to the Tasker → task CLOSED; full refund → task CANCELLED.
 * `misconduct` ends the process and gives the whole hold to the other party (§6.2).
 */
export async function decideDispute(
  db: DB,
  p: {
    disputeId: string;
    adminId: string;
    toTasker: number;
    refund: number;
    reason: string;
    misconductBy?: 'customer' | 'tasker';
  },
): Promise<{ toTasker: number; refund: number; serviceFee: number }> {
  return db.transaction().execute(async (trx) => {
    const d = await trx
      .selectFrom('disputes')
      .selectAll()
      .where('id', '=', p.disputeId)
      .forUpdate()
      .executeTakeFirst();
    if (!d) throw new DomainError('NOT_FOUND', 'Dispute not found', 404);
    const t = await lockTask(trx, d.task_id);
    if (t.status !== 'DISPUTED')
      throw new DomainError('NOT_DISPUTED', 'This task is not in dispute.', 409);
    const held = await owed(trx, Accounts.held(t.id));
    let toTasker = p.toTasker;
    let refund = p.refund;
    if (p.misconductBy) {
      toTasker = p.misconductBy === 'customer' ? held : 0;
      refund = held - toTasker;
    }
    if (toTasker + refund !== held) {
      throw new DomainError(
        'SPLIT_MISMATCH',
        `Amount to Tasker + refund must equal the held ${held / 100} rupees.`,
        422,
      );
    }
    const admin: Actor = { id: p.adminId, role: 'admin' };

    if (d.status === 'AWAITING_FORMS' && !p.misconductBy)
      await transitionDispute(trx, d.id, 'start_review', admin);
    const entry = disputeSplitEntry({
      taskId: t.id,
      customerId: t.owner_id,
      taskerId: t.tasker_id!,
      held,
      toTasker,
      refund,
      rateBps: t.tasker_fee_rate ?? 0,
      connectionFee: t.connection_fee ?? 0,
    });
    await post(trx, entry, p.adminId);
    const serviceFee = -(
      entry.lines.find((l) => l.account === Accounts.revenueService)?.amount ?? 0
    );

    const holdEvent = toTasker === 0 ? 'refund' : refund === 0 ? 'release' : 'split';
    await transitionHold(trx, t.id, holdEvent, SYSTEM, { data: { toTasker, refund } });
    // A full refund doesn't set cancel_responsible: the reason may not be the Tasker's fault,
    // so it must not count against their completion rate automatically.
    await transitionTask(trx, t.id, toTasker > 0 ? 'decide_payout' : 'decide_refund', admin, {
      data: { toTasker, refund, reason: p.reason },
    });
    if (toTasker > 0)
      await trx
        .insertInto('earnings_events')
        .values({ tasker_id: t.tasker_id!, task_id: t.id, amount: toTasker })
        .execute();

    const decision = {
      decision_to_tasker: toTasker,
      decision_refund: refund,
      decision_reason: p.reason,
      decided_by: p.adminId,
    };
    if (p.misconductBy) {
      await transitionDispute(trx, d.id, 'end_for_misconduct', admin, {
        set: decision,
        data: { against: p.misconductBy },
      });
    } else {
      await transitionDispute(trx, d.id, 'decide', admin, { set: decision });
      await transitionDispute(trx, d.id, 'close', admin);
    }
    await enqueue(trx, 'dispute.decided', {
      taskId: t.id,
      disputeId: d.id,
      userIds: [t.owner_id, t.tasker_id],
      toTasker,
      refund,
    });
    return { toTasker, refund, serviceFee };
  });
}

/** §20 dispute.forms_due: no forms → lapse (task back to its previous status, hold unfrozen). */
export async function lapseDispute(
  db: DB,
  disputeId: string,
  actor: Actor = SYSTEM,
): Promise<'lapsed' | 'review' | 'noop'> {
  return db.transaction().execute(async (trx) => {
    const d = await trx
      .selectFrom('disputes')
      .selectAll()
      .where('id', '=', disputeId)
      .forUpdate()
      .executeTakeFirst();
    if (!d || d.status !== 'AWAITING_FORMS') return 'noop';
    const forms = await trx
      .selectFrom('dispute_submissions')
      .select('user_id')
      .where('dispute_id', '=', disputeId)
      .execute();
    if (forms.length > 0 && actor.role === 'system') {
      // The opener's form is in: the case goes to review on what we have.
      await transitionDispute(trx, disputeId, 'start_review', actor);
      return 'review';
    }
    await transitionDispute(trx, disputeId, 'lapse', actor);
    await transitionTask(trx, d.task_id, 'lapse', actor);
    await transitionHold(trx, d.task_id, 'dispute_lapsed', SYSTEM);
    return 'lapsed';
  });
}
