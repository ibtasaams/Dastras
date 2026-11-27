import { createServer } from 'node:http';
import { env } from './config/env';
import { createDb, createPool } from './db/client';
import { createApp } from './http/app';
import { logger } from './lib/logger';
import { createRedis } from './lib/redis';

async function main(): Promise<void> {
  const cfg = env();
  const pool = createPool(cfg.DATABASE_URL);
  const db = createDb(pool);
  const redis = createRedis(cfg.REDIS_URL, 'api');
  redis.on('error', (err) => logger.warn({ err: err.message }, 'redis error'));
  await redis
    .connect()
    .catch((err: Error) => logger.warn({ err: err.message }, 'redis connect failed'));

  const app = createApp({ db, redis, webOrigin: cfg.WEB_ORIGIN });
  const server = createServer(app);
  server.listen(cfg.PORT, () => logger.info(`api listening on http://localhost:${cfg.PORT}`));

  const shutdown = async (signal: string) => {
    logger.info(`${signal} received, shutting down`);
    server.close();
    await Promise.allSettled([db.destroy(), redis.quit()]);
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err: unknown) => {
  logger.fatal((err as Error).message);
  process.exit(1);
});
