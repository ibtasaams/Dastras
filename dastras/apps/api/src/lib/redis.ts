import { Redis } from 'ioredis';

/** One Redis client per process role. Works with Upstash (rediss://) and local redis://. */
export function createRedis(url: string, name = 'main'): Redis {
  return new Redis(url, {
    connectionName: `dastras-${name}`,
    lazyConnect: true,
    maxRetriesPerRequest: 3,
    enableReadyCheck: true,
  });
}

export type { Redis };
