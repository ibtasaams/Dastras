import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryKV } from '../src/lib/kv';
import { ConsoleSms } from '../src/adapters/sms';
import { OtpService } from '../src/modules/auth/otp';
import { DomainError } from '../src/core/errors';
import { signAccess, verifyAccess } from '../src/modules/auth/tokens';
import { makeAuth } from '../src/core/auth';
import { dummyDb } from './helpers/app';
import type { Request } from 'express';

const PHONE = '+923001234567';

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'OK';
  } catch (e) {
    return (e as DomainError).code;
  }
}

describe('S07 OTP rules', () => {
  let kv: MemoryKV;
  let sms: ConsoleSms;
  let clock: number;
  const make = (testMode: boolean) => new OtpService(kv, sms, 'secret-secret-secret', testMode);
  const lastCode = () => /(\d{6})/.exec(sms.sent.at(-1)!.body)![1]!;

  beforeEach(() => {
    clock = Date.now();
    kv = new MemoryKV();
    kv.now = () => clock;
    sms = new ConsoleSms();
  });

  it('sends a 6-digit code by SMS and accepts it once', async () => {
    const otp = make(false);
    await otp.send(PHONE);
    expect(sms.sent).toHaveLength(1);
    const c = lastCode();
    expect(await code(otp.verify(PHONE, c))).toBe('OK');
    expect(await code(otp.verify(PHONE, c))).toBe('OTP_INVALID'); // consumed
  });

  it('rate-limits to 3 sends per 10 minutes per number', async () => {
    const otp = make(false);
    for (let i = 0; i < 3; i++) expect(await code(otp.send(PHONE))).toBe('OK');
    expect(await code(otp.send(PHONE))).toBe('OTP_RATE_LIMITED');
    expect(await code(otp.send('+923331234567'))).toBe('OK'); // per number
    clock += 10 * 60 * 1000 + 1;
    expect(await code(otp.send(PHONE))).toBe('OK');
  });

  it('codes expire after 5 minutes', async () => {
    const otp = make(false);
    await otp.send(PHONE);
    const c = lastCode();
    clock += 5 * 60 * 1000 + 1;
    expect(await code(otp.verify(PHONE, c))).toBe('OTP_INVALID');
  });

  it('locks for 15 minutes after 5 wrong codes, even for the right code', async () => {
    const otp = make(false);
    await otp.send(PHONE);
    const right = lastCode();
    const wrong = right === '000000' ? '111111' : '000000';
    for (let i = 0; i < 4; i++) expect(await code(otp.verify(PHONE, wrong))).toBe('OTP_INVALID');
    expect(await code(otp.verify(PHONE, wrong))).toBe('OTP_LOCKED');
    expect(await code(otp.verify(PHONE, right))).toBe('OTP_LOCKED');
    expect(await code(otp.send(PHONE))).toBe('OTP_LOCKED');
    clock += 15 * 60 * 1000 + 1;
    await otp.send(PHONE);
    expect(await code(otp.verify(PHONE, lastCode()))).toBe('OK');
  });

  it('test mode accepts 123456 for any number and reports it to the client', async () => {
    const otp = make(true);
    expect(await otp.send(PHONE)).toEqual({ testCode: '123456' });
    expect(await code(otp.verify(PHONE, '123456'))).toBe('OK');
    expect(await code(otp.verify('+923211112222', '123456'))).toBe('OK');
  });

  it('without test mode, 123456 is just a wrong code', async () => {
    const otp = make(false);
    await otp.send(PHONE);
    if (lastCode() !== '123456')
      expect(await code(otp.verify(PHONE, '123456'))).toBe('OTP_INVALID');
  });

  it('never stores the code in plain text', async () => {
    const otp = make(false);
    await otp.send(PHONE);
    expect(await kv.get(`otp:code:${PHONE}`)).not.toBe(lastCode());
  });
});

describe('access tokens', () => {
  it('round-trips and rejects tampering', () => {
    const t = signAccess('a-secret-a-secret-a', { sub: 'u1', roles: ['admin'] });
    expect(verifyAccess('a-secret-a-secret-a', t)).toEqual({ sub: 'u1', roles: ['admin'] });
    expect(() => verifyAccess('another-secret-xyz', t)).toThrow(DomainError);
    expect(() => verifyAccess('a-secret-a-secret-a', `${t}x`)).toThrow(DomainError);
  });
});

describe('account status guards', () => {
  const { requireCanTransact, requireRole } = makeAuth(dummyDb(), 'x'.repeat(20));
  const run = (mw: typeof requireCanTransact, user: Request['user']) =>
    new Promise<string>((resolve) =>
      mw({ user } as Request, {} as never, (err?: unknown) =>
        resolve(err ? (err as DomainError).code : 'next'),
      ),
    );

  it('LIMITED and SUSPENDED accounts cannot post or offer', async () => {
    expect(await run(requireCanTransact, { id: 'u', roles: [], status: 'ACTIVE' })).toBe('next');
    expect(await run(requireCanTransact, { id: 'u', roles: [], status: 'WARNED' })).toBe('next');
    expect(await run(requireCanTransact, { id: 'u', roles: [], status: 'LIMITED' })).toBe(
      'ACCOUNT_LIMITED',
    );
    expect(await run(requireCanTransact, { id: 'u', roles: [], status: 'SUSPENDED' })).toBe(
      'ACCOUNT_LIMITED',
    );
  });

  it('requireRole: staff roles, with super passing everything', async () => {
    expect(await run(requireRole('finance'), { id: 'u', roles: [], status: 'ACTIVE' })).toBe(
      'FORBIDDEN',
    );
    expect(
      await run(requireRole('finance'), { id: 'u', roles: ['finance'], status: 'ACTIVE' }),
    ).toBe('next');
    expect(await run(requireRole('finance'), { id: 'u', roles: ['super'], status: 'ACTIVE' })).toBe(
      'next',
    );
    expect(await run(requireRole('finance'), undefined)).toBe('UNAUTHENTICATED');
  });
});
