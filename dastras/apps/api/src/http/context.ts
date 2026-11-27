import type { DB } from '../db/client';
import type { KV } from '../lib/kv';
import type { StorageAdapter } from '../adapters/storage';
import type { SmsAdapter } from '../adapters/sms';
import type { Auth } from '../core/auth';

/** Emit to a Socket.IO room (no-op in tests). */
export type Emit = (room: string, event: string, data: unknown) => void;

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  webOrigin: string;
  jwtAccessSecret: string;
  jwtRefreshSecret: string;
  otpTestMode: boolean;
  cookieSecure: boolean;
  uploadDir: string;
}

export interface AppDeps {
  db: DB;
  kv: KV;
  storage: StorageAdapter;
  sms: SmsAdapter;
  config: AppConfig;
  /** Real-time emitter; set once the HTTP server exists. */
  emit?: Emit;
}

/** What every module router receives. */
export interface Ctx extends AppDeps {
  auth: Auth;
}
