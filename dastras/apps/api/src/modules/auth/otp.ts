/**
 * S07 phone OTP: 3 sends per 10 min per number, 5-minute codes stored hashed,
 * 5 wrong attempts → locked for 15 minutes. OTP_TEST_MODE accepts 123456 for any number.
 */
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { DomainError } from '../../core/errors';
import type { KV } from '../../lib/kv';
import type { SmsAdapter } from '../../adapters/sms';

export const OTP_TTL_S = 5 * 60;
export const SEND_WINDOW_S = 10 * 60;
export const MAX_SENDS = 3;
export const MAX_ATTEMPTS = 5;
export const LOCK_S = 15 * 60;
export const RESEND_AFTER_S = 60;
export const TEST_CODE = '123456';

const k = {
  code: (p: string) => `otp:code:${p}`,
  sends: (p: string) => `otp:sends:${p}`,
  fails: (p: string) => `otp:fails:${p}`,
  lock: (p: string) => `otp:lock:${p}`,
};

export class OtpService {
  constructor(
    private readonly kv: KV,
    private readonly sms: SmsAdapter,
    private readonly secret: string,
    private readonly testMode: boolean,
  ) {}

  private hash(phone: string, code: string): string {
    return createHmac('sha256', this.secret).update(`${phone}:${code}`).digest('hex');
  }

  private async assertNotLocked(phone: string): Promise<void> {
    const ttl = await this.kv.ttl(k.lock(phone));
    if (ttl > 0) {
      throw new DomainError(
        'OTP_LOCKED',
        `Too many wrong codes. Try again in ${Math.ceil(ttl / 60)} minutes.`,
        429,
        { retryAfterSeconds: ttl },
      );
    }
  }

  async send(phone: string): Promise<{ testCode?: string }> {
    await this.assertNotLocked(phone);
    const sends = await this.kv.incr(k.sends(phone), SEND_WINDOW_S);
    if (sends > MAX_SENDS) {
      const ttl = await this.kv.ttl(k.sends(phone));
      throw new DomainError(
        'OTP_RATE_LIMITED',
        `You've asked for 3 codes. Try again in ${Math.max(1, Math.ceil(ttl / 60))} minutes.`,
        429,
        { retryAfterSeconds: ttl },
      );
    }
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await this.kv.set(k.code(phone), this.hash(phone, code), OTP_TTL_S);
    await this.sms.send(phone, `Your Dastras code is ${code}. It expires in 5 minutes.`);
    return this.testMode ? { testCode: TEST_CODE } : {};
  }

  /** Throws on a wrong/expired code; consumes the code on success. */
  async verify(phone: string, code: string): Promise<void> {
    await this.assertNotLocked(phone);
    const ok = (this.testMode && code === TEST_CODE) || (await this.matches(phone, code));
    if (!ok) {
      const fails = await this.kv.incr(k.fails(phone), LOCK_S);
      if (fails >= MAX_ATTEMPTS) {
        await this.kv.set(k.lock(phone), '1', LOCK_S);
        await this.kv.del(k.fails(phone), k.code(phone));
        throw new DomainError('OTP_LOCKED', 'Too many wrong codes. Try again in 15 minutes.', 429, {
          retryAfterSeconds: LOCK_S,
        });
      }
      throw new DomainError('OTP_INVALID', 'That code is wrong or has expired.', 401, {
        attemptsLeft: MAX_ATTEMPTS - fails,
      });
    }
    await this.kv.del(k.code(phone), k.fails(phone));
  }

  private async matches(phone: string, code: string): Promise<boolean> {
    const stored = await this.kv.get(k.code(phone));
    if (!stored) return false;
    const a = Buffer.from(stored, 'hex');
    const b = Buffer.from(this.hash(phone, code), 'hex');
    return a.length === b.length && timingSafeEqual(a, b);
  }
}
