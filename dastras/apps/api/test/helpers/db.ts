import { sql } from 'kysely';
import { describe } from 'vitest';
import { createDb, createPool, type DB } from '../../src/db/client';
import { seedAll } from '../../src/db/seed';

export const TEST_DB_URL = process.env.DATABASE_URL_TEST;
export const hasTestDb = !!TEST_DB_URL;

/** describe() that is skipped when no test database is configured. */
export const describeDb = hasTestDb ? describe : describe.skip;

export function openTestDb(): DB {
  if (!TEST_DB_URL) throw new Error('DATABASE_URL_TEST is not set');
  return createDb(createPool(TEST_DB_URL, 12));
}

const KEEP = new Set(['schema_migrations', 'spatial_ref_sys']);

/** Wipe every table (TRUNCATE bypasses the ledger's row triggers) and re-seed. */
export async function resetDb(db: DB) {
  const tables = await sql<{ tablename: string }>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public'`.execute(db);
  const names = tables.rows.map((r) => r.tablename).filter((t) => !KEEP.has(t));
  if (names.length) {
    await sql`TRUNCATE ${sql.join(names.map((n) => sql.table(n)))} RESTART IDENTITY CASCADE`.execute(
      db,
    );
  }
  return seedAll(db);
}
