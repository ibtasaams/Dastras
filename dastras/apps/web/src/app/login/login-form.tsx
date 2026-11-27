'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, BadgeCheck, Languages, ShieldCheck, Signal } from 'lucide-react';
import {
  mobileNetwork,
  formatPkPhone,
  normalizePkPhone,
  type AuthResponse,
  type OtpSendResponse,
} from '@dastras/shared';
import { api, ApiError, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Button } from '@/components/ui/button';
import { Card, Spinner } from '@/components/ui/field';
import { safeNext } from '@/components/auth/require-auth';

const CODE_LEN = 6;

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { signIn, status, user } = useAuth();
  const next = safeNext(params.get('next'), '/');
  const intent = params.get('intent');

  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [phoneInput, setPhoneInput] = useState('');
  const [phone, setPhone] = useState('');
  const [isNewUser, setIsNewUser] = useState(false);
  const [testCode, setTestCode] = useState<string | null>(null);
  const [digits, setDigits] = useState<string[]>(Array(CODE_LEN).fill(''));
  const [terms, setTerms] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resendIn, setResendIn] = useState(0);
  const boxes = useRef<(HTMLInputElement | null)[]>([]);

  // Already logged in → go on.
  useEffect(() => {
    if (status === 'authed' && user)
      router.replace(user.onboarded ? next : `/onboarding?next=${encodeURIComponent(next)}`);
  }, [status, user, next, router]);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  async function sendCode(e?: React.FormEvent) {
    e?.preventDefault();
    setError(null);
    const e164 = normalizePkPhone(phoneInput);
    if (!e164) {
      setError('Enter a Pakistani mobile number like 0300 1234567');
      return;
    }
    setBusy(true);
    try {
      const res = await api<OtpSendResponse>('/auth/otp/send', {
        method: 'POST',
        body: { phone: e164 },
      });
      setPhone(e164);
      setIsNewUser(res.isNewUser);
      setTestCode(res.testCode ?? null);
      setResendIn(res.resendInSeconds);
      setDigits(Array(CODE_LEN).fill(''));
      setStep('code');
      setTimeout(() => boxes.current[0]?.focus(), 50);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function verify(code: string) {
    if (isNewUser && !terms) {
      setError('Please accept the terms and privacy policy to sign up.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api<AuthResponse>('/auth/otp/verify', {
        method: 'POST',
        body: { phone, code, acceptTerms: isNewUser ? terms : undefined },
      });
      signIn(res);
      const intentQ = intent ? `&intent=${intent}` : '';
      router.replace(
        res.user.onboarded ? next : `/onboarding?next=${encodeURIComponent(next)}${intentQ}`,
      );
    } catch (err) {
      const attempts =
        err instanceof ApiError && err.code === 'OTP_INVALID'
          ? (err.details as { attemptsLeft?: number } | undefined)?.attemptsLeft
          : undefined;
      setError(
        attempts !== undefined ? `${errorMessage(err)} ${attempts} tries left.` : errorMessage(err),
      );
      setDigits(Array(CODE_LEN).fill(''));
      boxes.current[0]?.focus();
    } finally {
      setBusy(false);
    }
  }

  function setDigit(i: number, v: string) {
    const clean = v.replace(/\D/g, '');
    if (clean.length > 1) {
      // Paste or SMS autofill of the whole code
      const all = clean.slice(0, CODE_LEN).split('');
      const filled = [...all, ...Array(CODE_LEN).fill('')].slice(0, CODE_LEN);
      setDigits(filled);
      boxes.current[Math.min(all.length, CODE_LEN - 1)]?.focus();
      if (all.length === CODE_LEN) void verify(all.join(''));
      return;
    }
    const nextDigits = [...digits];
    nextDigits[i] = clean;
    setDigits(nextDigits);
    if (clean && i < CODE_LEN - 1) boxes.current[i + 1]?.focus();
    if (nextDigits.every((d) => d) && nextDigits.join('').length === CODE_LEN)
      void verify(nextDigits.join(''));
  }

  const network = mobileNetwork(phoneInput.startsWith('0') ? phoneInput : `0${phoneInput}`);

  return (
    <div className="grid min-h-[calc(100dvh-4.5rem)] lg:grid-cols-2">
      <div className="flex items-center justify-center px-4 py-10">
        <Card className="w-full max-w-md p-7 sm:p-9">
          {step === 'phone' ? (
            <form onSubmit={sendCode} noValidate>
              <h1 className="text-2xl font-bold text-navy-700">
                {intent === 'tasker' ? 'Start earning on Dastras' : 'Log in or sign up'}
              </h1>
              <p className="mt-1 text-muted">We’ll send a 6-digit code to your mobile.</p>
              <label htmlFor="phone" className="mt-6 block text-sm font-semibold text-navy-700">
                Mobile number
              </label>
              <div className="mt-1.5 flex overflow-hidden rounded-xl border border-line bg-white focus-within:border-brand-600 focus-within:ring-2 focus-within:ring-brand-100">
                <span className="flex items-center border-e border-line bg-cream px-3 font-semibold text-navy-700">
                  +92
                </span>
                <input
                  id="phone"
                  inputMode="tel"
                  autoComplete="tel-national"
                  placeholder="300 1234567"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  aria-invalid={!!error}
                  className="w-full px-3 py-3 text-lg text-navy-700 outline-none"
                />
              </div>
              {network && !error && (
                <p className="mt-2 flex items-center gap-1.5 text-xs text-muted">
                  <Signal className="size-3.5 text-success-700" aria-hidden /> {network} number ·
                  we’ll text the code to it
                </p>
              )}
              {error && (
                <p className="mt-2 text-sm text-danger-700" role="alert">
                  {error}
                </p>
              )}
              <Button type="submit" size="lg" className="mt-6 w-full" disabled={busy}>
                {busy && <Spinner />} Send code
              </Button>
            </form>
          ) : (
            <div>
              <button
                type="button"
                onClick={() => setStep('phone')}
                className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-navy-700 hover:text-brand-600"
              >
                <ArrowLeft className="size-4" aria-hidden /> Change number
              </button>
              <h1 className="text-2xl font-bold text-navy-700">Enter your code</h1>
              <p className="mt-1 text-muted">Sent to {formatPkPhone(phone)}</p>
              {testCode && (
                <p className="mt-3 rounded-lg bg-success-50 px-3 py-2 text-sm text-success-700">
                  Demo mode: use code <strong>{testCode}</strong>
                </p>
              )}
              <div className="mt-6 flex justify-between gap-2" dir="ltr">
                {digits.map((d, i) => (
                  <input
                    key={i}
                    ref={(el) => {
                      boxes.current[i] = el;
                    }}
                    value={d}
                    onChange={(e) => setDigit(i, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Backspace' && !digits[i] && i > 0)
                        boxes.current[i - 1]?.focus();
                    }}
                    inputMode="numeric"
                    autoComplete={i === 0 ? 'one-time-code' : 'off'}
                    maxLength={i === 0 ? CODE_LEN : 1}
                    aria-label={`Digit ${i + 1}`}
                    disabled={busy}
                    className="h-14 w-12 rounded-xl border border-line bg-white text-center text-2xl font-bold text-navy-700 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100 sm:w-14"
                  />
                ))}
              </div>

              {isNewUser && (
                <label className="mt-5 flex items-start gap-3 text-sm text-navy-700">
                  <input
                    type="checkbox"
                    checked={terms}
                    onChange={(e) => setTerms(e.target.checked)}
                    className="mt-0.5 size-4 accent-brand-600"
                  />
                  <span>
                    I agree to the Dastras{' '}
                    <Link href="/terms" className="underline">
                      Terms
                    </Link>{' '}
                    and{' '}
                    <Link href="/privacy" className="underline">
                      Privacy Policy
                    </Link>
                    .
                  </span>
                </label>
              )}

              {error && (
                <p className="mt-3 text-sm text-danger-700" role="alert">
                  {error}
                </p>
              )}

              <Button
                size="lg"
                className="mt-6 w-full"
                disabled={busy || digits.join('').length !== CODE_LEN}
                onClick={() => void verify(digits.join(''))}
              >
                {busy && <Spinner />} {isNewUser ? 'Create account' : 'Log in'}
              </Button>
              <p className="mt-4 text-center text-sm text-muted">
                {resendIn > 0 ? (
                  `Resend code in 0:${String(resendIn).padStart(2, '0')}`
                ) : (
                  <button
                    type="button"
                    onClick={() => void sendCode()}
                    className="font-semibold text-brand-600"
                  >
                    Resend code
                  </button>
                )}
              </p>
            </div>
          )}
          <p className="mt-6 flex items-center justify-center gap-2 text-xs text-muted">
            <ShieldCheck className="size-4 text-success-700" aria-hidden /> Your number is never
            shown to other members.
          </p>
        </Card>
      </div>
      <LoginPanel />
    </div>
  );
}

/** S07 right-hand panel (design board): Urdu tagline + what you get. */
function LoginPanel() {
  const points = [
    { icon: ShieldCheck, text: 'Protected Payment: the Tasker is paid only when you release it' },
    { icon: BadgeCheck, text: 'CNIC-verified Taskers and a Trust Score on every profile' },
    { icon: Languages, text: 'Use Dastras in English or اردو' },
    { icon: Signal, text: 'No password to remember: just your mobile number' },
  ];
  return (
    <div className="hidden flex-col justify-center gap-6 bg-navy-700 px-12 py-16 text-white lg:flex">
      <p className="font-urdu text-4xl leading-[1.8] text-brand-500" lang="ur" dir="rtl">
        ہر ہنر، آپ کی دسترس میں
      </p>
      <p className="max-w-md text-lg text-navy-100">
        Post a task, compare offers, and pay only when the work is done.
      </p>
      <ul className="max-w-md space-y-3">
        {points.map(({ icon: Icon, text }) => (
          <li key={text} className="flex items-start gap-3 text-navy-100">
            <Icon className="mt-0.5 size-5 shrink-0 text-brand-500" aria-hidden />
            {text}
          </li>
        ))}
      </ul>
    </div>
  );
}
