/**
 * Outbox dispatcher (§19.10, CLAUDE.md rule 10).
 * Claims outbox rows with SELECT … FOR UPDATE SKIP LOCKED, maps each event to notifications via
 * the §21 table, checks prefs + an SMS token bucket, inserts notifications (dedupe key makes a
 * retried row harmless), and emits socket events after COMMIT. Failures back off and retry.
 */
import { sql } from 'kysely';
import type { DB } from '../../db/client';
import type { KV } from '../../lib/kv';
import type { SmsAdapter } from '../../adapters/sms';
import { logger } from '../../lib/logger';
import { LIVE_EVENTS, TEMPLATES, type Channel, type Note, type PrefType } from './templates';

export type Emit = (room: string, event: string, data: unknown) => void;

const BATCH = 25;
const MAX_ATTEMPTS = 8;
const SMS_WINDOW_S = 10 * 60;
/** §19.10: max 1 SMS per user per 10 minutes, except OTP (not sent here) and payments. */
const SMS_UNLIMITED: PrefType[] = ['payments'];
const DEFAULT_SMS_ON: PrefType[] = ['payments', 'account'];

async function allowed(
  db: DB,
  userId: string,
  prefType: PrefType,
  channel: Channel,
): Promise<boolean> {
  const pref = await db
    .selectFrom('notification_prefs')
    .select('enabled')
    .where('user_id', '=', userId)
    .where('type', '=', prefType)
    .where('channel', '=', channel)
    .executeTakeFirst();
  if (pref) return pref.enabled;
  return channel !== 'sms' || DEFAULT_SMS_ON.includes(prefType);
}

export class OutboxDispatcher {
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly db: DB,
    private readonly kv: KV,
    private readonly sms: SmsAdapter,
    private readonly emit: Emit,
  ) {}

  start(intervalMs = 1000): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.drain(), intervalMs);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Process batches until the outbox is empty (or a batch fails). Returns rows processed. */
  async drain(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let total = 0;
    try {
      for (;;) {
        const n = await this.tick();
        total += n;
        if (n < BATCH) break;
      }
    } catch (err) {
      logger.error({ err: (err as Error).message }, 'outbox drain failed');
    } finally {
      this.running = false;
    }
    return total;
  }

  async tick(): Promise<number> {
    const emits: { room: string; event: string; data: unknown }[] = [];
    const sms: { to: string; body: string }[] = [];

    const count = await this.db.transaction().execute(async (trx) => {
      const rows = await sql<{
        id: string;
        event: string;
        payload: Record<string, unknown>;
        attempts: number;
      }>`
        SELECT id, event, payload, attempts FROM outbox
        WHERE processed_at IS NULL AND available_at <= now()
        ORDER BY id LIMIT ${BATCH}
        FOR UPDATE SKIP LOCKED`.execute(trx);

      for (const row of rows.rows) {
        // A savepoint per row: one bad row rolls back alone instead of aborting the batch.
        await sql`SAVEPOINT outbox_row`.execute(trx);
        const rowEmits: typeof emits = [];
        const rowSms: typeof sms = [];
        try {
          const notes: Note[] =
            (await TEMPLATES[row.event]?.(trx as unknown as DB, row.payload, row.id)) ?? [];
          for (const n of notes) {
            if (!n.userId) continue;
            if (
              n.channels.includes('in_app') &&
              (await allowed(trx as unknown as DB, n.userId, n.prefType, 'in_app'))
            ) {
              const inserted = await trx
                .insertInto('notifications')
                .values({
                  user_id: n.userId,
                  type: n.type,
                  title: n.title,
                  body: n.body,
                  link: n.link,
                  dedupe_key: n.dedupeKey,
                })
                .onConflict((oc) => oc.column('dedupe_key').doNothing())
                .returningAll()
                .executeTakeFirst();
              if (inserted)
                rowEmits.push({
                  room: `user:${n.userId}`,
                  event: 'notification:new',
                  data: inserted,
                });
            }
            if (
              n.channels.includes('sms') &&
              (await allowed(trx as unknown as DB, n.userId, n.prefType, 'sms'))
            ) {
              const ok =
                SMS_UNLIMITED.includes(n.prefType) ||
                (await this.kv.setNx(`sms-bucket:${n.userId}`, '1', SMS_WINDOW_S));
              if (ok) {
                const phone = await trx
                  .selectFrom('users')
                  .select('phone')
                  .where('id', '=', n.userId)
                  .executeTakeFirst();
                if (phone) rowSms.push({ to: phone.phone, body: `Dastras: ${n.title}` });
              }
            }
            if (
              n.channels.includes('email') &&
              (await allowed(trx as unknown as DB, n.userId, n.prefType, 'email'))
            ) {
              logger.info({ userId: n.userId, type: n.type }, `[EMAIL] ${n.title}`);
            }
          }
          for (const live of LIVE_EVENTS[row.event]?.(row.payload) ?? []) rowEmits.push(live);
          await trx
            .updateTable('outbox')
            .set({ processed_at: new Date(), attempts: row.attempts + 1, last_error: null })
            .where('id', '=', row.id)
            .execute();
          await sql`RELEASE SAVEPOINT outbox_row`.execute(trx);
          emits.push(...rowEmits);
          sms.push(...rowSms);
        } catch (err) {
          await sql`ROLLBACK TO SAVEPOINT outbox_row`.execute(trx);
          const attempts = row.attempts + 1;
          const delayS = Math.min(3600, 2 ** attempts);
          logger.warn(
            { id: row.id, event: row.event, err: (err as Error).message },
            'outbox row failed',
          );
          await trx
            .updateTable('outbox')
            .set({
              attempts,
              last_error: (err as Error).message.slice(0, 500),
              available_at: new Date(Date.now() + delayS * 1000),
              ...(attempts >= MAX_ATTEMPTS ? { processed_at: new Date() } : {}),
            })
            .where('id', '=', row.id)
            .execute();
        }
      }
      return rows.rows.length;
    });

    // Side effects only after COMMIT.
    for (const e of emits) this.emit(e.room, e.event, e.data);
    for (const m of sms) await this.sms.send(m.to, m.body).catch(() => undefined);
    return count;
  }
}
