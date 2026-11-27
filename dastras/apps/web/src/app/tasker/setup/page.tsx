'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Check, ShieldCheck } from 'lucide-react';
import type { SessionUser } from '@dastras/shared';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useCategories } from '@/lib/queries';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/button';
import { Card, Field, PageShell, Spinner, Textarea } from '@/components/ui/field';
import { AvatarPicker } from '@/components/ui/photo-picker';
import { RequireAuth, safeNext } from '@/components/auth/require-auth';

/** S18 · Tasker setup. Photo is required to offer; payout + ID verification can wait. */
export default function TaskerSetupPage() {
  return (
    <RequireAuth>
      <Suspense>
        <TaskerSetup />
      </Suspense>
    </RequireAuth>
  );
}

function TaskerSetup() {
  const { user, setUser } = useAuth();
  const router = useRouter();
  const next = safeNext(useSearchParams().get('next'), '/browse');
  const { data: categories, isLoading } = useCategories();

  const [avatarUrl, setAvatarUrl] = useState<string | null>(user?.avatarUrl ?? null);
  const [skills, setSkills] = useState<string[]>([]);
  const [bio, setBio] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const toggle = (slug: string) =>
    setSkills((s) =>
      s.includes(slug) ? s.filter((x) => x !== slug) : s.length < 12 ? [...s, slug] : s,
    );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!avatarUrl)
      errs.avatar = 'Add a clear photo of your face. Customers want to see who is coming.';
    if (!skills.length) errs.skills = 'Pick at least one skill.';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      setUser(
        await api<SessionUser>('/me/tasker-setup', {
          method: 'POST',
          body: { avatarUrl, skills, bio },
        }),
      );
      router.replace(next);
    } catch (err) {
      setErrors({ form: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <PageShell narrow>
      <h1 className="text-2xl font-bold text-navy-700">Set up your Tasker profile</h1>
      <p className="mt-1 text-muted">This is what Customers see when you send an offer.</p>
      <form onSubmit={submit} className="mt-6 space-y-6" noValidate>
        <Card className="space-y-5">
          <Field label="Profile photo of your face" error={errors.avatar}>
            <AvatarPicker value={avatarUrl} name={user?.firstName} onChange={setAvatarUrl} />
          </Field>

          <Field
            label="Your skills"
            error={errors.skills}
            hint="Used for task alerts and to rank your offers."
          >
            {isLoading ? (
              <Spinner />
            ) : (
              <div className="flex flex-wrap gap-2">
                {categories?.map((c) => {
                  const on = skills.includes(c.slug);
                  return (
                    <button
                      type="button"
                      key={c.slug}
                      onClick={() => toggle(c.slug)}
                      aria-pressed={on}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium transition',
                        on
                          ? 'border-brand-600 bg-brand-600 text-white'
                          : 'border-line bg-white text-navy-700 hover:bg-cream',
                      )}
                    >
                      {on && <Check className="size-3.5" aria-hidden />}
                      {c.nameEn}
                    </button>
                  );
                })}
              </div>
            )}
          </Field>

          <Field
            label="About me"
            htmlFor="bio"
            hint="Your experience, tools, and the areas you cover. No phone numbers."
          >
            <Textarea
              id="bio"
              value={bio}
              maxLength={1500}
              onChange={(e) => setBio(e.target.value)}
              placeholder="e.g. 6 years fixing taps, geysers and bathroom fittings in G and F sectors."
            />
          </Field>
        </Card>

        <Card className="flex gap-3 bg-cream">
          <ShieldCheck className="mt-0.5 size-5 shrink-0 text-success-700" aria-hidden />
          <p className="text-sm text-navy-700">
            <strong>Phone verified.</strong> You can add a payout method and verify your CNIC later.
            ID verification is needed before your first payout, not before your first offer.
          </p>
        </Card>

        {errors.form && (
          <p className="text-sm text-danger-700" role="alert">
            {errors.form}
          </p>
        )}
        <Button type="submit" size="lg" className="w-full" disabled={busy}>
          {busy && <Spinner />} Save and find tasks
        </Button>
      </form>
    </PageShell>
  );
}
