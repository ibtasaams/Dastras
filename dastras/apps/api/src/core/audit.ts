/** Every admin action writes to audit_log (CLAUDE.md rule 9): who, what, before, after, why. */
import type { Kysely } from 'kysely';
import type { Database } from '../db/types';
import { DomainError } from './errors';

export async function audit(
  db: Kysely<Database>,
  p: {
    adminId: string;
    action: string;
    target: string;
    before?: unknown;
    after?: unknown;
    reason: string;
  },
): Promise<void> {
  if (!p.reason?.trim())
    throw new DomainError('REASON_REQUIRED', 'Add a reason for this action.', 422);
  await db
    .insertInto('audit_log')
    .values({
      admin_id: p.adminId,
      action: p.action,
      target: p.target,
      before: p.before === undefined ? null : JSON.stringify(p.before),
      after: p.after === undefined ? null : JSON.stringify(p.after),
      reason: p.reason.trim(),
    })
    .execute();
}
