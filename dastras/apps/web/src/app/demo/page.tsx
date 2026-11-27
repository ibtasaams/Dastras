'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { Briefcase, Shield, User, Wrench } from 'lucide-react';
import type { AuthResponse } from '@dastras/shared';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Card, PageShell, Spinner } from '@/components/ui/field';

/**
 * Phase 10 · /demo: one-click logins for the judges' demo. Works only while the API runs with
 * OTP_TEST_MODE (the code 123456); in production the verify call is refused.
 */
const PEOPLE = [
  {
    phone: '03001110001',
    name: 'Ayesha Khan',
    role: 'Customer',
    note: 'Posts the task, accepts an offer, pays and releases. Rs 100,000 demo wallet.',
    next: '/my-tasks',
    icon: User,
  },
  {
    phone: '03001110002',
    name: 'Bilal Ahmed',
    role: 'Tasker A',
    note: 'ID verified, top rated: gets the Top Offer badge. Has past customers to rebook.',
    next: '/browse',
    icon: Wrench,
  },
  {
    phone: '03001110004',
    name: 'Usman Tariq',
    role: 'Tasker B',
    note: 'New Tasker. Try sending “call me 0300 1234567” in an offer: it becomes [hidden].',
    next: '/browse',
    icon: Briefcase,
  },
  {
    phone: '03001110000',
    name: 'Dastras Admin',
    role: 'Admin',
    note: 'Verification queue, disputes, cancellations, payments & ledger.',
    next: '/admin',
    icon: Shield,
  },
] as const;

export default function DemoPage() {
  const router = useRouter();
  const { signIn, signOut, status } = useAuth();
  const [busy, setBusy] = useState<string | null>(null);

  async function login(p: (typeof PEOPLE)[number]) {
    setBusy(p.phone);
    try {
      if (status === 'authed') await signOut();
      await api('/auth/otp/send', { method: 'POST', body: { phone: p.phone } });
      const res = await api<AuthResponse>('/auth/otp/verify', {
        method: 'POST',
        body: { phone: p.phone, code: '123456' },
      });
      signIn(res);
      router.push(p.next);
    } catch (e) {
      toast.error(errorMessage(e));
      setBusy(null);
    }
  }

  return (
    <PageShell>
      <h1 className="text-3xl font-bold text-navy-700">Demo logins</h1>
      <p className="mt-1 text-muted">
        One click signs you in (OTP test mode, code 123456). Use a second browser or a private
        window for each person.
      </p>
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        {PEOPLE.map((p) => (
          <Card key={p.phone} className="flex flex-col gap-3">
            <div className="flex items-center gap-3">
              <span className="flex size-11 items-center justify-center rounded-xl bg-navy-700 text-brand-500">
                <p.icon className="size-5" aria-hidden />
              </span>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">
                  {p.role}
                </p>
                <p className="text-lg font-bold text-navy-700">{p.name}</p>
              </div>
            </div>
            <p className="flex-1 text-sm text-muted">{p.note}</p>
            <button
              type="button"
              disabled={!!busy}
              onClick={() => void login(p)}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
            >
              {busy === p.phone && <Spinner />} Log in as {p.name.split(' ')[0]}
            </button>
          </Card>
        ))}
      </div>
    </PageShell>
  );
}
