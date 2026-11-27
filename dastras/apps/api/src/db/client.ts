import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import type { Database } from './types';

// BIGINT (int8) → number, but only when it is a safe integer. Money must never lose precision.
pg.types.setTypeParser(20, (value: string) => {
  const n = Number(value);
  if (!Number.isSafeInteger(n))
    throw new RangeError(`int8 value ${value} exceeds safe integer range`);
  return n;
});
// NUMERIC stays a string on purpose: we never use it for money.
// DATE (1082) stays "YYYY-MM-DD": parsing it into a JS Date at local midnight shifts the day in PKT.
pg.types.setTypeParser(1082, (value: string) => value);

export type DB = Kysely<Database>;

export function createPool(connectionString: string, max = 10): pg.Pool {
  return new pg.Pool({
    connectionString,
    max,
    // The DB is ~280 ms away and a new TLS connection costs 1-3 s: keep pooled connections warm.
    idleTimeoutMillis: 10 * 60_000,
    keepAlive: true,
    connectionTimeoutMillis: 10_000,
  });
}

export function createDb(pool: pg.Pool): DB {
  return new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
}
