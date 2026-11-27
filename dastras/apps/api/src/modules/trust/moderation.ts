/**
 * Store-original / show-masked / flag (CLAUDE.md rule 7). Callers pass user text through
 * `maskText`, save `masked` in the public column and `original` in the private one, then call
 * `flagHits` with the new row's id.
 */
import type { Kysely } from 'kysely';
import type { Database } from '../../db/types';
import { scan, type ScanResult } from './scan';

export interface Masked {
  masked: string;
  /** null when nothing was hidden (no need to keep a private copy). */
  original: string | null;
  scan: ScanResult;
}

export function maskText(text: string): Masked {
  const r = scan(text);
  return { masked: r.masked, original: r.changed ? r.original : null, scan: r };
}

export type FlagTarget = 'task' | 'offer' | 'question' | 'message' | 'review' | 'user';

/** One moderation_flags row per rule that fired (A04 queue). */
export async function flagHits(
  db: Kysely<Database>,
  p: {
    targetType: FlagTarget;
    targetId: string;
    taskId: string | null;
    authorId: string;
    results: ScanResult[];
  },
): Promise<void> {
  const rows = p.results
    .filter((r) => r.changed)
    .flatMap((r) =>
      r.hits.map((rule) => ({
        target_type: p.targetType,
        target_id: p.targetId,
        task_id: p.taskId,
        author_id: p.authorId,
        rule,
        excerpt: r.masked.slice(0, 500),
        original: r.original.slice(0, 2000),
      })),
    );
  if (rows.length) await db.insertInto('moderation_flags').values(rows).execute();
}

/** §19.8: a budget under the category's minimum is posted but queued for review. */
export async function flagLowballBudget(
  db: Kysely<Database>,
  p: { taskId: string; authorId: string; budget: number; categoryMin: number; title: string },
): Promise<void> {
  await db
    .insertInto('moderation_flags')
    .values({
      target_type: 'task',
      target_id: p.taskId,
      task_id: p.taskId,
      author_id: p.authorId,
      rule: 'lowball_budget',
      excerpt: `${p.title}: budget ${p.budget / 100} below category minimum ${p.categoryMin / 100}`,
    })
    .execute();
}
