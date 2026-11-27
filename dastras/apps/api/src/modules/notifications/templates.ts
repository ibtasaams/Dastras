/**
 * §21 notifications matrix as data: outbox event → recipients + message.
 * The dispatcher (dispatcher.ts) reads this table; adding a notification means adding a row here.
 */
import type { DB } from '../../db/client';
import { formatRs } from '@dastras/shared';
import { displayName } from '../users/serialize';

export type Channel = 'in_app' | 'push' | 'email' | 'sms';
/** notification_prefs "type" the user toggles in S09. */
export type PrefType =
  | 'task_activity'
  | 'offers'
  | 'questions'
  | 'messages'
  | 'payments'
  | 'reviews'
  | 'task_alerts'
  | 'account';

export interface Note {
  userId: string;
  type: string;
  prefType: PrefType;
  channels: Channel[];
  title: string;
  body: string;
  link: string;
  /** {type}:{user}:{object} — stops double sends when a row is retried (§19.10). */
  dedupeKey: string;
}

type P = Record<string, unknown>;
const s = (v: unknown) => String(v ?? '');

async function taskTitle(db: DB, taskId: string): Promise<string> {
  const t = await db
    .selectFrom('tasks')
    .select('title')
    .where('id', '=', taskId)
    .executeTakeFirst();
  return t?.title ?? 'your task';
}
async function nameOf(db: DB, userId: string): Promise<string> {
  const u = await db
    .selectFrom('users')
    .select(['first_name', 'last_name'])
    .where('id', '=', userId)
    .executeTakeFirst();
  return u ? displayName(u.first_name, u.last_name) : 'Someone';
}

export const TEMPLATES: Record<string, (db: DB, p: P, outboxId: string) => Promise<Note[]>> = {
  'task.posted': async (db, p) => {
    const title = await taskTitle(db, s(p.taskId));
    const notes: Note[] = [
      {
        userId: s(p.ownerId),
        type: 'task.posted',
        prefType: 'task_activity',
        channels: ['in_app', 'email'],
        title: 'Your task is live',
        body: title,
        link: `/tasks/${s(p.taskId)}`,
        dedupeKey: `task.posted:${s(p.ownerId)}:${s(p.taskId)}`,
      },
    ];
    if (p.invitedTaskerId) {
      const who = await nameOf(db, s(p.ownerId));
      notes.push({
        userId: s(p.invitedTaskerId),
        type: 'task.invited',
        prefType: 'task_alerts',
        channels: ['in_app', 'push', 'sms'],
        title: `${who} wants your offer`,
        body: title,
        link: `/tasks/${s(p.taskId)}`,
        dedupeKey: `task.invited:${s(p.invitedTaskerId)}:${s(p.taskId)}`,
      });
    }
    return notes;
  },
  'question.asked': async (db, p) => [
    {
      userId: s(p.ownerId),
      type: 'question.asked',
      prefType: 'questions',
      channels: ['in_app', 'push'],
      title: 'New question on your task',
      body: await taskTitle(db, s(p.taskId)),
      link: `/tasks/${s(p.taskId)}#questions`,
      dedupeKey: `question.asked:${s(p.ownerId)}:${s(p.questionId)}`,
    },
  ],
  'question.answered': async (db, p) => [
    {
      userId: s(p.notifyUserId),
      type: 'question.answered',
      prefType: 'questions',
      channels: ['in_app', 'push'],
      title: 'New reply',
      body: await taskTitle(db, s(p.taskId)),
      link: `/tasks/${s(p.taskId)}`,
      dedupeKey: `question.answered:${s(p.notifyUserId)}:${s(p.replyId)}`,
    },
  ],
  'offer.created': async (db, p) => [
    {
      userId: s(p.ownerId),
      type: 'offer.created',
      prefType: 'offers',
      channels: ['in_app', 'push'],
      title: `${await nameOf(db, s(p.taskerId))} offered ${formatRs(Number(p.amount))}`,
      body: await taskTitle(db, s(p.taskId)),
      link: `/tasks/${s(p.taskId)}`,
      dedupeKey: `offer.created:${s(p.ownerId)}:${s(p.offerId)}`,
    },
  ],
  'offer.updated': async (db, p, id) => [
    {
      userId: s(p.ownerId),
      type: 'offer.updated',
      prefType: 'offers',
      channels: ['in_app', 'push'],
      title: `${await nameOf(db, s(p.taskerId))} updated their offer`,
      body: await taskTitle(db, s(p.taskId)),
      link: `/tasks/${s(p.taskId)}`,
      dedupeKey: `offer.updated:${s(p.ownerId)}:${id}`,
    },
  ],
  'task.edited': async () => [],
  'task.cancelled': async () => [],
  'offer.withdrawn': async () => [],
  'task.assigned': async (db, p) => {
    const title = await taskTitle(db, s(p.taskId));
    const customer = await nameOf(db, s(p.ownerId));
    return [
      {
        userId: s(p.taskerId),
        type: 'task.assigned',
        prefType: 'task_activity',
        channels: ['in_app', 'push', 'sms', 'email'],
        title: `You’re assigned! Message ${customer}`,
        body: title,
        link: `/tasks/${s(p.taskId)}`,
        dedupeKey: `task.assigned:${s(p.taskerId)}:${s(p.taskId)}`,
      },
    ];
  },
  'task.assigned_to_other': async (db, p) => {
    const title = await taskTitle(db, s(p.taskId));
    return ((p.taskerIds as string[]) ?? []).map((uid) => ({
      userId: uid,
      type: 'task.assigned_to_other',
      prefType: 'offers' as const,
      channels: ['in_app' as const],
      title: `${title} has been assigned`,
      body: 'The Customer chose another offer this time.',
      link: `/tasks/${s(p.taskId)}`,
      dedupeKey: `task.assigned_to_other:${uid}:${s(p.taskId)}`,
    }));
  },
  'payment.requested': async (db, p, id) => {
    const tasker = await nameOf(db, s(p.taskerId));
    const title = await taskTitle(db, s(p.taskId));
    return [
      {
        userId: s(p.ownerId),
        type: p.reminder ? 'release.reminder' : 'payment.requested',
        prefType: 'payments',
        channels: ['in_app', 'push', 'sms', 'email'],
        title: p.reminder
          ? `Please release payment for ${title}`
          : `${tasker} finished ${title}. Release payment?`,
        body: 'Check the work, then release the Protected Payment.',
        link: `/tasks/${s(p.taskId)}`,
        dedupeKey: `payment.requested:${s(p.ownerId)}:${p.reminder ? id : s(p.taskId)}`,
      },
    ];
  },
  'payment.released': async (db, p) => [
    {
      userId: s(p.taskerId),
      type: 'payment.released',
      prefType: 'payments',
      channels: ['in_app', 'push', 'sms'],
      title: `${formatRs(Number(p.net))} is on its way`,
      body: await taskTitle(db, s(p.taskId)),
      link: `/tasks/${s(p.taskId)}`,
      dedupeKey: `payment.released:${s(p.taskerId)}:${s(p.taskId)}`,
    },
  ],
  'review.submitted': async (db, p) => [
    {
      userId: s(p.revieweeId),
      type: 'review.submitted',
      prefType: 'reviews',
      channels: ['in_app'],
      title: 'You got a new review',
      body: 'Leave yours to see it. Reviews show once you both review.',
      link: `/tasks/${s(p.taskId)}`,
      dedupeKey: `review.submitted:${s(p.revieweeId)}:${s(p.taskId)}`,
    },
  ],
  'review.published': async (db, p) =>
    ((p.userIds as string[]) ?? []).map((uid) => ({
      userId: uid,
      type: 'review.published',
      prefType: 'reviews' as const,
      channels: ['in_app' as const],
      title: 'Your reviews are now public',
      body: '',
      link: `/tasks/${s(p.taskId)}`,
      dedupeKey: `review.published:${uid}:${s(p.taskId)}`,
    })),
  'dispute.opened': async (db, p) => {
    const title = await taskTitle(db, s(p.taskId));
    return ((p.userIds as string[]) ?? []).map((uid) => ({
      userId: uid,
      type: 'dispute.opened',
      prefType: 'task_activity' as const,
      channels: ['in_app' as const, 'email' as const],
      title: `Dispute update for ${title}`,
      body: 'A dispute was opened. The payment stays held until our team decides.',
      link: `/disputes/${s(p.disputeId)}`,
      dedupeKey: `dispute.opened:${uid}:${s(p.disputeId)}`,
    }));
  },
  'dispute.updated': async (db, p, id) =>
    ((p.userIds as string[]) ?? []).map((uid) => ({
      userId: uid,
      type: 'dispute.updated',
      prefType: 'task_activity' as const,
      channels: ['in_app' as const],
      title: 'Dispute update',
      body: 'Both sides have sent their forms. Our team is reviewing.',
      link: `/disputes/${s(p.disputeId)}`,
      dedupeKey: `dispute.updated:${uid}:${id}`,
    })),
  'dispute.decided': async (db, p) => {
    const title = await taskTitle(db, s(p.taskId));
    return ((p.userIds as string[]) ?? []).map((uid) => ({
      userId: uid,
      type: 'dispute.decided',
      prefType: 'payments' as const,
      channels: ['in_app' as const, 'email' as const],
      title: `Dispute decided for ${title}`,
      body: `Rs ${Number(p.toTasker) / 100} to the Tasker, Rs ${Number(p.refund) / 100} refunded as credit.`,
      link: `/disputes/${s(p.disputeId)}`,
      dedupeKey: `dispute.decided:${uid}:${s(p.disputeId)}`,
    }));
  },
  'verification.decided': async (db, p, id) => [
    {
      userId: s(p.userId),
      type: 'verification.decided',
      prefType: 'account',
      channels: ['in_app', 'email'],
      title: p.approved
        ? p.type === 'id'
          ? 'Your ID is verified'
          : 'Your badge was approved'
        : 'We couldn’t verify your document',
      body: p.approved ? 'The badge now shows on your profile.' : s(p.reason),
      link: '/verification',
      dedupeKey: `verification.decided:${s(p.userId)}:${id}`,
    },
  ],
  'message.created': async (db, p) => {
    // In-app message notifications are batched: at most one per conversation per 2 minutes.
    const window = Math.floor(Date.now() / 120_000);
    return [
      {
        userId: s(p.recipientId),
        type: 'message.new',
        prefType: 'messages',
        channels: ['in_app', 'push'],
        title: `${await nameOf(db, s(p.senderId))}: ${s(p.preview).slice(0, 60)}`,
        body: '',
        link: `/messages?c=${s(p.conversationId)}`,
        dedupeKey: `message.new:${s(p.recipientId)}:${s(p.conversationId)}:${window}`,
      },
    ];
  },
};

/** Socket events that refresh open pages (no notification row). */
export const LIVE_EVENTS: Record<string, (p: P) => { room: string; event: string; data: P }[]> = {
  'offer.created': (p) => [
    { room: `task:${s(p.taskId)}`, event: 'offer:updated', data: { taskId: p.taskId } },
  ],
  'offer.updated': (p) => [
    { room: `task:${s(p.taskId)}`, event: 'offer:updated', data: { taskId: p.taskId } },
  ],
  'offer.withdrawn': (p) => [
    { room: `task:${s(p.taskId)}`, event: 'offer:updated', data: { taskId: p.taskId } },
  ],
  'task.edited': (p) => [
    { room: `task:${s(p.taskId)}`, event: 'task:updated', data: { taskId: p.taskId } },
  ],
  'task.cancelled': (p) => [
    { room: `task:${s(p.taskId)}`, event: 'task:updated', data: { taskId: p.taskId } },
  ],
  'task.assigned': (p) => [
    { room: `task:${s(p.taskId)}`, event: 'task:updated', data: { taskId: p.taskId } },
  ],
  'payment.requested': (p) => [
    { room: `task:${s(p.taskId)}`, event: 'task:updated', data: { taskId: p.taskId } },
  ],
  'payment.released': (p) => [
    { room: `task:${s(p.taskId)}`, event: 'task:updated', data: { taskId: p.taskId } },
  ],
  'question.asked': (p) => [
    {
      room: `task:${s(p.taskId)}`,
      event: 'task:updated',
      data: { taskId: p.taskId, questions: true },
    },
  ],
  'question.answered': (p) => [
    {
      room: `task:${s(p.taskId)}`,
      event: 'task:updated',
      data: { taskId: p.taskId, questions: true },
    },
  ],
  'review.published': (p) => [
    { room: `task:${s(p.taskId)}`, event: 'task:updated', data: { taskId: p.taskId } },
  ],
};
