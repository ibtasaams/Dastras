'use client';

import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { formatPkPhone, type NotificationPref, type SessionUser } from '@dastras/shared';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/button';
import { Card, Field, Input, PageShell, Spinner, inputClass } from '@/components/ui/field';
import { AvatarPicker } from '@/components/ui/photo-picker';
import { AlertsTab } from '@/components/alerts/alerts';
import {
  CloseTab,
  PaymentsTab,
  PayoutsTab,
  VerificationTab,
} from '@/components/settings/more-tabs';
import { RequireAuth } from '@/components/auth/require-auth';

/** S09 · Settings: every tab is live. ?tab=<id> opens a tab directly. */
export default function SettingsPage() {
  return (
    <RequireAuth>
      <Suspense>
        <Settings />
      </Suspense>
    </RequireAuth>
  );
}

const TABS = [
  { id: 'account', label: 'Account', ready: true },
  { id: 'notifications', label: 'Notifications', ready: true },
  { id: 'payments', label: 'Payment methods', ready: true },
  { id: 'payouts', label: 'Payout method', ready: true },
  { id: 'alerts', label: 'Task alerts', ready: true },
  { id: 'verification', label: 'Verification', ready: true },
  { id: 'close', label: 'Close account', ready: true },
] as const;

const TYPE_LABELS: Record<string, string> = {
  task_activity: 'Task activity',
  offers: 'Offers',
  questions: 'Questions',
  messages: 'Messages',
  payments: 'Payments',
  reviews: 'Reviews',
  task_alerts: 'Task alerts',
  account: 'Account',
};
const CHANNELS = ['in_app', 'push', 'email', 'sms'] as const;
const CHANNEL_LABELS = { in_app: 'In-app', push: 'Push', email: 'Email', sms: 'SMS' };

function Settings() {
  const params = useSearchParams();
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>(
    (TABS.find((t) => t.id === params.get('tab'))?.id ?? 'account') as (typeof TABS)[number]['id'],
  );
  return (
    <PageShell>
      <h1 className="text-2xl font-bold text-navy-700">Settings</h1>
      <div className="mt-6 grid gap-6 md:grid-cols-[220px_1fr]">
        <nav className="flex gap-1 overflow-x-auto md:flex-col" aria-label="Settings sections">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              disabled={!t.ready}
              onClick={() => setTab(t.id)}
              aria-current={tab === t.id ? 'page' : undefined}
              className={cn(
                'flex shrink-0 items-center justify-between gap-2 rounded-xl px-4 py-2.5 text-start text-sm font-medium',
                tab === t.id ? 'bg-brand-100 text-brand-800' : 'text-navy-700 hover:bg-white',
                !t.ready && 'cursor-not-allowed opacity-50 hover:bg-transparent',
              )}
            >
              {t.label}
              {!t.ready && (
                <span className="text-[10px] uppercase tracking-wide text-muted">Coming soon</span>
              )}
            </button>
          ))}
        </nav>
        {tab === 'account' ? (
          <AccountTab />
        ) : tab === 'alerts' ? (
          <AlertsTab />
        ) : tab === 'payments' ? (
          <PaymentsTab />
        ) : tab === 'payouts' ? (
          <PayoutsTab />
        ) : tab === 'verification' ? (
          <VerificationTab />
        ) : tab === 'close' ? (
          <CloseTab />
        ) : (
          <NotificationsTab />
        )}
      </div>
    </PageShell>
  );
}

function AccountTab() {
  const { user, setUser } = useAuth();
  const [form, setForm] = useState({
    firstName: user?.firstName ?? '',
    lastName: user?.lastName ?? '',
    email: user?.email ?? '',
    locale: user?.locale ?? 'en',
    avatarUrl: user?.avatarUrl ?? null,
  });
  const save = useMutation({
    mutationFn: () => api<SessionUser>('/me', { method: 'PATCH', body: form }),
    onSuccess: (u) => {
      setUser(u);
      toast.success('Saved');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <Card>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Field label="Photo">
          <AvatarPicker
            value={form.avatarUrl}
            name={form.firstName}
            onChange={(url) => setForm({ ...form, avatarUrl: url })}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="First name" htmlFor="fn">
            <Input
              id="fn"
              value={form.firstName}
              onChange={(e) => setForm({ ...form, firstName: e.target.value })}
            />
          </Field>
          <Field label="Last name" htmlFor="ln">
            <Input
              id="ln"
              value={form.lastName}
              onChange={(e) => setForm({ ...form, lastName: e.target.value })}
            />
          </Field>
        </div>
        <Field
          label="Mobile number"
          hint="Changing your number needs a code on the new number (coming soon)."
        >
          <Input value={user ? formatPkPhone(user.phone) : ''} disabled />
        </Field>
        <Field label="Email (optional)" htmlFor="em">
          <Input
            id="em"
            type="email"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
          />
        </Field>
        <Field
          label="Language"
          htmlFor="lang"
          hint="Urdu translation of every screen is coming soon."
        >
          <select
            id="lang"
            className={inputClass}
            value={form.locale}
            onChange={(e) => setForm({ ...form, locale: e.target.value as 'en' | 'ur' })}
          >
            <option value="en">English</option>
            <option value="ur">اردو (Urdu)</option>
          </select>
        </Field>
        <Button type="submit" disabled={save.isPending}>
          {save.isPending && <Spinner />} Save changes
        </Button>
      </form>
    </Card>
  );
}

function NotificationsTab() {
  const q = useQuery({
    queryKey: ['notification-prefs'],
    queryFn: () => api<{ prefs: NotificationPref[] }>('/me/notification-prefs'),
  });
  if (q.isLoading) return <Spinner />;
  if (!q.data) return <Card>We couldn’t load your notification settings.</Card>;
  return <PrefsEditor initial={q.data.prefs} />;
}

function PrefsEditor({ initial }: { initial: NotificationPref[] }) {
  const [prefs, setPrefs] = useState<NotificationPref[]>(initial);
  const save = useMutation({
    mutationFn: () => api('/me/notification-prefs', { method: 'PUT', body: { prefs } }),
    onSuccess: () => toast.success('Notification settings saved'),
    onError: (e) => toast.error(errorMessage(e)),
  });

  const types = [...new Set(prefs.map((p) => p.type))];
  const get = (type: string, channel: string) =>
    prefs.find((p) => p.type === type && p.channel === channel)?.enabled ?? false;
  const set = (type: string, channel: string, enabled: boolean) =>
    setPrefs((ps) =>
      ps.map((p) => (p.type === type && p.channel === channel ? { ...p, enabled } : p)),
    );

  return (
    <Card>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-muted">
              <th className="py-2 text-start font-medium">Notify me about</th>
              {CHANNELS.map((c) => (
                <th key={c} className="px-2 py-2 font-medium">
                  {CHANNEL_LABELS[c]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {types.map((t) => (
              <tr key={t}>
                <td className="py-3 font-medium text-navy-700">{TYPE_LABELS[t] ?? t}</td>
                {CHANNELS.map((c) => (
                  <td key={c} className="px-2 text-center">
                    <input
                      type="checkbox"
                      className="size-4 accent-brand-600"
                      checked={get(t, c)}
                      onChange={(e) => set(t, c, e.target.checked)}
                      aria-label={`${TYPE_LABELS[t] ?? t} by ${CHANNEL_LABELS[c]}`}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-muted">
        Login codes and payment messages are always sent by SMS.
      </p>
      <Button className="mt-4" onClick={() => save.mutate()} disabled={save.isPending}>
        {save.isPending && <Spinner />} Save
      </Button>
    </Card>
  );
}
