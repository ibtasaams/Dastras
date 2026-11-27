import { existsSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

// Load apps/api/.env so DATABASE_URL_TEST is available to the tests.
if (existsSync('.env')) process.loadEnvFile('.env');
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'silent'; // the dev .env says info; tests stay quiet

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    globalSetup: ['test/global-setup.ts'],
    // One shared test database: run files one at a time.
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
