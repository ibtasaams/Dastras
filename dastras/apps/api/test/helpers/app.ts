import {
  Kysely,
  DummyDriver,
  PostgresAdapter,
  PostgresIntrospector,
  PostgresQueryCompiler,
} from 'kysely';
import type { Database } from '../../src/db/types';
import type { DB } from '../../src/db/client';
import { createApp, type AppConfig } from '../../src/http/app';
import { MemoryKV, type KV } from '../../src/lib/kv';
import { ConsoleSms } from '../../src/adapters/sms';
import type { StorageAdapter } from '../../src/adapters/storage';

export const TEST_CONFIG: AppConfig = {
  nodeEnv: 'test',
  webOrigin: 'http://localhost:3000',
  jwtAccessSecret: 'test-access-secret-0123456789',
  jwtRefreshSecret: 'test-refresh-secret-0123456789',
  otpTestMode: true,
  cookieSecure: false,
  uploadDir: './uploads-test',
};

/** A Kysely instance that never touches a database (every query returns no rows). */
export function dummyDb(): DB {
  return new Kysely<Database>({
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () => new DummyDriver(),
      createIntrospector: (db) => new PostgresIntrospector(db),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    },
  });
}

export const memoryStorage = (): StorageAdapter & { files: Map<string, Buffer> } => {
  const files = new Map<string, Buffer>();
  return {
    files,
    async put(visibility, data, ext) {
      const key = `${files.size + 1}.${ext}`;
      files.set(key, data);
      return { key, url: visibility === 'public' ? `http://localhost:4000/uploads/${key}` : null };
    },
    async readPrivate(key) {
      const f = files.get(key);
      if (!f) throw new Error('missing');
      return f;
    },
  };
};

export function testApp(opts: { db?: DB; kv?: KV; config?: Partial<AppConfig> } = {}) {
  const sms = new ConsoleSms();
  const kv = opts.kv ?? new MemoryKV();
  const storage = memoryStorage();
  const app = createApp({
    db: opts.db ?? dummyDb(),
    kv,
    sms,
    storage,
    config: { ...TEST_CONFIG, ...opts.config },
  });
  return { app, sms, kv, storage };
}
