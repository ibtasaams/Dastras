import { migrate } from '../src/db/migrate';

/** Runs once before the suite: bring the test database schema up to date. */
export default async function setup(): Promise<void> {
  const url = process.env.DATABASE_URL_TEST;
  if (!url) {
    console.warn('\n[tests] DATABASE_URL_TEST is not set: database tests are SKIPPED.\n');
    return;
  }
  await migrate(url, () => undefined);
}
