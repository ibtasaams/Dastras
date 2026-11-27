'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  BellRing,
  Briefcase,
  Check,
  Hammer,
  LocateFixed,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  AREAS,
  SPOKEN_LANGUAGES,
  TRANSPORT,
  WEEKDAYS,
  ageOn,
  type SessionUser,
  type TrustScore,
} from '@dastras/shared';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useLang } from '@/lib/i18n';
import { useCategories } from '@/lib/queries';
import { cn } from '@/lib/cn';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, Field, Input, Spinner, Textarea, inputClass } from '@/components/ui/field';
import { AvatarPicker } from '@/components/ui/photo-picker';

type Intent = 'customer' | 'tasker' | 'both';
const STEPS = ['About you', 'Where', 'What brings you here', 'Your Trust Score'] as const;
const CITIES = [...new Set(AREAS.map((a) => a.city))];

const INTENTS = [
  {
    value: 'customer',
    label: 'Get things done',
    body: 'Post tasks and hire local help',
    icon: Sparkles,
  },
  { value: 'tasker', label: 'Earn money', body: 'Find tasks and send offers', icon: Hammer },
  { value: 'both', label: 'Both', body: 'Post tasks and earn', icon: Briefcase },
] as const;

function nearestArea(lat: number, lng: number) {
  const d = (a: (typeof AREAS)[number]) =>
    (a.lat - lat) ** 2 + ((a.lng - lng) * Math.cos((lat * Math.PI) / 180)) ** 2;
  return [...AREAS].sort((x, y) => d(x) - d(y))[0]!;
}

function Chips<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly { value: T; label: string }[];
  value: T[];
  onChange: (v: T[]) => void;
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => {
        const on = value.includes(o.value);
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== o.value) : [...value, o.value])}
            className={cn(
              'flex items-center gap-1 rounded-full border px-3 py-1.5 text-sm font-medium transition',
              on
                ? 'border-brand-600 bg-brand-600 text-white'
                : 'border-line bg-white text-navy-700 hover:border-brand-200',
            )}
          >
            {on && <Check className="size-3.5" aria-hidden />}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** Trust meter (used here, on the dashboard and in settings). */
export function TrustMeter({ trust, compact }: { trust: TrustScore; compact?: boolean }) {
  const colour =
    trust.score >= 80 ? 'text-success-700' : trust.score >= 55 ? 'text-navy-700' : 'text-brand-600';
  const r = 52;
  const c = 2 * Math.PI * r;
  return (
    <div
      className={cn('flex gap-5', compact ? 'items-center' : 'flex-col items-center sm:flex-row')}
    >
      <div className="relative size-32 shrink-0">
        <svg viewBox="0 0 120 120" className="size-32 -rotate-90" aria-hidden>
          <circle
            cx="60"
            cy="60"
            r={r}
            fill="none"
            stroke="var(--color-brand-100)"
            strokeWidth="12"
          />
          <circle
            cx="60"
            cy="60"
            r={r}
            fill="none"
            stroke="currentColor"
            strokeWidth="12"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={c * (1 - trust.score / 100)}
            className={cn(colour, 'transition-all duration-700')}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span
            className={cn('text-3xl font-bold', colour)}
            aria-label={`Trust score ${trust.score} of 100`}
          >
            {trust.score}
          </span>
          <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">
            {trust.level}
          </span>
        </div>
      </div>
      <ul className="w-full space-y-1.5 text-sm">
        {trust.steps.map((s) => (
          <li key={s.key} className="flex items-center gap-2">
            <span
              className={cn(
                'flex size-5 shrink-0 items-center justify-center rounded-full',
                s.done ? 'bg-success-700 text-white' : 'border border-line bg-white',
              )}
            >
              {s.done && <Check className="size-3" aria-hidden />}
            </span>
            <span className={cn('flex-1', s.done ? 'text-navy-700' : 'text-muted')}>{s.label}</span>
            {!s.done && s.href ? (
              <Link href={s.href} className="text-xs font-semibold text-brand-600 hover:underline">
                +{s.points}
              </Link>
            ) : (
              <span className="text-xs text-muted">+{s.points}</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** S08 · Smart onboarding: 4 short steps, ends with the Trust Score. */
export function SmartOnboarding({ next, initialIntent }: { next: string; initialIntent: Intent }) {
  const router = useRouter();
  const { user, setUser } = useAuth();
  const { lang, setLang } = useLang();
  const { data: categories } = useCategories();
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Step 1
  const [firstName, setFirstName] = useState(user?.firstName ?? '');
  const [lastName, setLastName] = useState(user?.lastName ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [dob, setDob] = useState('');
  const [languages, setLanguages] = useState<string[]>(['Urdu']);
  // Step 2
  const [city, setCity] = useState<string>(user?.city ?? 'Islamabad');
  const [area, setArea] = useState<string>(user?.areaText?.split(',')[0] ?? '');
  const [locating, setLocating] = useState(false);
  // Step 3
  const [intent, setIntent] = useState<Intent>(initialIntent);
  const [interests, setInterests] = useState<string[]>([]);
  const [skills, setSkills] = useState<string[]>([]);
  const [experience, setExperience] = useState('');
  const [availability, setAvailability] = useState<string[]>([
    'Mon',
    'Tue',
    'Wed',
    'Thu',
    'Fri',
    'Sat',
  ]);
  const [transport, setTransport] = useState<string[]>([]);
  const [bio, setBio] = useState('');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(user?.avatarUrl ?? null);
  const [smartAlerts, setSmartAlerts] = useState(true);

  const isTasker = intent !== 'customer';
  const trust = useQuery({
    queryKey: ['me-trust', step],
    queryFn: () => api<TrustScore>('/me/trust'),
    enabled: step === 3,
  });
  const cats = useMemo(
    () => (categories ?? []).map((c) => ({ value: c.slug, label: c.nameEn })),
    [categories],
  );
  const maxDob = useMemo(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() - 18);
    return d.toISOString().slice(0, 10);
  }, []);

  function validate(s: number): boolean {
    const e: Record<string, string> = {};
    if (s === 0) {
      if (!firstName.trim()) e.firstName = 'Required';
      if (!lastName.trim()) e.lastName = 'Required';
      if (!dob) e.dob = 'Add your date of birth';
      else if (ageOn(dob) < 18) e.dob = 'You must be 18 or older to use Dastras';
      if (email && !/^\S+@\S+\.\S+$/.test(email)) e.email = 'Enter a valid email';
    }
    if (s === 1 && !area) e.area = 'Pick your area';
    if (s === 2 && isTasker) {
      if (!skills.length) e.skills = 'Pick at least one skill';
      if (!avatarUrl) e.avatar = 'Taskers need a clear photo of their face';
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  function useLocation() {
    if (!navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const a = nearestArea(p.coords.latitude, p.coords.longitude);
        setCity(a.city);
        setArea(a.name);
        setLocating(false);
      },
      () => {
        setErrors({ area: 'We couldn’t get your location. Pick your area instead.' });
        setLocating(false);
      },
      { timeout: 10_000 },
    );
  }

  async function save() {
    if (!validate(2)) return;
    setBusy(true);
    try {
      let updated = await api<SessionUser>('/me', {
        method: 'PATCH',
        body: {
          firstName,
          lastName,
          email,
          dateOfBirth: dob,
          locale: lang,
          languages,
          area,
          intent,
          interests: isTasker ? skills : interests,
          avatarUrl,
          completeOnboarding: true,
        },
      });
      if (isTasker) {
        await api('/me/tasker-setup', {
          method: 'POST',
          body: {
            avatarUrl,
            skills,
            bio,
            experienceYears: experience ? Number(experience) : null,
            availability,
            transport,
            languages,
            smartAlerts,
          },
        });
        updated = await api<SessionUser>('/me');
      }
      setUser(updated);
      setStep(3);
    } catch (err) {
      setErrors({ form: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  function finish() {
    if (next !== '/') return router.replace(next);
    router.replace(intent === 'customer' ? '/post' : '/browse');
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <p className="font-urdu text-xl text-brand-600" lang="ur" dir="rtl">
        خوش آمدید
      </p>
      <h1 className="text-3xl font-bold text-navy-700">Welcome to Dastras</h1>
      <p className="text-muted">A few quick questions so we can match you with the right people.</p>

      <ol className="mt-6 grid grid-cols-4 gap-2" aria-label="Sign-up progress">
        {STEPS.map((s, i) => (
          <li key={s} className="flex flex-col gap-1">
            <span
              className={cn(
                'h-1.5 rounded-full',
                i < step ? 'bg-success-700' : i === step ? 'bg-brand-600' : 'bg-line',
              )}
            />
            <span
              className={cn('text-xs font-semibold', i <= step ? 'text-navy-700' : 'text-muted')}
            >
              {s}
            </span>
          </li>
        ))}
      </ol>

      <Card className="mt-5 space-y-5">
        {step === 0 && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="First name" htmlFor="ob-first" error={errors.firstName}>
                <Input
                  id="ob-first"
                  value={firstName}
                  autoComplete="given-name"
                  onChange={(e) => setFirstName(e.target.value)}
                />
              </Field>
              <Field label="Last name" htmlFor="ob-last" error={errors.lastName}>
                <Input
                  id="ob-last"
                  value={lastName}
                  autoComplete="family-name"
                  onChange={(e) => setLastName(e.target.value)}
                />
              </Field>
              <Field
                label="Date of birth"
                htmlFor="ob-dob"
                error={errors.dob}
                hint="You must be 18 or older."
              >
                <Input
                  id="ob-dob"
                  type="date"
                  max={maxDob}
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                />
              </Field>
              <Field
                label="Email (optional)"
                htmlFor="ob-email"
                error={errors.email}
                hint="For receipts and payout notices."
              >
                <Input
                  id="ob-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </Field>
            </div>
            <div>
              <p className="mb-1.5 text-sm font-semibold text-navy-700">App language</p>
              <div className="flex gap-2">
                {(['en', 'ur'] as const).map((l) => (
                  <button
                    key={l}
                    type="button"
                    aria-pressed={lang === l}
                    onClick={() => setLang(l)}
                    className={cn(
                      'rounded-xl border px-4 py-2 text-sm font-semibold',
                      lang === l
                        ? 'border-navy-700 bg-navy-700 text-white'
                        : 'border-line bg-white text-navy-700',
                      l === 'ur' && 'font-urdu',
                    )}
                  >
                    {l === 'en' ? 'English' : 'اردو'}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <p className="mb-1.5 text-sm font-semibold text-navy-700">Languages you speak</p>
              <Chips
                label="Languages you speak"
                options={SPOKEN_LANGUAGES.map((l) => ({ value: l, label: l }))}
                value={languages}
                onChange={setLanguages}
              />
            </div>
          </>
        )}

        {step === 1 && (
          <>
            <Button type="button" variant="outline" onClick={useLocation} disabled={locating}>
              {locating ? <Spinner /> : <LocateFixed className="size-4" aria-hidden />} Use my
              current location
            </Button>
            <p className="text-xs text-muted">
              We only keep your sector, not your exact location. Your full address is shared only
              with the Tasker you hire.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="City" htmlFor="ob-city">
                <select
                  id="ob-city"
                  className={inputClass}
                  value={city}
                  onChange={(e) => {
                    setCity(e.target.value);
                    setArea('');
                  }}
                >
                  {CITIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </Field>
              <Field label="Area / sector" htmlFor="ob-area" error={errors.area}>
                <select
                  id="ob-area"
                  className={inputClass}
                  value={area}
                  onChange={(e) => setArea(e.target.value)}
                >
                  <option value="">Pick your area</option>
                  {AREAS.filter((a) => a.city === city).map((a) => (
                    <option key={a.name} value={a.name}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <div
              role="radiogroup"
              aria-label="What brings you here?"
              className="grid gap-3 sm:grid-cols-3"
            >
              {INTENTS.map(({ value, label, body, icon: Icon }) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={intent === value}
                  onClick={() => setIntent(value)}
                  className={cn(
                    'rounded-2xl border p-4 text-start transition',
                    intent === value
                      ? 'border-brand-600 bg-brand-50 ring-2 ring-brand-100'
                      : 'border-line bg-white',
                  )}
                >
                  <Icon className="size-6 text-brand-600" aria-hidden />
                  <span className="mt-2 block font-semibold text-navy-700">{label}</span>
                  <span className="text-sm text-muted">{body}</span>
                </button>
              ))}
            </div>

            {!isTasker && (
              <div>
                <p className="mb-1.5 text-sm font-semibold text-navy-700">
                  What do you usually need help with?
                </p>
                <Chips label="Interests" options={cats} value={interests} onChange={setInterests} />
                <p className="mt-1 text-xs text-muted">We’ll show these first on your home page.</p>
              </div>
            )}

            {isTasker && (
              <div className="space-y-4 rounded-2xl bg-cream p-4">
                <p className="font-semibold text-navy-700">Your Tasker profile</p>
                <Field label="Profile photo of your face" error={errors.avatar}>
                  <AvatarPicker
                    value={avatarUrl}
                    onChange={setAvatarUrl}
                    name={firstName || 'You'}
                  />
                </Field>
                <div>
                  <p className="mb-1.5 text-sm font-semibold text-navy-700">Your skills</p>
                  <Chips label="Your skills" options={cats} value={skills} onChange={setSkills} />
                  {errors.skills && <p className="mt-1 text-sm text-danger-700">{errors.skills}</p>}
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Years of experience" htmlFor="ob-exp">
                    <Input
                      id="ob-exp"
                      inputMode="numeric"
                      value={experience}
                      onChange={(e) => setExperience(e.target.value.replace(/\D/g, '').slice(0, 2))}
                    />
                  </Field>
                  <div>
                    <p className="mb-1.5 text-sm font-semibold text-navy-700">
                      How you get to jobs
                    </p>
                    <Chips
                      label="Transport"
                      options={TRANSPORT.map((t) => ({ value: t, label: t }))}
                      value={transport}
                      onChange={setTransport}
                    />
                  </div>
                </div>
                <div>
                  <p className="mb-1.5 text-sm font-semibold text-navy-700">
                    Days you’re available
                  </p>
                  <Chips
                    label="Days available"
                    options={WEEKDAYS.map((d) => ({ value: d, label: d }))}
                    value={availability}
                    onChange={setAvailability}
                  />
                </div>
                <Field label="About me" htmlFor="ob-bio">
                  <Textarea
                    id="ob-bio"
                    rows={3}
                    maxLength={1500}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    placeholder="e.g. 6 years fixing taps and geysers in Islamabad. Neat work, fair prices."
                    className="min-h-20"
                  />
                </Field>
                <label className="flex items-start gap-3 rounded-xl border border-brand-200 bg-white p-3 text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4 accent-brand-600"
                    checked={smartAlerts}
                    onChange={(e) => setSmartAlerts(e.target.checked)}
                  />
                  <span>
                    <span className="flex items-center gap-1 font-semibold text-navy-700">
                      <BellRing className="size-4 text-brand-600" aria-hidden /> Smart alerts
                    </span>
                    <span className="text-muted">
                      Tell me about new tasks in my skills within 10 km of {area || 'my area'}.
                    </span>
                  </span>
                </label>
              </div>
            )}
          </>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-navy-700">
              <ShieldCheck className="size-5 text-success-700" aria-hidden />
              <h2 className="text-lg font-bold">Your Dastras Trust Score</h2>
            </div>
            <p className="text-sm text-muted">
              Built only from things we can check. A higher score gets your offers and tasks more
              attention. Each step below raises it.
            </p>
            {trust.data ? <TrustMeter trust={trust.data} /> : <Spinner />}
            <div className="flex flex-wrap gap-2">
              <Link href="/verification" className={buttonVariants({ variant: 'outline' })}>
                <ShieldCheck className="size-4" aria-hidden /> Verify my CNIC now
              </Link>
              <Button onClick={finish}>
                {intent === 'customer' ? 'Post my first task' : 'Find tasks near me'}
              </Button>
            </div>
          </div>
        )}

        {errors.form && (
          <p className="text-sm text-danger-700" role="alert">
            {errors.form}
          </p>
        )}

        {step < 3 && (
          <div className="flex justify-between gap-2">
            <Button
              type="button"
              variant="ghost"
              disabled={step === 0}
              onClick={() => setStep((s) => s - 1)}
            >
              Back
            </Button>
            {step < 2 ? (
              <Button type="button" onClick={() => validate(step) && setStep((s) => s + 1)}>
                Next
              </Button>
            ) : (
              <Button type="button" onClick={() => void save()} disabled={busy}>
                {busy && <Spinner />} Create my profile
              </Button>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
