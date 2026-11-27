import { randomUUID } from 'node:crypto';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { sql } from 'kysely';
import { API_PREFIX, type HealthResponse } from '@dastras/shared';
import { logger } from '../lib/logger';
import { errorHandler, notFound } from '../core/errors';
import { makeAuth } from '../core/auth';
import { moduleRouters } from '../modules';
import type { AppDeps, Ctx } from './context';

export type { AppDeps, AppConfig, Ctx } from './context';

async function check(fn: () => Promise<unknown>, timeoutMs = 8000): Promise<'ok' | 'error'> {
  try {
    await Promise.race([
      fn(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), timeoutMs)),
    ]);
    return 'ok';
  } catch {
    return 'error';
  }
}

export function createApp(deps: AppDeps): Express {
  const ctx: Ctx = { ...deps, auth: makeAuth(deps.db, deps.config.jwtAccessSecret) };
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const incoming = req.headers['x-request-id'];
        const id = typeof incoming === 'string' && incoming.length <= 64 ? incoming : randomUUID();
        res.setHeader('x-request-id', id);
        return id;
      },
      autoLogging: { ignore: (req) => req.url?.endsWith('/health') ?? false },
    }),
  );
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors({ origin: deps.config.webOrigin, credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  // Public uploads (task photos, avatars). Private documents are never served from here.
  app.use('/uploads', express.static(deps.config.uploadDir, { maxAge: '7d', fallthrough: false }));

  const api = express.Router();

  api.get('/health', async (_req, res) => {
    const [db, redis] = await Promise.all([
      check(() => sql`select 1`.execute(deps.db)),
      check(() => deps.kv.ping()),
    ]);
    const body: HealthResponse = {
      status: db === 'ok' && redis === 'ok' ? 'ok' : 'degraded',
      db,
      redis,
      time: new Date().toISOString(),
    };
    res.status(body.status === 'ok' ? 200 : 503).json(body);
  });

  for (const [path, router] of moduleRouters(ctx)) {
    api.use(path, router);
  }

  app.use(API_PREFIX, api);
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
