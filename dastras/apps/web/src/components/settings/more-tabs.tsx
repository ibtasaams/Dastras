'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { BadgeCheck, CreditCard, Landmark, ShieldCheck, Trash2, Wallet } from 'lucide-react';
import { formatRs } from '@dastras/shared';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, Field, Input, Spinner, inputClass } from '@/components/ui/field';

interface Methods {
  wallet: { provider: string; balance: number };
  credit: number;
  methods: {
    id: string;
    provider: string;
    label: string;
    kind: 'payment' | 'payout';
    isDefault: boolean;
  }[];
}

function useMethods() {
  return useQuery({
    queryKey: ['payment-methods'],
    queryFn: () => api<Methods>('/me/payment-methods'),
  });
}

function useRemove() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(`/me/payment-methods/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['payment-methods'] }),
    onError: (e) => toast.error(errorMessage(e)),
  });
}

/** S09 · Payment methods (Customer). */
export function PaymentsTab() {
  const q = useMethods();
  if (!q.data) return <Spinner />;
  return (
    <div className="space-y-5">
      <Card className="space-y-3">
        <h2 className="text-lg font-bold text-navy-700">How you pay</h2>
        <div className="flex items-center gap-3 rounded-2xl bg-navy-700 p-4 text-white">
          <Wallet className="size-6 text-brand-500" aria-hidden />
          <div className="flex-1">
            <p className="font-semibold">{q.data.wallet.provider}</p>
            <p className="text-sm text-navy-100">Balance {formatRs(q.data.wallet.balance)}</p>
          </div>
          <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-xs">Default</span>
        </div>
        {q.data.credit > 0 && (
          <p className="text-sm text-navy-700">
            You also have <strong>{formatRs(q.data.credit)}</strong> Dastras credit. It’s used first
            when you accept an offer.
          </p>
        )}
        <p className="flex gap-2 text-xs text-muted">
          <ShieldCheck className="size-4 shrink-0 text-success-700" aria-hidden />
          Payments are protected and held by a licensed payment partner until you release them. In
          this demo the partner is a mock wallet, so no real money moves.
        </p>
      </Card>
      <Link href="/payments" className={buttonVariants({ variant: 'outline' })}>
        <CreditCard className="size-4" aria-hidden /> Payment history &amp; receipts
      </Link>
    </div>
  );
}

/** S09 · Payout method (Tasker). Stored masked; payouts follow the ID check. */
export function PayoutsTab() {
  const qc = useQueryClient();
  const q = useMethods();
  const remove = useRemove();
  const [provider, setProvider] = useState<'easypaisa' | 'jazzcash' | 'bank'>('easypaisa');
  const [account, setAccount] = useState('');
  const add = useMutation({
    mutationFn: () => api('/me/payout-methods', { method: 'POST', body: { provider, account } }),
    onSuccess: async () => {
      toast.success('Payout method saved');
      setAccount('');
      await qc.invalidateQueries({ queryKey: ['payment-methods'] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const payout = q.data?.methods.filter((m) => m.kind === 'payout') ?? [];
  return (
    <div className="space-y-5">
      <Card className="space-y-4">
        <h2 className="text-lg font-bold text-navy-700">Where we pay you</h2>
        {q.isLoading && <Spinner />}
        {payout.length === 0 && q.data && (
          <p className="text-sm text-muted">
            No payout method yet. Until you add one, demo payouts go to your Dastras Wallet.
          </p>
        )}
        <ul className="divide-y divide-line">
          {payout.map((m) => (
            <li key={m.id} className="flex items-center gap-3 py-3">
              <Landmark className="size-5 text-brand-600" aria-hidden />
              <span className="flex-1 font-semibold text-navy-700">{m.label}</span>
              {m.isDefault && (
                <span className="rounded-full bg-success-50 px-2.5 py-0.5 text-xs font-semibold text-success-700">
                  Default
                </span>
              )}
              <button
                type="button"
                aria-label={`Remove ${m.label}`}
                onClick={() => remove.mutate(m.id)}
                className="rounded-lg p-2 text-muted hover:bg-danger-50 hover:text-danger-700"
              >
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>
        <form
          className="grid gap-3 sm:grid-cols-[180px_1fr_auto] sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            add.mutate();
          }}
        >
          <Field label="Type" htmlFor="po-provider">
            <select
              id="po-provider"
              className={inputClass}
              value={provider}
              onChange={(e) => setProvider(e.target.value as typeof provider)}
            >
              <option value="easypaisa">Easypaisa</option>
              <option value="jazzcash">JazzCash</option>
              <option value="bank">Bank (IBAN)</option>
            </select>
          </Field>
          <Field label={provider === 'bank' ? 'IBAN' : 'Wallet mobile number'} htmlFor="po-account">
            <Input
              id="po-account"
              value={account}
              onChange={(e) => setAccount(e.target.value)}
              placeholder={provider === 'bank' ? 'PK36SCBL0000001123456702' : '03xx xxxxxxx'}
            />
          </Field>
          <Button disabled={account.trim().length < 8 || add.isPending}>Save</Button>
        </form>
        <p className="text-xs text-muted">
          We keep only the last 4 digits. The name on the account must match your verified ID before
          your first payout.
        </p>
      </Card>
    </div>
  );
}

/** S09 · Verification shortcut. */
export function VerificationTab() {
  return (
    <Card className="space-y-3">
      <h2 className="text-lg font-bold text-navy-700">Verification & badges</h2>
      <p className="text-sm text-muted">
        Verify your CNIC to get the ID badge and receive payouts. Police and skill badges help you
        win more offers.
      </p>
      <Link href="/verification" className={buttonVariants()}>
        <BadgeCheck className="size-4" aria-hidden /> Open verification
      </Link>
    </Card>
  );
}

/** S09 · Close account: blocked while work or money is in progress; OTP-confirmed. */
export function CloseTab() {
  const router = useRouter();
  const { signOut } = useAuth();
  const check = useQuery({
    queryKey: ['close-check'],
    queryFn: () => api<{ canClose: boolean; reasons: string[] }>('/me/close-check'),
  });
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const send = useMutation({
    mutationFn: () => api('/me/close/send-code', { method: 'POST' }),
    onSuccess: () => setSent(true),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const close = useMutation({
    mutationFn: () => api('/me/close', { method: 'POST', body: { code } }),
    onSuccess: async () => {
      toast.success('Your account is closed. Reviews you left stay, your details are removed.');
      await signOut().catch(() => undefined);
      router.push('/');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (!check.data) return <Spinner />;
  return (
    <Card className="space-y-4">
      <h2 className="text-lg font-bold text-danger-700">Close account</h2>
      <p className="text-sm text-muted">
        Closing removes your name, photo and bio. Reviews and task history stay so other people can
        still trust them. This can’t be undone.
      </p>
      {!check.data.canClose ? (
        <ul className="list-disc space-y-1 ps-5 text-sm text-navy-700">
          {check.data.reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      ) : !sent ? (
        <Button variant="danger" disabled={send.isPending} onClick={() => send.mutate()}>
          Send me a code to confirm
        </Button>
      ) : (
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            close.mutate();
          }}
        >
          <Field label="Code sent to your phone" htmlFor="close-code">
            <Input
              id="close-code"
              inputMode="numeric"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            />
          </Field>
          <Button variant="danger" disabled={code.length !== 6 || close.isPending}>
            Close my account
          </Button>
        </form>
      )}
    </Card>
  );
}
