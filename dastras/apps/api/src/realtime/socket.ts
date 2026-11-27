/**
 * Socket.IO (§22 Realtime): rooms user:{id}, task:{id}, conversation:{id}.
 * Auth by access token on connect; joining a room is checked server-side.
 */
import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import type { DB } from '../db/client';
import { verifyAccess } from '../modules/auth/tokens';
import { logger } from '../lib/logger';
import { createRedis } from '../lib/redis';
import type { Emit } from '../modules/notifications/dispatcher';

export async function canJoin(db: DB, userId: string, room: string): Promise<boolean> {
  const [kind, id] = room.split(':');
  if (!id || !/^[0-9a-f-]{36}$/.test(id)) return false;
  if (kind === 'conversation') {
    const c = await db
      .selectFrom('conversations')
      .select(['user_low', 'user_high'])
      .where('id', '=', id)
      .executeTakeFirst();
    return !!c && (c.user_low === userId || c.user_high === userId);
  }
  if (kind === 'task') {
    const t = await db
      .selectFrom('tasks')
      .select(['owner_id', 'tasker_id', 'status', 'is_private'])
      .where('id', '=', id)
      .executeTakeFirst();
    if (!t) return false;
    if (t.status === 'DRAFT' || t.is_private)
      return t.owner_id === userId || t.tasker_id === userId;
    return true; // task rooms only carry "something changed, refetch" signals
  }
  return false;
}

export async function createSocketServer(
  http: HttpServer,
  opts: { db: DB; accessSecret: string; webOrigin: string; redisUrl?: string },
): Promise<{ io: Server; emit: Emit }> {
  const io = new Server(http, {
    cors: { origin: opts.webOrigin, credentials: true },
    path: '/socket.io',
  });

  if (opts.redisUrl) {
    const pub = createRedis(opts.redisUrl, 'sio-pub');
    const sub = pub.duplicate();
    await Promise.all([pub.connect(), sub.connect()]).catch((err: Error) =>
      logger.warn({ err: err.message }, 'socket redis adapter unavailable'),
    );
    io.adapter(createAdapter(pub, sub));
  }

  io.use((socket, next) => {
    try {
      const token = (socket.handshake.auth as { token?: string } | undefined)?.token;
      if (!token) return next(new Error('UNAUTHENTICATED'));
      socket.data.userId = verifyAccess(opts.accessSecret, token).sub;
      next();
    } catch {
      next(new Error('UNAUTHENTICATED'));
    }
  });

  io.on('connection', (socket) => {
    const userId = socket.data.userId as string;
    void socket.join(`user:${userId}`);

    socket.on('join', async (room: unknown, ack?: (ok: boolean) => void) => {
      const ok =
        typeof room === 'string' && (await canJoin(opts.db, userId, room).catch(() => false));
      if (ok) await socket.join(room as string);
      ack?.(ok);
    });
    socket.on('leave', (room: unknown) => {
      if (typeof room === 'string') void socket.leave(room);
    });
  });

  const emit: Emit = (room, event, data) => {
    io.to(room).emit(event, data);
  };
  return { io, emit };
}
