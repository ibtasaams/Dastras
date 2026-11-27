'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Briefcase, Hammer, Sparkles } from 'lucide-react';
import { AREAS, type SessionUser } from '@dastras/shared';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/button';
import { Card, Field, Input, PageShell, Spinner, inputClass } from '@/components/ui/field';
import { AvatarPicker } from '@/components/ui/photo-picker';
import { RequireAuth, safeNext } from '@/components/auth/require-auth';

/** S08 · Onboarding. */
export default function OnboardingPage() {
  return (
    <RequireAuth>
      <Suspense>
        <Onboarding />
      </Suspense>
    </RequireAuth>
  );
}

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

const CITIES = [...new Set(AREAS.map((a) => a.city))];

function Onboarding() {
  const { user, setUser } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get('next'), '/');

  const initialIntent = params.get('intent') === 'tasker' ? 'tasker' : (user?.intent ?? 'customer');
  const [intent, setIntent] = useState<'customer' | 'tasker' | 'both'>(initialIntent);
  const [firstName, setFirstName] = useState(user?.firstName ?? '');
  const [lastName, setLastName] = useState(user?.lastName ?? '');
  const [city, setCity] = useState<string>(user?.city ?? 'Islamabad');
  const [area, setArea] = useState<string>(user?.areaText?.split(',')[0] ?? '');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(user?.avatarUrl ?? null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!firstName.trim()) errs.firstName = 'Required';
    if (!lastName.trim()) errs.lastName = 'Required';
    if (!area) errs.area = 'Pick your area';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const updated = await api<SessionUser>('/me', {
        method: 'PATCH',
        body: { firstName, lastName, area, intent, avatarUrl, completeOnboarding: true },
      });
      setUser(updated);
      if (intent === 'customer') router.replace(next === '/' ? '/post' : next);
      else
        router.replace(`/tasker/setup?next=${encodeURIComponent(next === '/' ? '/browse' : next)}`);
    } catch (err) {
      setErrors({ form: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <PageShell narrow>
      <h1 className="text-2xl font-bold text-navy-700">Welcome to Dastras</h1>
      <p className="mt-1 text-muted">A few details and you’re in.</p>
      <form onSubmit={submit} className="mt-6 space-y-6" noValidate>
        <Card>
          <h2 className="font-semibold text-navy-700">What brings you here?</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-3" role="radiogroup">
            {INTENTS.map(({ value, label, body, icon: Icon }) => (
              <button
                type="button"
                key={value}
                role="radio"
                aria-checked={intent === value}
                onClick={() => setIntent(value)}
                className={cn(
                  'rounded-xl border p-3 text-start transition',
                  intent === value
                    ? 'border-brand-600 bg-brand-50 ring-2 ring-brand-100'
                    : 'border-line hover:bg-cream',
                )}
              >
                <Icon className="size-5 text-brand-600" aria-hidden />
                <span className="mt-2 block font-semibold text-navy-700">{label}</span>
                <span className="text-xs text-muted">{body}</span>
              </button>
            ))}
          </div>
        </Card>

        <Card className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="First name" htmlFor="first" error={errors.firstName}>
              <Input
                id="first"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                autoComplete="given-name"
                aria-invalid={!!errors.firstName}
              />
            </Field>
            <Field label="Last name" htmlFor="last" error={errors.lastName}>
              <Input
                id="last"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                autoComplete="family-name"
                aria-invalid={!!errors.lastName}
              />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="City" htmlFor="city">
              <select
                id="city"
                value={city}
                onChange={(e) => {
                  setCity(e.target.value);
                  setArea('');
                }}
                className={inputClass}
              >
                {CITIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
            <Field
              label="Area / sector"
              htmlFor="area"
              error={errors.area}
              hint="Used to show tasks near you."
            >
              <select
                id="area"
                value={area}
                onChange={(e) => setArea(e.target.value)}
                className={inputClass}
                aria-invalid={!!errors.area}
              >
                <option value="">Choose…</option>
                {AREAS.filter((a) => a.city === city).map((a) => (
                  <option key={a.name}>{a.name}</option>
                ))}
              </select>
            </Field>
          </div>
          <Field
            label="Profile photo"
            hint={
              intent === 'customer'
                ? 'Optional.'
                : 'You’ll need a clear photo of your face before your first offer.'
            }
          >
            <AvatarPicker value={avatarUrl} name={firstName} onChange={setAvatarUrl} />
          </Field>
        </Card>

        {errors.form && (
          <p className="text-sm text-danger-700" role="alert">
            {errors.form}
          </p>
        )}
        <Button type="submit" size="lg" className="w-full" disabled={busy}>
          {busy && <Spinner />} Continue
        </Button>
      </form>
    </PageShell>
  );
}
