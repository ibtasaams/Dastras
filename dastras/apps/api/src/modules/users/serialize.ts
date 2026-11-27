import type { SessionUser, StaffRole } from '@dastras/shared';
import type { DB } from '../../db/client';
import { DomainError } from '../../core/errors';

/** "Ayesha K." — public display name (no full surname, §10 S05). */
export function displayName(first: string | null, last: string | null): string {
  const f = first?.trim() || 'Dastras member';
  const l = last?.trim();
  return l ? `${f} ${l[0]!.toUpperCase()}.` : f;
}

export async function loadSessionUser(db: DB, userId: string): Promise<SessionUser> {
  const row = await db
    .selectFrom('users')
    .leftJoin('tasker_profiles as tp', 'tp.user_id', 'users.id')
    .select([
      'users.id',
      'users.phone',
      'users.first_name',
      'users.last_name',
      'users.email',
      'users.avatar_url',
      'users.area_text',
      'users.city',
      'users.locale',
      'users.status',
      'users.roles',
      'users.intent',
      'users.onboarded_at',
      'tp.setup_completed_at',
    ])
    .where('users.id', '=', userId)
    .executeTakeFirst();
  if (!row) throw new DomainError('NOT_FOUND', 'User not found', 404);
  return {
    id: row.id,
    phone: row.phone,
    firstName: row.first_name,
    lastName: row.last_name,
    email: row.email,
    avatarUrl: row.avatar_url,
    areaText: row.area_text,
    city: row.city,
    locale: row.locale,
    status: row.status,
    roles: row.roles as StaffRole[],
    intent: row.intent,
    onboarded: row.onboarded_at !== null,
    taskerSetupDone: row.setup_completed_at !== null && row.avatar_url !== null,
  };
}
