/**
 * Demo clean-up (pnpm db:demo-clean): end-to-end runs post real tasks into the app database.
 * This cancels every OPEN task that isn't one of the seeded demo tasks, through the normal
 * owner-cancel transition (no rows are deleted; the ledger and history stay intact), then
 * re-runs the idempotent seed so the demo data is fresh.
 */
import { sql } from 'kysely';
import { createDb, createPool } from '../src/db/client';
import { seedAll } from '../src/db/seed';
import { seedDemoAvatars } from '../src/db/seed-avatars';
import { cancelOpenTask } from '../src/modules/tasks/service';

const SEED_PREFIX = '00000000-0000-4000-8000-';

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL is not set.');
    process.exit(1);
  }
  const db = createDb(createPool(url, 4));
  try {
    const junk = await db
      .selectFrom('tasks')
      .select(['id', 'owner_id', 'title'])
      .where('status', '=', 'OPEN')
      .where(sql`id::text`, 'not like', `${SEED_PREFIX}%`)
      .execute();
    let done = 0;
    for (const t of junk) {
      try {
        await cancelOpenTask(db, t.id, t.owner_id);
        done++;
      } catch (err) {
        console.warn(`skip ${t.id} (${t.title}): ${(err as Error).message}`);
      }
    }
    console.log(`demo-clean: cancelled ${done} of ${junk.length} non-demo open tasks`);
    const { tasks } = await seedAll(db, { demoTasks: true });
    await seedDemoAvatars(
      db,
      process.env.UPLOAD_DIR ?? './uploads',
      process.env.PUBLIC_API_URL ?? 'http://localhost:4000',
    );
    console.log(`demo-clean: seed re-run (${tasks} new demo tasks)`);
  } finally {
    await db.destroy();
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
