/**
 * Auth (§22, S07): POST /auth/otp/send · /auth/otp/verify · /auth/refresh · /auth/logout
 */
import { Router, type Request, type Response } from 'express';
import {
  OtpSendSchema,
  OtpVerifySchema,
  type AuthResponse,
  type OtpSendResponse,
} from '@dastras/shared';
import type { Ctx } from '../../http/context';
import { ah } from '../../core/auth';
import { DomainError } from '../../core/errors';
import { loadSessionUser } from '../users/serialize';
import { MOCK_WALLET_START_BALANCE, MockWallet } from '../payments/mock-wallet';
import { OtpService, RESEND_AFTER_S } from './otp';
import {
  REFRESH_COOKIE,
  REFRESH_TTL_MS,
  issueRefresh,
  revokeRefresh,
  rotateRefresh,
  signAccess,
} from './tokens';

export function authRouter(ctx: Ctx): Router {
  const { db, config } = ctx;
  const otp = new OtpService(ctx.kv, ctx.sms, config.jwtRefreshSecret, config.otpTestMode);
  const router = Router();

  const setCookie = (res: Response, raw: string) =>
    res.cookie(REFRESH_COOKIE, raw, {
      httpOnly: true,
      secure: config.cookieSecure,
      sameSite: 'lax',
      path: '/api/v1/auth',
      maxAge: REFRESH_TTL_MS,
    });
  const clearCookie = (res: Response) =>
    res.clearCookie(REFRESH_COOKIE, { path: '/api/v1/auth', httpOnly: true, sameSite: 'lax' });

  const findUser = (phone: string) =>
    db.selectFrom('users').select(['id', 'status']).where('phone', '=', phone).executeTakeFirst();

  async function session(req: Request, res: Response, userId: string, isNewUser: boolean) {
    const user = await loadSessionUser(db, userId);
    const refresh = await issueRefresh(db, userId, { userAgent: req.get('user-agent') });
    setCookie(res, refresh.raw);
    await db
      .updateTable('users')
      .set({ last_seen_at: new Date() })
      .where('id', '=', userId)
      .execute();
    const body: AuthResponse = {
      accessToken: signAccess(config.jwtAccessSecret, { sub: userId, roles: user.roles }),
      user,
      isNewUser,
    };
    return body;
  }

  router.post(
    '/otp/send',
    ah(async (req, res) => {
      const { phone } = OtpSendSchema.parse(req.body);
      const existing = await findUser(phone);
      if (existing && (existing.status === 'DEACTIVATED' || existing.status === 'CLOSED')) {
        throw new DomainError('ACCOUNT_CLOSED', 'This account is no longer active.', 403);
      }
      const { testCode } = await otp.send(phone);
      const body: OtpSendResponse = {
        sent: true,
        isNewUser: !existing,
        resendInSeconds: RESEND_AFTER_S,
        ...(testCode ? { testCode } : {}),
      };
      res.json(body);
    }),
  );

  router.post(
    '/otp/verify',
    ah(async (req, res) => {
      const { phone, code, acceptTerms } = OtpVerifySchema.parse(req.body);
      const existing = await findUser(phone);
      if (!existing && !acceptTerms) {
        throw new DomainError(
          'TERMS_REQUIRED',
          'Please accept the terms and privacy policy to sign up.',
          422,
        );
      }
      await otp.verify(phone, code);

      let userId = existing?.id;
      if (!userId) {
        userId = await db.transaction().execute(async (trx) => {
          const created = await trx
            .insertInto('users')
            .values({ phone, terms_accepted_at: new Date() })
            .onConflict((oc) => oc.column('phone').doUpdateSet({ last_seen_at: new Date() }))
            .returning('id')
            .executeTakeFirstOrThrow();
          await trx
            .insertInto('user_stats')
            .values([
              { user_id: created.id, role: 'customer', last20: '[]', category_counts: '{}' },
              { user_id: created.id, role: 'tasker', last20: '[]', category_counts: '{}' },
            ])
            .onConflict((oc) => oc.columns(['user_id', 'role']).doNothing())
            .execute();
          // Demo only: new accounts get the same MockWallet balance as the seed users.
          if (config.otpTestMode) {
            await new MockWallet(trx).fund(
              created.id,
              MOCK_WALLET_START_BALANCE,
              `signup-fund:${created.id}`,
            );
          }
          return created.id;
        });
      }
      res.json(await session(req, res, userId, !existing));
    }),
  );

  router.post(
    '/refresh',
    ah(async (req, res) => {
      const raw = req.cookies?.[REFRESH_COOKIE] as string | undefined;
      if (!raw) throw new DomainError('UNAUTHENTICATED', 'Please log in.', 401);
      try {
        const rotated = await rotateRefresh(db, raw, req.get('user-agent'));
        const user = await loadSessionUser(db, rotated.userId);
        if (user.status === 'DEACTIVATED' || user.status === 'CLOSED') {
          throw new DomainError('ACCOUNT_CLOSED', 'This account is no longer active.', 401);
        }
        setCookie(res, rotated.raw);
        await db
          .updateTable('users')
          .set({ last_seen_at: new Date() })
          .where('id', '=', user.id)
          .execute();
        const body: AuthResponse = {
          accessToken: signAccess(config.jwtAccessSecret, { sub: user.id, roles: user.roles }),
          user,
          isNewUser: false,
        };
        res.json(body);
      } catch (err) {
        // On a concurrent-refresh race, keep the cookie: the winning request already set a new one.
        if (!(err instanceof DomainError && err.code === 'REFRESH_RACE')) clearCookie(res);
        throw err;
      }
    }),
  );

  router.post(
    '/logout',
    ah(async (req, res) => {
      const raw = req.cookies?.[REFRESH_COOKIE] as string | undefined;
      if (raw) await revokeRefresh(db, raw);
      clearCookie(res);
      res.status(204).end();
    }),
  );

  return router;
}
