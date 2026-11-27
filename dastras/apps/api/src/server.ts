import { createServer } from 'node:http';
import { sql } from 'kysely';
import path from 'node:path';
import { env } from './config/env';
import { createDb, createPool } from './db/client';
import { createApp } from './http/app';
import { logger } from './lib/logger';
import { createRedis, type Redis } from './lib/redis';
import { MemoryKV, RedisKV, type KV } from './lib/kv';
import { LocalDiskStorage } from './adapters/storage';
import { ConsoleSms } from './adapters/sms';
import { createSocketServer } from './realtime/socket';
import { OutboxDispatcher } from './modules/notifications/dispatcher';
import { JobRunner } from './modules/jobs';
import type { Emit } from './http/context';

async function main(): Promise<void> {
  const cfg = env();
  const pool = createPool(cfg.DATABASE_URL);
  const db = createDb(pool);
  // Warm the pool: each new TLS connection to the hosted DB costs 1-3 s, so pay it at boot.
  await Promise.allSettled(Array.from({ length: 8 }, () => sql`select 1`.execute(db)));
  let kv: KV;
  let redis: Redis | null = null;
  if (cfg.REDIS_URL) {
    redis = createRedis(cfg.REDIS_URL, 'api');
    redis.on('error', (err) => logger.warn({ err: err.message }, 'redis error'));
    await redis
      .connect()
      .catch((err: Error) => logger.warn({ err: err.message }, 'redis connect failed'));
    kv = new RedisKV(redis);
  } else {
    logger.warn('REDIS_URL is empty: using in-memory KV (single process, dev only)');
    kv = new MemoryKV();
  }

  // The socket emitter only exists once the HTTP server does; routes call it late-bound.
  let emit: Emit = () => undefined;
  const sms = new ConsoleSms();
  const uploadDir = path.resolve(cfg.UPLOAD_DIR);
  const app = createApp({
    db,
    kv,
    emit: (room, event, data) => emit(room, event, data),
    storage: new LocalDiskStorage(
      uploadDir,
      path.resolve(cfg.PRIVATE_UPLOAD_DIR),
      cfg.PUBLIC_API_URL,
    ),
    sms,
    config: {
      nodeEnv: cfg.NODE_ENV,
      webOrigin: cfg.WEB_ORIGIN,
      jwtAccessSecret: cfg.JWT_ACCESS_SECRET,
      jwtRefreshSecret: cfg.JWT_REFRESH_SECRET,
      otpTestMode: cfg.OTP_TEST_MODE,
      cookieSecure: cfg.NODE_ENV === 'production',
      uploadDir,
    },
  });
  const server = createServer(app);
  const realtime = await createSocketServer(server, {
    db,
    accessSecret: cfg.JWT_ACCESS_SECRET,
    webOrigin: cfg.WEB_ORIGIN,
    redisUrl: cfg.REDIS_URL || undefined,
  });
  emit = realtime.emit;
  // Outbox → notifications + socket events. Runs in this process because the socket server lives
  // here (no Redis needed for the demo). With REDIS_URL set it could move to worker.ts.
  const dispatcher = new OutboxDispatcher(db, kv, sms, realtime.emit);
  dispatcher.start(1000);
  // §20 timers: a once-a-minute sweeper (no Redis → no BullMQ; see modules/jobs).
  const jobs = new JobRunner(db, kv);
  jobs.start(60_000);
  server.listen(cfg.PORT, () => {
    logger.info(`api listening on http://localhost:${cfg.PORT}`);
    if (cfg.OTP_TEST_MODE) logger.warn('OTP_TEST_MODE is on: code 123456 works for every number');
  });

  const shutdown = async (signal: string) => {
    logger.info(`${signal} received, shutting down`);
    dispatcher.stop();
    jobs.stop();
    await realtime.io.close();
    server.close();
    await Promise.allSettled([db.destroy(), redis?.quit()]);
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err: unknown) => {
  logger.fatal((err as Error).message);
  process.exit(1);
});
