/**
 * The small slice of Redis the app needs (OTP TTLs, rate limits, locks). Production uses Redis;
 * tests use MemoryKV so rate-limit and lockout rules are tested without a server.
 */
import type { Redis } from 'ioredis';

export interface KV {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  /** Set only if absent. Returns true when set. */
  setNx(key: string, value: string, ttlSeconds: number): Promise<boolean>;
  /** Increment; when the key is new, give it ttlSeconds. Returns the new value. */
  incr(key: string, ttlSeconds: number): Promise<number>;
  ttl(key: string): Promise<number>;
  del(...keys: string[]): Promise<void>;
  ping(): Promise<string>;
}

export class RedisKV implements KV {
  constructor(readonly redis: Redis) {}
  get(key: string) {
    return this.redis.get(key);
  }
  async set(key: string, value: string, ttlSeconds: number) {
    await this.redis.set(key, value, 'EX', ttlSeconds);
  }
  async setNx(key: string, value: string, ttlSeconds: number) {
    return (await this.redis.set(key, value, 'EX', ttlSeconds, 'NX')) === 'OK';
  }
  async incr(key: string, ttlSeconds: number) {
    const [[, n]] = (await this.redis.multi().incr(key).expire(key, ttlSeconds, 'NX').exec()) as [
      [unknown, number],
    ];
    return n;
  }
  ttl(key: string) {
    return this.redis.ttl(key);
  }
  async del(...keys: string[]) {
    if (keys.length) await this.redis.del(...keys);
  }
  ping() {
    return this.redis.ping();
  }
}

export class MemoryKV implements KV {
  private store = new Map<string, { value: string; expiresAt: number }>();
  /** Lets tests move time forward. */
  now = () => Date.now();

  private live(key: string) {
    const e = this.store.get(key);
    if (e && e.expiresAt <= this.now()) {
      this.store.delete(key);
      return undefined;
    }
    return e;
  }
  async get(key: string) {
    return this.live(key)?.value ?? null;
  }
  async set(key: string, value: string, ttlSeconds: number) {
    this.store.set(key, { value, expiresAt: this.now() + ttlSeconds * 1000 });
  }
  async setNx(key: string, value: string, ttlSeconds: number) {
    if (this.live(key)) return false;
    await this.set(key, value, ttlSeconds);
    return true;
  }
  async incr(key: string, ttlSeconds: number) {
    const e = this.live(key);
    const n = (e ? Number(e.value) : 0) + 1;
    this.store.set(key, {
      value: String(n),
      expiresAt: e?.expiresAt ?? this.now() + ttlSeconds * 1000,
    });
    return n;
  }
  async ttl(key: string) {
    const e = this.live(key);
    return e ? Math.ceil((e.expiresAt - this.now()) / 1000) : -2;
  }
  async del(...keys: string[]) {
    for (const k of keys) this.store.delete(k);
  }
  async ping() {
    return 'PONG';
  }
}
