/**
 * Seed runner (pnpm db:seed). Idempotent: safe to run repeatedly.
 * Phase 1 adds fee_rules v1, categories and demo users.
 */
import pg from 'pg';

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL is not set. Copy apps/api/.env.example to apps/api/.env.');
    process.exit(1);
  }
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    console.log('seed: nothing to seed yet (Phase 1 adds fee_rules, categories and demo users)');
  } finally {
    await client.end();
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
