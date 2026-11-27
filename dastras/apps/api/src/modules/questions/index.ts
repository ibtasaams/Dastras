/**
 * Public questions (§22, S12/S20): GET/POST /tasks/:id/questions · POST /questions/:id/replies
 * · DELETE /questions/:id. Everything passes through the contact-detail masker (§19.8).
 */
import { Router } from 'express';
import { z } from 'zod';
import { QuestionSchema, type QuestionDTO } from '@dastras/shared';
import type { Ctx } from '../../http/context';
import type { DB } from '../../db/client';
import { ah } from '../../core/auth';
import { DomainError } from '../../core/errors';
import { enqueue } from '../../core/outbox';
import { flagHits, maskText } from '../trust/moderation';
import { audit } from '../../core/audit';
import { displayName } from '../users/serialize';

const uuid = z.string().uuid();

async function listQuestions(
  db: DB,
  taskId: string,
  viewerId: string | null,
  isStaff: boolean,
): Promise<QuestionDTO[]> {
  const task = await db
    .selectFrom('tasks')
    .select(['owner_id', 'status', 'is_private'])
    .where('id', '=', taskId)
    .executeTakeFirst();
  if (!task || task.status === 'DRAFT' || (task.is_private && viewerId !== task.owner_id)) {
    throw new DomainError('NOT_FOUND', 'This task isn’t available.', 404);
  }
  const rows = await db
    .selectFrom('task_questions as q')
    .innerJoin('users as u', 'u.id', 'q.author_id')
    .select([
      'q.id',
      'q.parent_id',
      'q.body',
      'q.author_id',
      'q.created_at',
      'u.first_name',
      'u.last_name',
      'u.avatar_url',
    ])
    .where('q.task_id', '=', taskId)
    .where('q.offer_id', 'is', null)
    .where('q.is_hidden', '=', false)
    .orderBy('q.created_at')
    .execute();
  const toDto = (r: (typeof rows)[number]): QuestionDTO => ({
    id: r.id,
    body: r.body,
    author: {
      id: r.author_id,
      displayName: displayName(r.first_name, r.last_name),
      avatarUrl: r.avatar_url,
    },
    createdAt: r.created_at.toISOString(),
    isOwnerReply: r.author_id === task.owner_id,
    canDelete: viewerId === r.author_id || isStaff,
    replies: [],
  });
  const top = rows.filter((r) => !r.parent_id).map(toDto);
  const byId = new Map(top.map((q) => [q.id, q]));
  for (const r of rows) {
    if (r.parent_id) byId.get(r.parent_id)?.replies.push(toDto(r));
  }
  return top;
}

export function questionsRouter(ctx: Ctx): Router {
  const { db, auth } = ctx;
  const router = Router();
  const isStaff = (roles: string[] | undefined) => !!roles?.length;

  router.get(
    '/tasks/:id/questions',
    auth.optionalAuth,
    ah(async (req, res) => {
      res.json(
        await listQuestions(
          db,
          uuid.parse(req.params.id),
          req.user?.id ?? null,
          isStaff(req.user?.roles),
        ),
      );
    }),
  );

  router.post(
    '/tasks/:id/questions',
    auth.requireAuth,
    ah(async (req, res) => {
      const taskId = uuid.parse(req.params.id);
      const { body } = QuestionSchema.parse(req.body);
      const task = await db
        .selectFrom('tasks')
        .select(['owner_id', 'status', 'is_private'])
        .where('id', '=', taskId)
        .executeTakeFirst();
      if (!task || task.status === 'DRAFT' || task.is_private)
        throw new DomainError('NOT_FOUND', 'This task isn’t available.', 404);
      if (task.status !== 'OPEN')
        throw new DomainError('TASK_NOT_OPEN', 'Questions close once a task is assigned.', 409);
      if (task.owner_id === req.user!.id) {
        throw new DomainError(
          'OWN_TASK',
          'You can reply to questions on your own task, not ask one.',
          422,
        );
      }
      const m = maskText(body);
      await db.transaction().execute(async (trx) => {
        const q = await trx
          .insertInto('task_questions')
          .values({
            task_id: taskId,
            author_id: req.user!.id,
            body: m.masked,
            body_original: m.original,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        await flagHits(trx, {
          targetType: 'question',
          targetId: q.id,
          taskId,
          authorId: req.user!.id,
          results: [m.scan],
        });
        await enqueue(trx, 'question.asked', {
          taskId,
          questionId: q.id,
          ownerId: task.owner_id,
          askerId: req.user!.id,
        });
      });
      res.status(201).json({
        questions: await listQuestions(db, taskId, req.user!.id, isStaff(req.user!.roles)),
        hidden: m.scan.changed,
      });
    }),
  );

  router.post(
    '/questions/:id/replies',
    auth.requireAuth,
    ah(async (req, res) => {
      const parentId = uuid.parse(req.params.id);
      const { body } = QuestionSchema.parse(req.body);
      const parent = await db
        .selectFrom('task_questions as q')
        .innerJoin('tasks as t', 't.id', 'q.task_id')
        .select([
          'q.id',
          'q.task_id',
          'q.author_id',
          'q.parent_id',
          'q.is_hidden',
          't.owner_id',
          't.status',
        ])
        .where('q.id', '=', parentId)
        .executeTakeFirst();
      if (!parent || parent.is_hidden)
        throw new DomainError('NOT_FOUND', 'Question not found', 404);
      if (parent.parent_id)
        throw new DomainError('REPLY_TO_QUESTION', 'Reply to the original question.', 422);
      const me = req.user!.id;
      if (me !== parent.owner_id && me !== parent.author_id) {
        throw new DomainError(
          'FORBIDDEN',
          'Only the task owner and the person who asked can reply.',
          403,
        );
      }
      if (parent.status !== 'OPEN')
        throw new DomainError('TASK_NOT_OPEN', 'Questions close once a task is assigned.', 409);
      const m = maskText(body);
      await db.transaction().execute(async (trx) => {
        const r = await trx
          .insertInto('task_questions')
          .values({
            task_id: parent.task_id,
            author_id: me,
            parent_id: parentId,
            body: m.masked,
            body_original: m.original,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        await flagHits(trx, {
          targetType: 'question',
          targetId: r.id,
          taskId: parent.task_id,
          authorId: me,
          results: [m.scan],
        });
        await enqueue(trx, 'question.answered', {
          taskId: parent.task_id,
          questionId: parentId,
          replyId: r.id,
          notifyUserId: me === parent.owner_id ? parent.author_id : parent.owner_id,
        });
      });
      res.status(201).json({
        questions: await listQuestions(db, parent.task_id, me, isStaff(req.user!.roles)),
        hidden: m.scan.changed,
      });
    }),
  );

  router.delete(
    '/questions/:id',
    auth.requireAuth,
    ah(async (req, res) => {
      const id = uuid.parse(req.params.id);
      const q = await db
        .selectFrom('task_questions')
        .select(['author_id', 'task_id'])
        .where('id', '=', id)
        .executeTakeFirst();
      if (!q) throw new DomainError('NOT_FOUND', 'Question not found', 404);
      if (q.author_id !== req.user!.id && !isStaff(req.user!.roles)) {
        throw new DomainError('FORBIDDEN', 'You can only delete your own questions.', 403);
      }
      const byStaff = q.author_id !== req.user!.id;
      const reason = typeof req.body?.reason === 'string' ? req.body.reason : '';
      if (byStaff && reason.trim().length < 3)
        throw new DomainError('REASON_REQUIRED', 'Add a reason for removing this question.', 422);
      // Soft delete: hide the question and its replies. Staff removals are audited (rule 9).
      await db.transaction().execute(async (trx) => {
        await trx
          .updateTable('task_questions')
          .set({ is_hidden: true })
          .where((eb) => eb.or([eb('id', '=', id), eb('parent_id', '=', id)]))
          .execute();
        if (byStaff)
          await audit(trx, {
            adminId: req.user!.id,
            action: 'question.remove',
            target: `task_question:${id}`,
            before: { is_hidden: false, task_id: q.task_id },
            after: { is_hidden: true },
            reason,
          });
      });
      res.status(204).end();
    }),
  );

  return router;
}
