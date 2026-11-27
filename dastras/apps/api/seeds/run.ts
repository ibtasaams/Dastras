/**
 * Seed runner (pnpm db:seed). Idempotent: safe to run repeatedly.
 */
import { createDb, createPool } from '../src/db/client';
import { seedAll } from '../src/db/seed';
import { seedDemoAvatars } from '../src/db/seed-avatars';

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL is not set. Copy apps/api/.env.example to apps/api/.env.');
    process.exit(1);
  }
  const db = createDb(createPool(url, 2));
  try {
    const { categories, users, tasks } = await seedAll(db, { demoTasks: true });
    await seedDemoAvatars(
      db,
      process.env.UPLOAD_DIR ?? './uploads',
      process.env.PUBLIC_API_URL ?? 'http://localhost:4000',
    );
    console.log(
      `seed: fee_rules v1, ${categories.size} categories, ${users.size} demo users (wallets funded), ${tasks} new demo tasks`,
    );
  } finally {
    await db.destroy();
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
