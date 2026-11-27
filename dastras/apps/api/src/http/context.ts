import type { DB } from '../db/client';
import type { KV } from '../lib/kv';
import type { StorageAdapter } from '../adapters/storage';
import type { SmsAdapter } from '../adapters/sms';
import type { Auth } from '../core/auth';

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
}

/** What every module router receives. */
export interface Ctx extends AppDeps {
  auth: Auth;
}
