/**
 * Test fixtures. Tests may insert rows at an arbitrary status directly (they're outside src/),
 * so every transition in §16 can be exercised from its "from" state.
 */
import { sql } from 'kysely';
import { rupees } from '@dastras/shared';
import type { DB } from '../../src/db/client';

let phoneSeq = 5_000_000;

export async function makeUser(db: DB, first = 'Test'): Promise<string> {
  phoneSeq += 1;
  const row = await db
    .insertInto('users')
    .values({ phone: `+92300${phoneSeq}`, first_name: first, last_name: 'User' })
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}

const G11 = sql`ST_SetSRID(ST_MakePoint(72.995, 33.6686), 4326)::geography`;

export async function makeTask(
  db: DB,
  p: {
    ownerId: string;
    taskerId?: string | null;
    status?: string;
    budget?: number;
    price?: number;
    fee?: number;
    rate?: number;
    disputedFrom?: string;
  },
): Promise<string> {
  const row = await db
    .insertInto('tasks')
    .values({
      owner_id: p.ownerId,
      title: 'Fix leaking kitchen tap',
      details: 'The kitchen tap has been leaking for two days and needs a new washer.',
      budget: p.budget ?? rupees(2500),
      area_text: 'G-11, Islamabad',
      address_text: 'House 12, Street 4, G-11/3, Islamabad',
      geo: G11,
      tasker_id: p.taskerId ?? null,
      price_current: p.price ?? null,
      connection_fee: p.fee ?? null,
      tasker_fee_rate: p.rate ?? null,
      disputed_from_status: (p.disputedFrom as 'ASSIGNED' | 'COMPLETED' | undefined) ?? null,
      ...(p.status ? { status: p.status as never } : {}),
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}
