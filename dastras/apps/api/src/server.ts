import { createServer } from 'node:http';
import path from 'node:path';
import { env } from './config/env';
import { createDb, createPool } from './db/client';
import { createApp } from './http/app';
import { logger } from './lib/logger';
import { createRedis, type Redis } from './lib/redis';
import { MemoryKV, RedisKV, type KV } from './lib/kv';
import { LocalDiskStorage } from './adapters/storage';
import { ConsoleSms } from './adapters/sms';

async function main(): Promise<void> {
  const cfg = env();
  const pool = createPool(cfg.DATABASE_URL);
  const db = createDb(pool);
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

  const uploadDir = path.resolve(cfg.UPLOAD_DIR);
  const app = createApp({
    db,
    kv,
    storage: new LocalDiskStorage(
      uploadDir,
      path.resolve(cfg.PRIVATE_UPLOAD_DIR),
      cfg.PUBLIC_API_URL,
    ),
    sms: new ConsoleSms(),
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
  server.listen(cfg.PORT, () => {
    logger.info(`api listening on http://localhost:${cfg.PORT}`);
    if (cfg.OTP_TEST_MODE) logger.warn('OTP_TEST_MODE is on: code 123456 works for every number');
  });

  const shutdown = async (signal: string) => {
    logger.info(`${signal} received, shutting down`);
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
