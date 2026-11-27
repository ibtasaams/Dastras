/**
 * Private messages (§22, S27): GET /conversations · GET /conversations/with/:userId
 * · GET /conversations/:id/messages?cursor= · POST /conversations/:id/messages
 * · POST /conversations/:id/read
 * Conversations exist only between users who have (had) an assigned task together; one thread
 * per pair across tasks. Contact masking applies only if the pair has no assigned/completed task.
 */
import { Router } from 'express';
import { sql } from 'kysely';
import { z } from 'zod';
import type { Ctx } from '../../http/context';
import type { DB } from '../../db/client';
import { ah } from '../../core/auth';
import { DomainError } from '../../core/errors';
import { enqueue } from '../../core/outbox';
import { flagHits, maskText } from '../trust/moderation';
import { displayName } from '../users/serialize';

const uuid = z.string().uuid();
const SEND_LIMIT_PER_MIN = 20;

const SendSchema = z.object({
  body: z.string().trim().max(4000).default(''),
  attachments: z.array(z.string().url()).max(6).default([]),
  taskId: z.string().uuid().nullable().optional(),
});

export interface ConversationDTO {
  id: string;
  other: { id: string; displayName: string; avatarUrl: string | null };
  lastMessage: { body: string; kind: string; senderId: string | null; createdAt: string } | null;
  unread: number;
  task: { id: string; title: string; status: string } | null;
}

export interface MessageDTO {
  id: string;
  conversationId: string;
  senderId: string | null;
  kind: string;
  body: string;
  attachments: string[];
  taskId: string | null;
  /** private_offer / rebook_request cards */
  payload: unknown;
  readAt: string | null;
  createdAt: string;
}

const toMsg = (m: {
  id: string;
  conversation_id: string;
  sender_id: string | null;
  kind: string;
  body: string;
  attachments: string[];
  task_id: string | null;
  payload?: unknown;
  read_at: Date | null;
  created_at: Date;
}): MessageDTO => ({
  id: m.id,
  conversationId: m.conversation_id,
  senderId: m.sender_id,
  kind: m.kind,
  body: m.body,
  attachments: m.attachments,
  taskId: m.task_id,
  payload: m.payload ?? null,
  readAt: m.read_at?.toISOString() ?? null,
  createdAt: m.created_at.toISOString(),
});

async function participant(db: DB, conversationId: string, userId: string) {
  const c = await db
    .selectFrom('conversations')
    .selectAll()
    .where('id', '=', conversationId)
    .executeTakeFirst();
  if (!c || (c.user_low !== userId && c.user_high !== userId))
    throw new DomainError('NOT_FOUND', 'Conversation not found', 404);
  return { ...c, otherId: c.user_low === userId ? c.user_high : c.user_low };
}

/** True if the pair has an assigned (or later) task together, so contact details may be shared. */
async function pairAssigned(db: DB, a: string, b: string): Promise<boolean> {
  const r = await db
    .selectFrom('tasks')
    .select('id')
    .where((eb) =>
      eb.or([
        eb.and([eb('owner_id', '=', a), eb('tasker_id', '=', b)]),
        eb.and([eb('owner_id', '=', b), eb('tasker_id', '=', a)]),
      ]),
    )
    .where('status', 'in', ['ASSIGNED', 'COMPLETED', 'CLOSED', 'DISPUTED'])
    .executeTakeFirst();
  return !!r;
}

export async function listConversations(db: DB, userId: string): Promise<ConversationDTO[]> {
  const rows = await sql<{
    id: string;
    other_id: string;
    first_name: string | null;
    last_name: string | null;
    avatar_url: string | null;
    last_body: string | null;
    last_kind: string | null;
    last_sender: string | null;
    last_at: Date | null;
    unread: number;
    task_id: string | null;
    task_title: string | null;
    task_status: string | null;
  }>`
    SELECT c.id, u.id AS other_id, u.first_name, u.last_name, u.avatar_url,
           lm.body AS last_body, lm.kind AS last_kind, lm.sender_id AS last_sender, lm.created_at AS last_at,
           (SELECT count(*)::int FROM messages m WHERE m.conversation_id = c.id AND m.read_at IS NULL
              AND m.sender_id IS DISTINCT FROM ${userId} AND m.sender_id IS NOT NULL) AS unread,
           t.id AS task_id, t.title AS task_title, t.status AS task_status
    FROM conversations c
    JOIN users u ON u.id = CASE WHEN c.user_low = ${userId} THEN c.user_high ELSE c.user_low END
    LEFT JOIN LATERAL (SELECT body, kind, sender_id, created_at, task_id FROM messages
                       WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1) lm ON true
    LEFT JOIN LATERAL (SELECT id, title, status FROM tasks
                       WHERE (owner_id = c.user_low AND tasker_id = c.user_high) OR (owner_id = c.user_high AND tasker_id = c.user_low)
                       ORDER BY assigned_at DESC NULLS LAST LIMIT 1) t ON true
    WHERE c.user_low = ${userId} OR c.user_high = ${userId}
    ORDER BY c.last_message_at DESC NULLS LAST
    LIMIT 100`.execute(db);
  return rows.rows.map((r) => ({
    id: r.id,
    other: {
      id: r.other_id,
      displayName: displayName(r.first_name, r.last_name),
      avatarUrl: r.avatar_url,
    },
    lastMessage: r.last_at
      ? {
          body: r.last_body ?? '',
          kind: r.last_kind ?? 'text',
          senderId: r.last_sender,
          createdAt: r.last_at.toISOString(),
        }
      : null,
    unread: r.unread,
    task: r.task_id ? { id: r.task_id, title: r.task_title!, status: r.task_status! } : null,
  }));
}

export function messagingRouter(ctx: Ctx): Router {
  const { db, auth, kv } = ctx;
  const emit = (room: string, event: string, data: unknown) => ctx.emit?.(room, event, data);
  const router = Router();

  router.get(
    '/conversations',
    auth.requireAuth,
    ah(async (req, res) => void res.json(await listConversations(db, req.user!.id))),
  );

  router.get(
    '/conversations/with/:userId',
    auth.requireAuth,
    ah(async (req, res) => {
      const other = uuid.parse(req.params.userId);
      const me = req.user!.id;
      const [low, high] = me < other ? [me, other] : [other, me];
      const c = await db
        .selectFrom('conversations')
        .select('id')
        .where('user_low', '=', low)
        .where('user_high', '=', high)
        .executeTakeFirst();
      if (!c)
        throw new DomainError(
          'NOT_FOUND',
          'You can message someone once you’ve worked together on a task.',
          404,
        );
      res.json({ id: c.id });
    }),
  );

  router.get(
    '/conversations/:id/messages',
    auth.requireAuth,
    ah(async (req, res) => {
      const conv = await participant(db, uuid.parse(req.params.id), req.user!.id);
      const cursor = z.string().max(200).optional().parse(req.query.cursor);
      let q = db.selectFrom('messages').selectAll().where('conversation_id', '=', conv.id);
      if (cursor) {
        const [at, id] = Buffer.from(cursor, 'base64url').toString().split('|');
        if (at && id) q = q.where(sql<boolean>`(created_at, id) < (${new Date(at)}, ${id}::uuid)`);
      }
      const rows = await q.orderBy('created_at', 'desc').orderBy('id', 'desc').limit(51).execute();
      const page = rows.slice(0, 50);
      const last = page[page.length - 1];
      res.json({
        items: page.reverse().map(toMsg),
        nextCursor:
          rows.length > 50 && last
            ? Buffer.from(`${last.created_at.toISOString()}|${last.id}`).toString('base64url')
            : null,
      });
    }),
  );

  router.post(
    '/conversations/:id/messages',
    auth.requireAuth,
    ah(async (req, res) => {
      const me = req.user!.id;
      const conv = await participant(db, uuid.parse(req.params.id), me);
      const input = SendSchema.parse(req.body);
      if (!input.body && !input.attachments.length)
        throw new DomainError('EMPTY_MESSAGE', 'Write a message or add a photo.', 422);
      for (const u of input.attachments) {
        if (!/^https?:\/\/[^/]+\/uploads\//.test(u))
          throw new DomainError('BAD_ATTACHMENT', 'Upload photos through Dastras.', 422);
      }
      const n = await kv.incr(`msg-rate:${me}`, 60);
      if (n > SEND_LIMIT_PER_MIN)
        throw new DomainError(
          'RATE_LIMITED',
          'You’re sending messages too fast. Wait a moment.',
          429,
        );

      const mask = !(await pairAssigned(db, me, conv.otherId));
      const m = mask ? maskText(input.body) : null;
      const message = await db.transaction().execute(async (trx) => {
        const row = await trx
          .insertInto('messages')
          .values({
            conversation_id: conv.id,
            sender_id: me,
            task_id: input.taskId ?? null,
            kind: 'text',
            body: m ? m.masked : input.body,
            body_original: m?.original ?? null,
            attachments: input.attachments,
            flagged: !!m?.scan.changed,
          })
          .returningAll()
          .executeTakeFirstOrThrow();
        await trx
          .updateTable('conversations')
          .set({ last_message_at: new Date() })
          .where('id', '=', conv.id)
          .execute();
        if (m)
          await flagHits(trx, {
            targetType: 'message',
            targetId: row.id,
            taskId: input.taskId ?? null,
            authorId: me,
            results: [m.scan],
          });
        await enqueue(trx, 'message.created', {
          conversationId: conv.id,
          messageId: row.id,
          senderId: me,
          recipientId: conv.otherId,
          preview: row.body || '📷 Photo',
        });
        return row;
      });
      const dto = toMsg(message);
      emit(`conversation:${conv.id}`, 'message:new', dto);
      emit(`user:${conv.otherId}`, 'conversation:updated', { conversationId: conv.id });
      res.status(201).json(dto);
    }),
  );

  router.post(
    '/conversations/:id/read',
    auth.requireAuth,
    ah(async (req, res) => {
      const me = req.user!.id;
      const conv = await participant(db, uuid.parse(req.params.id), me);
      const updated = await db
        .updateTable('messages')
        .set({ read_at: new Date() })
        .where('conversation_id', '=', conv.id)
        .where('sender_id', '=', conv.otherId)
        .where('read_at', 'is', null)
        .returning('id')
        .execute();
      if (updated.length)
        emit(`conversation:${conv.id}`, 'message:read', {
          conversationId: conv.id,
          readerId: me,
          ids: updated.map((u) => u.id),
        });
      res.json({ read: updated.length });
    }),
  );

  return router;
}
