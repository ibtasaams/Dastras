/**
 * S09 settings tabs (Phase 10): payout method, payment methods, close account.
 *  GET    /me/payment-methods                 wallet balance + saved methods
 *  POST   /me/payout-methods {provider, account}   Easypaisa / JazzCash / bank IBAN (stored masked)
 *  DELETE /me/payment-methods/:id
 *  GET    /me/close-check                     what blocks closing (S09 rule)
 *  POST   /me/close {code}                    OTP-confirmed close → AccountMachine close
 *
 * Demo: money still moves through the MockWallet. A saved payout destination is stored masked
 * (last 4 only, never the full number) for when a licensed partner is connected.
 */
import { createHash } from 'node:crypto';
import { Router } from 'express';
import { sql } from 'kysely';
import { z } from 'zod';
import type { Ctx } from '../../http/context';
import type { DB } from '../../db/client';
import { ah } from '../../core/auth';
import { DomainError } from '../../core/errors';
import { transitionAccount } from '../../core/state';
import { OtpService } from '../auth/otp';
import { cancelOpenTask } from '../tasks/service';
import { withdrawOffer } from '../offers/service';
import { Accounts, owed } from '../payments/ledger';
import { MockWallet } from '../payments/mock-wallet';

const PROVIDERS = { easypaisa: 'Easypaisa', jazzcash: 'JazzCash', bank: 'Bank account' } as const;

const PayoutMethodSchema = z
  .object({
    provider: z.enum(['easypaisa', 'jazzcash', 'bank']),
    account: z.string().trim().min(8).max(34),
  })
  .superRefine((v, ctx) => {
    const a = v.account.replace(/[\s-]/g, '').toUpperCase();
    if (v.provider === 'bank' ? !/^PK\d{2}[A-Z]{4}\d{16}$/.test(a) : !/^(\+92|0)3\d{9}$/.test(a))
      ctx.addIssue({
        code: 'custom',
        path: ['account'],
        message:
          v.provider === 'bank'
            ? 'Enter a Pakistani IBAN (PK + 22 characters)'
            : 'Enter the mobile wallet number (03xx…)',
      });
  });

export async function closeCheck(db: DB, userId: string): Promise<string[]> {
  const reasons: string[] = [];
  const active = await db
    .selectFrom('tasks')
    .select(sql<number>`count(*)::int`.as('n'))
    .where((eb) => eb.or([eb('owner_id', '=', userId), eb('tasker_id', '=', userId)]))
    .where('status', 'in', ['ASSIGNED', 'COMPLETED', 'DISPUTED'])
    .executeTakeFirstOrThrow();
  if (active.n > 0)
    reasons.push(`You have ${active.n} task(s) in progress. Finish or cancel them first.`);
  const payable = await owed(db, Accounts.payable(userId));
  if (payable > 0) reasons.push('You have earnings waiting to be paid out.');
  if (payable < 0) reasons.push('You owe a cancellation fee. It must be settled first.');
  const credit = await owed(db, Accounts.credit(userId));
  if (credit > 0) reasons.push('You have Dastras credit left. Use it or ask Support to refund it.');
  return reasons;
}

export function accountRouter(ctx: Ctx): Router {
  const { db, auth, kv, sms, config } = ctx;
  const otp = new OtpService(kv, sms, config.jwtRefreshSecret, config.otpTestMode);
  const router = Router();

  router.get(
    '/me/payment-methods',
    auth.requireAuth,
    ah(async (req, res) => {
      const uid = req.user!.id;
      const rows = await db
        .selectFrom('payment_methods')
        .select(['id', 'provider', 'label', 'kind', 'is_default', 'created_at'])
        .where('user_id', '=', uid)
        .orderBy('created_at', 'desc')
        .execute();
      res.json({
        wallet: {
          provider: 'Dastras Wallet (demo)',
          balance: await new MockWallet(db).balance(uid),
        },
        credit: Math.max(0, await owed(db, Accounts.credit(uid))),
        methods: rows.map((r) => ({
          id: r.id,
          provider: r.provider,
          label: r.label,
          kind: r.kind,
          isDefault: r.is_default,
          createdAt: r.created_at.toISOString(),
        })),
      });
    }),
  );

  router.post(
    '/me/payout-methods',
    auth.requireAuth,
    ah(async (req, res) => {
      const body = PayoutMethodSchema.parse(req.body);
      const uid = req.user!.id;
      const clean = body.account.replace(/[\s-]/g, '').toUpperCase();
      const label = `${PROVIDERS[body.provider]} ••••${clean.slice(-4)}`;
      // Store a one-way fingerprint, never the number itself.
      const token = `fp:${createHash('sha256').update(`${uid}:${clean}`).digest('hex').slice(0, 32)}`;
      await db.transaction().execute(async (trx) => {
        await trx
          .updateTable('payment_methods')
          .set({ is_default: false })
          .where('user_id', '=', uid)
          .where('kind', '=', 'payout')
          .execute();
        await trx
          .insertInto('payment_methods')
          .values({
            user_id: uid,
            provider: body.provider,
            token,
            label,
            kind: 'payout',
            is_default: true,
          })
          .execute();
      });
      res.status(201).json({ label });
    }),
  );

  router.delete(
    '/me/payment-methods/:id',
    auth.requireAuth,
    ah(async (req, res) => {
      const r = await db
        .deleteFrom('payment_methods')
        .where('id', '=', z.string().uuid().parse(req.params.id))
        .where('user_id', '=', req.user!.id)
        .executeTakeFirst();
      if (!r.numDeletedRows) throw new DomainError('NOT_FOUND', 'Not found', 404);
      res.status(204).end();
    }),
  );

  router.get(
    '/me/close-check',
    auth.requireAuth,
    ah(async (req, res) => {
      const reasons = await closeCheck(db, req.user!.id);
      res.json({ canClose: reasons.length === 0, reasons });
    }),
  );

  router.post(
    '/me/close/send-code',
    auth.requireAuth,
    ah(async (req, res) => {
      const u = await db
        .selectFrom('users')
        .select('phone')
        .where('id', '=', req.user!.id)
        .executeTakeFirstOrThrow();
      await otp.send(u.phone);
      res.status(204).end();
    }),
  );

  router.post(
    '/me/close',
    auth.requireAuth,
    ah(async (req, res) => {
      const { code } = z.object({ code: z.string().regex(/^\d{6}$/) }).parse(req.body);
      const uid = req.user!.id;
      const reasons = await closeCheck(db, uid);
      if (reasons.length)
        throw new DomainError('CANNOT_CLOSE', reasons.join(' '), 409, { reasons });
      const u = await db
        .selectFrom('users')
        .select('phone')
        .where('id', '=', uid)
        .executeTakeFirstOrThrow();
      await otp.verify(u.phone, code);
      // Nothing live may outlive the account: cancel open tasks, withdraw pending offers.
      const open = await db
        .selectFrom('tasks')
        .select('id')
        .where('owner_id', '=', uid)
        .where('status', '=', 'OPEN')
        .execute();
      for (const t of open) await cancelOpenTask(db, t.id, uid);
      const offers = await db
        .selectFrom('offers')
        .select('id')
        .where('tasker_id', '=', uid)
        .where('status', '=', 'PENDING')
        .execute();
      for (const o of offers) await withdrawOffer(db, o.id, uid);
      await db.transaction().execute(async (trx) => {
        // Anonymise: reviews and history stay, personal details go. The phone stays (unique,
        // checked format) so the number can't silently re-open the closed account.
        await transitionAccount(
          trx,
          uid,
          'close',
          { id: uid, role: 'user' },
          {
            set: { first_name: 'Closed', last_name: 'account', email: null, avatar_url: null },
          },
        );
        await trx
          .updateTable('tasker_profiles')
          .set({ bio: null, portfolio_urls: [] })
          .where('user_id', '=', uid)
          .execute();
        await trx.deleteFrom('task_alerts').where('user_id', '=', uid).execute();
        await trx.deleteFrom('payment_methods').where('user_id', '=', uid).execute();
        await trx
          .updateTable('refresh_tokens')
          .set({ revoked_at: new Date() })
          .where('user_id', '=', uid)
          .where('revoked_at', 'is', null)
          .execute();
      });
      res.status(204).end();
    }),
  );

  return router;
}
