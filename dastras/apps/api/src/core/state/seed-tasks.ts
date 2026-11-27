/**
 * Seed-only bulk path: insert already-posted (OPEN) demo tasks with their create + post events.
 * Lives in core/state because it writes a status column (CLAUDE.md rule 2). Never call this
 * from request handlers; business code posts tasks through transitionTask(post).
 */
import type { Insertable, Kysely } from 'kysely';
import type { Database, TasksTable } from '../../db/types';

export async function seedOpenTasks(
  db: Kysely<Database>,
  rows: (Omit<Insertable<TasksTable>, 'status'> & { id: string; owner_id: string })[],
): Promise<number> {
  if (!rows.length) return 0;
  const inserted = await db
    .insertInto('tasks')
    .values(rows.map((r) => ({ ...r, status: 'OPEN' as const })))
    .onConflict((oc) => oc.column('id').doNothing())
    .returning(['id', 'owner_id', 'posted_at'])
    .execute();
  if (inserted.length) {
    await db
      .insertInto('task_events')
      .values(
        inserted.flatMap((t) => [
          {
            task_id: t.id,
            actor_id: t.owner_id,
            actor_role: 'owner',
            event: 'create',
            from_status: null,
            to_status: 'DRAFT',
            data: JSON.stringify({ seed: true }),
          },
          {
            task_id: t.id,
            actor_id: t.owner_id,
            actor_role: 'owner',
            event: 'post',
            from_status: 'DRAFT',
            to_status: 'OPEN',
            data: JSON.stringify({ seed: true }),
          },
        ]),
      )
      .execute();
  }
  return inserted.length;
}
