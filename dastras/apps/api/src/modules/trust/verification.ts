/**
 * Verification badges (S26 apply, A05 review, §16.5). Documents live in private storage.
 * Approving an ID check sets id_verified (badge on profiles) and releases payouts that were
 * HELD_ID (§5: ID before first payout). Police certificates expire after 12 months.
 */
import type { DB } from '../../db/client';
import { DomainError } from '../../core/errors';
import { enqueue } from '../../core/outbox';
import {
  SYSTEM,
  createVerification,
  transitionPayout,
  transitionVerification,
} from '../../core/state';

export type VerificationType = 'id' | 'police' | 'skill';

const DOCS_REQUIRED: Record<VerificationType, number> = { id: 3, police: 1, skill: 1 };

export async function applyForVerification(
  db: DB,
  p: {
    userId: string;
    type: VerificationType;
    docKeys: string[];
    cnicNumber?: string;
    certificateName?: string;
  },
): Promise<string> {
  if (p.docKeys.length < DOCS_REQUIRED[p.type]) {
    throw new DomainError(
      'DOCS_REQUIRED',
      p.type === 'id'
        ? 'Upload the CNIC front, the back and a selfie.'
        : 'Upload your certificate.',
      422,
    );
  }
  let last4: string | null = null;
  if (p.type === 'id') {
    const digits = (p.cnicNumber ?? '').replace(/\D/g, '');
    if (digits.length !== 13)
      throw new DomainError('BAD_CNIC', 'Enter your 13-digit CNIC number.', 422);
    last4 = digits.slice(-4); // only the last 4 digits are stored
  }
  return db.transaction().execute(async (trx) => {
    const pending = await trx
      .selectFrom('verifications')
      .select('id')
      .where('user_id', '=', p.userId)
      .where('type', '=', p.type)
      .where('status', '=', 'SUBMITTED')
      .executeTakeFirst();
    if (pending)
      throw new DomainError('ALREADY_SUBMITTED', 'This check is already waiting for review.', 409);
    const v = (await createVerification(
      trx,
      {
        user_id: p.userId,
        type: p.type,
        private_doc_keys: p.docKeys,
        cnic_last4: last4,
        details: JSON.stringify(p.certificateName ? { name: p.certificateName } : {}),
      },
      { id: p.userId, role: 'user' },
    )) as { id: string };
    return v.id;
  });
}

export async function decideVerification(
  db: DB,
  p: { id: string; adminId: string; approve: boolean; reason?: string },
): Promise<{ releasedPayouts: number }> {
  return db.transaction().execute(async (trx) => {
    const v = await trx
      .selectFrom('verifications')
      .selectAll()
      .where('id', '=', p.id)
      .forUpdate()
      .executeTakeFirst();
    if (!v) throw new DomainError('NOT_FOUND', 'Verification not found', 404);
    const admin = { id: p.adminId, role: 'admin' as const };
    if (!p.approve) {
      if (!p.reason?.trim())
        throw new DomainError('REASON_REQUIRED', 'Say why, so the user can fix it.', 422);
      await transitionVerification(trx, v.id, 'reject', admin, {
        set: { reviewer_id: p.adminId, reject_reason: p.reason },
      });
      await enqueue(trx, 'verification.decided', {
        userId: v.user_id,
        type: v.type,
        approved: false,
        reason: p.reason,
      });
      return { releasedPayouts: 0 };
    }
    const expires = v.type === 'police' ? new Date(Date.now() + 365 * 864e5) : null;
    await transitionVerification(trx, v.id, 'approve', admin, {
      set: { reviewer_id: p.adminId, expires_at: expires },
    });

    let releasedPayouts = 0;
    if (v.type === 'id' || v.type === 'police') {
      const col = v.type === 'id' ? 'id_verified' : 'police_verified';
      await trx
        .insertInto('tasker_profiles')
        .values({ user_id: v.user_id, [col]: true })
        .onConflict((oc) => oc.column('user_id').doUpdateSet({ [col]: true }))
        .execute();
    }
    if (v.type === 'id') {
      const held = await trx
        .selectFrom('payouts')
        .select('id')
        .where('tasker_id', '=', v.user_id)
        .where('status', '=', 'HELD_ID')
        .execute();
      for (const h of held) await transitionPayout(trx, h.id, 'id_verified', SYSTEM);
      releasedPayouts = held.length;
    }
    await enqueue(trx, 'verification.decided', { userId: v.user_id, type: v.type, approved: true });
    return { releasedPayouts };
  });
}
