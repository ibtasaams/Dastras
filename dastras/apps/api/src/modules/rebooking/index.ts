/**
 * Rebooking (Phase 9.5, §4.1 repeat fee, §16.5, S24 "Past customers", S27 private offers).
 *  GET  /me/contacts                     people you've finished tasks with
 *  POST /rebookings {taskerId, note}     Customer: "Request a rebook"
 *  POST /rebookings/:id/decline          Tasker
 *  POST /private-offers {...}            Tasker: private offer → private task + offer
 * The Customer accepts through the normal accept transaction (S14). The task has
 * is_rebooking = true, so the rebook connection fee and the repeat service rate apply.
 */
import { Router } from 'express';
import { sql } from 'kysely';
import { z } from 'zod';
import { formatRs } from '@dastras/shared';
import type { Ctx } from '../../http/context';
import type { DB } from '../../db/client';
import { ah } from '../../core/auth';
import { DomainError } from '../../core/errors';
import { enqueue } from '../../core/outbox';
import {
  SYSTEM,
  createOffer,
  createPrivateTask,
  createRebooking,
  transitionRebooking,
  type Trx,
} from '../../core/state';
import { displayName } from '../users/serialize';
import { currentFeeRules } from '../payments/fees';

const uuid = z.string().uuid();
export const REBOOK_AUTO_DECLINE_HOURS = 24;

export const PrivateOfferSchema = z.object({
  customerId: z.string().uuid(),
  title: z.string().trim().min(5, 'Add a short title').max(120),
  details: z.string().trim().min(10, 'Describe the job').max(2000),
  price: z.number().int().min(100, 'At least Rs 100').max(1_000_000),
  dueDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .default(null),
  rebookingId: z.string().uuid().nullable().default(null),
});

async function conversation(trx: Trx, a: string, b: string): Promise<string> {
  const [low, high] = a < b ? [a, b] : [b, a];
  const row = await trx
    .insertInto('conversations')
    .values({ user_low: low, user_high: high, last_message_at: new Date() })
    .onConflict((oc) =>
      oc.columns(['user_low', 'user_high']).doUpdateSet({ last_message_at: new Date() }),
    )
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}

async function requireContact(db: DB | Trx, customerId: string, taskerId: string) {
  const c = await db
    .selectFrom('contacts')
    .select(['completed_tasks', 'last_task_id'])
    .where('customer_id', '=', customerId)
    .where('tasker_id', '=', taskerId)
    .executeTakeFirst();
  if (!c || c.completed_tasks < 1)
    throw new DomainError(
      'NOT_A_CONTACT',
      'Rebooking is for people you’ve finished a task with.',
      403,
    );
  return c;
}

export async function myContacts(db: DB, userId: string) {
  const rows = await sql<{
    role: 'customer' | 'tasker';
    other_id: string;
    first_name: string;
    last_name: string;
    avatar_url: string | null;
    completed_tasks: number;
    last_title: string | null;
    pending_rebook: string | null;
  }>`
    SELECT 'customer' AS role, c.customer_id AS other_id, u.first_name, u.last_name, u.avatar_url,
           c.completed_tasks, t.title AS last_title,
           (SELECT r.id FROM rebooking_requests r WHERE r.customer_id = c.customer_id
              AND r.tasker_id = c.tasker_id AND r.status = 'PENDING' LIMIT 1) AS pending_rebook
    FROM contacts c JOIN users u ON u.id = c.customer_id LEFT JOIN tasks t ON t.id = c.last_task_id
    WHERE c.tasker_id = ${userId} AND c.completed_tasks > 0
    UNION ALL
    SELECT 'tasker', c.tasker_id, u.first_name, u.last_name, u.avatar_url,
           c.completed_tasks, t.title,
           (SELECT r.id FROM rebooking_requests r WHERE r.customer_id = c.customer_id
              AND r.tasker_id = c.tasker_id AND r.status = 'PENDING' LIMIT 1)
    FROM contacts c JOIN users u ON u.id = c.tasker_id LEFT JOIN tasks t ON t.id = c.last_task_id
    WHERE c.customer_id = ${userId} AND c.completed_tasks > 0
    ORDER BY completed_tasks DESC`.execute(db);
  const map = (r: (typeof rows.rows)[number]) => ({
    id: r.other_id,
    displayName: displayName(r.first_name, r.last_name),
    avatarUrl: r.avatar_url,
    completedTasks: r.completed_tasks,
    lastTaskTitle: r.last_title,
    pendingRebookId: r.pending_rebook,
  });
  const rules = await currentFeeRules(db);
  return {
    // From fee_rules (editable in A09), never hard-coded in the UI.
    repeatRateBps: rules.repeat.rateBps,
    rebookConnectionFee: rules.repeat.rebookConnectionFee,
    pastCustomers: rows.rows.filter((r) => r.role === 'customer').map(map),
    pastTaskers: rows.rows.filter((r) => r.role === 'tasker').map(map),
  };
}

export async function requestRebook(
  db: DB,
  customerId: string,
  taskerId: string,
  note: string | null,
): Promise<{ id: string }> {
  return db.transaction().execute(async (trx) => {
    await requireContact(trx, customerId, taskerId);
    const open = await trx
      .selectFrom('rebooking_requests')
      .select('id')
      .where('customer_id', '=', customerId)
      .where('tasker_id', '=', taskerId)
      .where('status', '=', 'PENDING')
      .executeTakeFirst();
    if (open) throw new DomainError('ALREADY_PENDING', 'You already asked them.', 409);
    const conv = await conversation(trx, customerId, taskerId);
    const r = (await createRebooking(
      trx,
      { customer_id: customerId, tasker_id: taskerId, conversation_id: conv, note },
      { id: customerId, role: 'owner' },
    )) as { id: string };
    await trx
      .insertInto('messages')
      .values({
        conversation_id: conv,
        sender_id: customerId,
        kind: 'rebook_request',
        body: note ?? 'Can you do another job for me?',
        payload: JSON.stringify({ rebookingId: r.id, note }),
      })
      .execute();
    await enqueue(trx, 'rebook.requested', { rebookingId: r.id, customerId, taskerId, conv });
    return { id: r.id };
  });
}

export async function declineRebook(db: DB, id: string, taskerId: string): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const r = (await transitionRebooking(trx, id, 'decline', { id: taskerId, role: 'tasker' })) as {
      customer_id: string;
      conversation_id: string | null;
    };
    if (r.conversation_id)
      await trx
        .insertInto('messages')
        .values({
          conversation_id: r.conversation_id,
          kind: 'system',
          body: 'The Tasker can’t take this rebooking right now.',
        })
        .execute();
    await enqueue(trx, 'rebook.declined', { rebookingId: id, customerId: r.customer_id, taskerId });
  });
}

/** §20 rebook.auto_decline: unanswered requests decline after 24 h (lowers response rate). */
export async function autoDeclineRebook(db: DB, id: string, force = false): Promise<boolean> {
  return db.transaction().execute(async (trx) => {
    const r = await trx
      .selectFrom('rebooking_requests')
      .selectAll()
      .where('id', '=', id)
      .forUpdate()
      .executeTakeFirst();
    if (!r || r.status !== 'PENDING') return false;
    if (!force && r.created_at.getTime() > Date.now() - REBOOK_AUTO_DECLINE_HOURS * 3600_000)
      return false;
    await transitionRebooking(trx, id, 'auto_decline', SYSTEM);
    await enqueue(trx, 'rebook.declined', {
      rebookingId: id,
      customerId: r.customer_id,
      taskerId: r.tasker_id,
      auto: true,
    });
    return true;
  });
}

export async function sendPrivateOffer(
  db: DB,
  taskerId: string,
  input: z.output<typeof PrivateOfferSchema>,
): Promise<{ taskId: string; offerId: string }> {
  return db.transaction().execute(async (trx) => {
    const contact = await requireContact(trx, input.customerId, taskerId);
    if (input.rebookingId) {
      const rb = await trx
        .selectFrom('rebooking_requests')
        .select(['customer_id', 'tasker_id'])
        .where('id', '=', input.rebookingId)
        .executeTakeFirst();
      if (!rb || rb.customer_id !== input.customerId || rb.tasker_id !== taskerId)
        throw new DomainError(
          'BAD_REBOOKING',
          'That rebooking request isn’t for this customer.',
          422,
        );
    }
    const last = contact.last_task_id
      ? await trx
          .selectFrom('tasks')
          .select(['category_id', 'geo', 'area_text', 'city', 'address_text', 'is_online'])
          .where('id', '=', contact.last_task_id)
          .executeTakeFirst()
      : undefined;
    const amount = input.price * 100;
    const task = await createPrivateTask(
      trx,
      {
        owner_id: input.customerId,
        title: input.title,
        details: input.details,
        budget: amount,
        category_id: last?.category_id ?? null,
        is_online: last ? last.is_online || !last.geo : true,
        geo: last?.geo ?? null,
        area_text: last?.area_text ?? null,
        city: last?.city ?? null,
        address_text: last?.address_text ?? null,
        is_private: true,
        is_rebooking: true,
        date_type: input.dueDate ? 'on' : 'flexible',
        due_date: input.dueDate,
        expires_at: new Date(Date.now() + 7 * 24 * 3600_000),
        offers_count: 1,
      },
      { offeredBy: taskerId, rebookingId: input.rebookingId },
    );
    const offer = await createOffer(
      trx,
      {
        task_id: task.id,
        tasker_id: taskerId,
        amount,
        message: input.details,
        expires_at: new Date(Date.now() + 72 * 3600_000),
      },
      { id: taskerId, role: 'tasker' },
    );
    if (input.rebookingId) {
      await transitionRebooking(
        trx,
        input.rebookingId,
        'offer',
        { id: taskerId, role: 'tasker' },
        { set: { task_id: task.id } },
      );
    }
    const conv = await conversation(trx, input.customerId, taskerId);
    await trx
      .insertInto('messages')
      .values({
        conversation_id: conv,
        sender_id: taskerId,
        task_id: task.id,
        kind: 'private_offer',
        body: `Private offer: ${input.title} for ${formatRs(amount)}`,
        payload: JSON.stringify({
          taskId: task.id,
          offerId: offer.id,
          title: input.title,
          details: input.details,
          price: amount,
          dueDate: input.dueDate,
        }),
      })
      .execute();
    await enqueue(trx, 'rebook.offered', {
      taskId: task.id,
      offerId: offer.id,
      customerId: input.customerId,
      taskerId,
      price: amount,
    });
    return { taskId: task.id, offerId: offer.id };
  });
}

export function rebookingRouter(ctx: Ctx): Router {
  const { db, auth } = ctx;
  const router = Router();

  router.get(
    '/me/contacts',
    auth.requireAuth,
    ah(async (req, res) => void res.json(await myContacts(db, req.user!.id))),
  );
  router.post(
    '/rebookings',
    auth.requireAuth,
    auth.requireCanTransact,
    ah(async (req, res) => {
      const body = z
        .object({ taskerId: uuid, note: z.string().trim().max(500).nullable().default(null) })
        .parse(req.body);
      res.status(201).json(await requestRebook(db, req.user!.id, body.taskerId, body.note));
    }),
  );
  router.post(
    '/rebookings/:id/decline',
    auth.requireAuth,
    ah(async (req, res) => {
      await declineRebook(db, uuid.parse(req.params.id), req.user!.id);
      res.status(204).end();
    }),
  );
  router.post(
    '/private-offers',
    auth.requireAuth,
    auth.requireCanTransact,
    ah(async (req, res) => {
      const body = PrivateOfferSchema.parse(req.body);
      res.status(201).json(await sendPrivateOffer(db, req.user!.id, body));
    }),
  );
  return router;
}
