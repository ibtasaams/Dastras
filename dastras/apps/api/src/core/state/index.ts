/**
 * Typed entry points for every state machine. Business code calls these; nothing else may
 * write a status column (enforced by test/status-writes.test.ts).
 */
import type { Selectable, Insertable } from 'kysely';
import type {
  Database,
  Offer,
  PaymentHoldsTable,
  PaymentsTable,
  PayoutsTable,
  Task,
  TaskUpdate,
} from '../../db/types';
import { SYSTEM, create, transition, type Actor, type TransitionOptions, type Trx } from './engine';
import {
  AccountMachine,
  CancellationMachine,
  ModerationFlagMachine,
  RefundMachine,
  ReportMachine,
  SupportTicketMachine,
  DisputeMachine,
  HoldMachine,
  OfferMachine,
  PaymentMachine,
  PayoutMachine,
  PriceChangeMachine,
  RebookingMachine,
  RescheduleMachine,
  ReviewMachine,
  TaskMachine,
  VerificationMachine,
  type HoldEvent,
  type OfferEvent,
  type TaskEvent,
} from './machines';

export * from './engine';
export * from './machines';

type Opts<U> = { set?: Omit<U, 'status'>; data?: Record<string, unknown> };
type Values<T extends keyof Database> = Omit<Insertable<Database[T]>, 'status'>;

// Tasks
export const createTask = (trx: Trx, values: Values<'tasks'>, actor: Actor) =>
  create<Task>(trx, TaskMachine, 'create', values, actor);
export const createPrivateTask = (
  trx: Trx,
  values: Values<'tasks'>,
  data: Record<string, unknown>,
) => create<Task>(trx, TaskMachine, 'create_private', values, SYSTEM, { data });
export const transitionTask = (
  trx: Trx,
  taskId: string,
  event: TaskEvent,
  actor: Actor,
  opts?: Opts<TaskUpdate>,
) => transition<Task>(trx, TaskMachine, taskId, event, actor, opts as TransitionOptions);

// Offers
export const createOffer = (trx: Trx, values: Values<'offers'>, actor: Actor) =>
  create<Offer>(trx, OfferMachine, 'submit', values, actor);
export const transitionOffer = (
  trx: Trx,
  offerId: string,
  event: OfferEvent,
  actor: Actor,
  opts?: TransitionOptions,
) => transition<Offer>(trx, OfferMachine, offerId, event, actor, opts);

// Payment holds
export type Hold = Selectable<PaymentHoldsTable>;
export const createHold = (trx: Trx, taskId: string, amount: number, actor: Actor) =>
  create<Hold>(trx, HoldMachine, 'charge_initiated', { task_id: taskId, amount }, actor);
export const transitionHold = (
  trx: Trx,
  taskId: string,
  event: HoldEvent,
  actor: Actor,
  opts?: TransitionOptions,
) => transition<Hold>(trx, HoldMachine, taskId, event, actor, opts);

// Payments / payouts
export type Payment = Selectable<PaymentsTable>;
export type Payout = Selectable<PayoutsTable>;
export const createPayment = (trx: Trx, values: Values<'payments'>, actor: Actor) =>
  create<Payment>(trx, PaymentMachine, 'initiate', values, actor);
export const transitionPayment = (
  trx: Trx,
  id: string,
  event: 'succeed' | 'fail',
  actor: Actor,
  opts?: TransitionOptions,
) => transition<Payment>(trx, PaymentMachine, id, event, actor, opts);
export const createPayout = (
  trx: Trx,
  event: 'schedule' | 'hold_for_id',
  values: Values<'payouts'>,
  actor: Actor,
) => create<Payout>(trx, PayoutMachine, event, values, actor);
export const transitionPayout = (
  trx: Trx,
  id: string,
  event: 'send' | 'fail' | 'hold_for_id' | 'id_verified' | 'hold' | 'retry',
  actor: Actor,
  opts?: TransitionOptions,
) => transition<Payout>(trx, PayoutMachine, id, event, actor, opts);

// Requests and other small machines (typed loosely; their modules add helpers as they're built)
type Row = Record<string, unknown>;
export const createCancellation = (
  trx: Trx,
  values: Values<'cancellation_requests'>,
  actor: Actor,
) => create<Row>(trx, CancellationMachine, 'request', values, actor);
export const transitionCancellation = (
  trx: Trx,
  id: string,
  event: string,
  actor: Actor,
  opts?: TransitionOptions,
) => transition<Row>(trx, CancellationMachine, id, event, actor, opts);
export const createPriceChange = (
  trx: Trx,
  event: 'request' | 'pay_now',
  values: Values<'price_change_requests'>,
  actor: Actor,
) => create<Row>(trx, PriceChangeMachine, event, values, actor);
export const transitionPriceChange = (
  trx: Trx,
  id: string,
  event: string,
  actor: Actor,
  opts?: TransitionOptions,
) => transition<Row>(trx, PriceChangeMachine, id, event, actor, opts);
export const createReschedule = (trx: Trx, values: Values<'reschedule_requests'>, actor: Actor) =>
  create<Row>(trx, RescheduleMachine, 'request', values, actor);
export const transitionReschedule = (
  trx: Trx,
  id: string,
  event: string,
  actor: Actor,
  opts?: TransitionOptions,
) => transition<Row>(trx, RescheduleMachine, id, event, actor, opts);
export const createDispute = (trx: Trx, values: Values<'disputes'>, actor: Actor) =>
  create<Row>(trx, DisputeMachine, 'open', values, actor);
export const transitionDispute = (
  trx: Trx,
  id: string,
  event: string,
  actor: Actor,
  opts?: TransitionOptions,
) => transition<Row>(trx, DisputeMachine, id, event, actor, opts);
export const createReview = (trx: Trx, values: Values<'reviews'>, actor: Actor) =>
  create<Row>(trx, ReviewMachine, 'submit', values, actor);
export const transitionReview = (trx: Trx, id: string, event: 'publish', actor: Actor) =>
  transition<Row>(trx, ReviewMachine, id, event, actor);
export const createVerification = (trx: Trx, values: Values<'verifications'>, actor: Actor) =>
  create<Row>(trx, VerificationMachine, 'submit', values, actor);
export const transitionVerification = (
  trx: Trx,
  id: string,
  event: string,
  actor: Actor,
  opts?: TransitionOptions,
) => transition<Row>(trx, VerificationMachine, id, event, actor, opts);
export const transitionAccount = (
  trx: Trx,
  userId: string,
  event: string,
  actor: Actor,
  opts?: TransitionOptions,
) => transition<Row>(trx, AccountMachine, userId, event, actor, opts);
export const createRebooking = (trx: Trx, values: Values<'rebooking_requests'>, actor: Actor) =>
  create<Row>(trx, RebookingMachine, 'request', values, actor);
export const transitionRebooking = (
  trx: Trx,
  id: string,
  event: string,
  actor: Actor,
  opts?: TransitionOptions,
) => transition<Row>(trx, RebookingMachine, id, event, actor, opts);

// Moderation, refunds, support tickets (admin)
export const transitionModeration = (
  trx: Trx,
  kind: 'flag' | 'report',
  id: string,
  event: 'approve' | 'remove' | 'escalate',
  actor: Actor,
  opts?: TransitionOptions,
) =>
  transition<Row>(
    trx,
    kind === 'flag' ? ModerationFlagMachine : ReportMachine,
    id,
    event,
    actor,
    opts,
  );
export const createRefund = (trx: Trx, values: Values<'refunds'>, actor: Actor) =>
  create<Row>(trx, RefundMachine, 'request', values, actor);
export const transitionRefund = (
  trx: Trx,
  id: string,
  event: 'process' | 'reject',
  actor: Actor,
  opts?: TransitionOptions,
) => transition<Row>(trx, RefundMachine, id, event, actor, opts);
export const transitionTicket = (
  trx: Trx,
  id: string,
  event: 'assign' | 'close',
  actor: Actor,
  opts?: TransitionOptions,
) => transition<Row>(trx, SupportTicketMachine, id, event, actor, opts);
