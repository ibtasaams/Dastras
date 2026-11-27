'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, XCircle } from 'lucide-react';
import { formatRs } from '@dastras/shared';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/button';
import { Card, Input, Spinner } from '@/components/ui/field';
import { AdminTitle, Pill, askReason, useAdminAction } from '@/components/admin/ui';

interface Summary {
  trialBalance: number;
  balanced: boolean;
  unbalancedEntries: string[];
  cashAtPartner: number;
  heldForTasks: number;
  deferredConnectionFees: number;
  customerCredits: number;
  owedToTaskers: number;
  revenue: { connection: number; service: number; cancellation: number };
}
interface Entry {
  id: string;
  key: string;
  kind: string;
  description: string;
  taskId: string | null;
  createdAt: string;
  lines: { account: string; amount: number }[];
  sum: number;
}
interface Payout {
  id: string;
  amount: number;
  status: string;
  scheduledFor: string;
  sentAt: string | null;
  failureReason: string | null;
  tasker: { id: string; name: string };
}
interface CreditReq {
  id: string;
  amount: number;
  status: string;
  requestedBy: string | null;
  approvedBy: string | null;
  createdAt: string;
  user: { id: string; name: string };
}

/** A08 · Payments: ledger explorer, trial balance, held balances, payouts, credits. */
export default function AdminPayments() {
  const [filter, setFilter] = useState({ taskId: '', userId: '', account: '' });
  const [applied, setApplied] = useState(filter);
  const summary = useQuery({
    queryKey: ['admin-ledger-summary'],
    queryFn: () => api<Summary>('/admin/ledger/summary'),
  });
  const qs = new URLSearchParams(Object.entries(applied).filter(([, v]) => v.trim())).toString();
  const entries = useQuery({
    queryKey: ['admin-ledger', qs],
    queryFn: () => api<Entry[]>(`/admin/ledger?limit=50&${qs}`),
  });
  const payouts = useQuery({
    queryKey: ['admin-payouts'],
    queryFn: () => api<Payout[]>('/admin/payouts'),
  });
  const credits = useQuery({
    queryKey: ['admin-credits'],
    queryFn: () => api<CreditReq[]>('/admin/credits'),
  });
  const action = useAdminAction([
    ['admin-ledger-summary'],
    ['admin-ledger'],
    ['admin-payouts'],
    ['admin-credits'],
    ['admin-overview'],
  ]);

  const s = summary.data;
  return (
    <>
      <AdminTitle
        title="Payments & ledger"
        sub="Double-entry, insert-only. Every entry’s lines sum to zero."
      >
        <Button
          onClick={() => {
            const reason = askReason('Run payouts now', 'Daily payout run');
            if (reason) action.mutate({ path: '/admin/payouts/run', body: { reason } });
          }}
        >
          Run payouts
        </Button>
      </AdminTitle>

      {s ? (
        <div
          className={cn(
            'mb-5 flex items-center gap-3 rounded-2xl p-5 text-lg font-bold',
            s.balanced ? 'bg-success-50 text-success-700' : 'bg-danger-50 text-danger-700',
          )}
          role="status"
        >
          {s.balanced ? (
            <CheckCircle2 className="size-7" aria-hidden />
          ) : (
            <XCircle className="size-7" aria-hidden />
          )}
          {s.balanced
            ? 'Balanced: Rs 0.00'
            : `Out of balance: ${formatRs(s.trialBalance)} (${s.unbalancedEntries.length} entries)`}
        </div>
      ) : (
        <Spinner />
      )}

      {s && (
        <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Cash at payment partner" value={s.cashAtPartner} />
          <Stat label="Held for tasks (Protected Payment)" value={s.heldForTasks} />
          <Stat label="Owed to Taskers" value={s.owedToTaskers} />
          <Stat label="Customer credits" value={s.customerCredits} />
          <Stat label="Deferred connection fees" value={s.deferredConnectionFees} />
          <Stat label="Revenue: connection" value={s.revenue.connection} />
          <Stat label="Revenue: service" value={s.revenue.service} />
          <Stat label="Revenue: cancellation" value={s.revenue.cancellation} />
        </div>
      )}

      <Card className="mb-6">
        <h2 className="text-lg font-bold text-navy-700">Ledger explorer</h2>
        <form
          className="mt-3 grid gap-2 sm:grid-cols-4"
          onSubmit={(e) => {
            e.preventDefault();
            setApplied(filter);
          }}
        >
          <Input
            placeholder="Task id"
            value={filter.taskId}
            onChange={(e) => setFilter({ ...filter, taskId: e.target.value })}
            aria-label="Filter by task id"
          />
          <Input
            placeholder="User id"
            value={filter.userId}
            onChange={(e) => setFilter({ ...filter, userId: e.target.value })}
            aria-label="Filter by user id"
          />
          <Input
            placeholder="Account, e.g. revenue:service"
            value={filter.account}
            onChange={(e) => setFilter({ ...filter, account: e.target.value })}
            aria-label="Filter by account"
          />
          <Button type="submit">Filter</Button>
        </form>
        <div className="mt-4 space-y-3">
          {entries.isLoading && <Spinner />}
          {entries.data?.map((e) => (
            <div key={e.id} className="rounded-xl border border-line p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-navy-700">
                  {e.description} <Pill>{e.kind}</Pill>
                </span>
                <span className="text-xs text-muted">
                  {e.key} · {new Date(e.createdAt).toLocaleString('en-PK')}
                  {e.taskId && (
                    <Link href={`/tasks/${e.taskId}`} className="ms-2 text-brand-600">
                      task
                    </Link>
                  )}
                </span>
              </div>
              <table className="mt-2 w-full font-mono text-xs">
                <tbody>
                  {e.lines.map((l, i) => (
                    <tr key={i}>
                      <td className="py-0.5 text-navy-700">{l.account}</td>
                      <td
                        className={cn(
                          'py-0.5 text-end',
                          l.amount > 0 ? 'text-navy-700' : 'text-brand-700',
                        )}
                      >
                        {l.amount > 0 ? '+' : ''}
                        {formatRs(l.amount)}
                      </td>
                    </tr>
                  ))}
                  <tr className="border-t border-line font-bold">
                    <td className="pt-1">Sum</td>
                    <td
                      className={cn(
                        'pt-1 text-end',
                        e.sum === 0 ? 'text-success-700' : 'text-danger-700',
                      )}
                    >
                      {formatRs(e.sum)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          ))}
        </div>
      </Card>

      <Card className="mb-6">
        <h2 className="text-lg font-bold text-navy-700">Payouts</h2>
        <table className="mt-3 w-full text-sm">
          <tbody className="divide-y divide-line">
            {payouts.data?.map((p) => (
              <tr key={p.id}>
                <td className="py-2 text-navy-700">{p.tasker.name}</td>
                <td className="py-2 font-semibold text-navy-700">{formatRs(p.amount)}</td>
                <td className="py-2">
                  <Pill
                    tone={
                      p.status === 'SENT' ? 'success' : p.status === 'FAILED' ? 'danger' : 'brand'
                    }
                  >
                    {p.status === 'HELD_ID' ? 'Waiting for ID' : p.status}
                  </Pill>
                </td>
                <td className="py-2 text-xs text-muted">
                  {new Date(p.sentAt ?? p.scheduledFor).toLocaleString('en-PK')}
                </td>
                <td className="py-2 text-end">
                  {(p.status === 'FAILED' || p.status === 'HELD') && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        const reason = askReason('Retry payout');
                        if (reason)
                          action.mutate({ path: `/admin/payouts/${p.id}/retry`, body: { reason } });
                      }}
                    >
                      Retry
                    </Button>
                  )}
                  {(p.status === 'SCHEDULED' || p.status === 'FAILED') && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        const reason = askReason('Hold payout (fraud check)');
                        if (reason)
                          action.mutate({ path: `/admin/payouts/${p.id}/hold`, body: { reason } });
                      }}
                    >
                      Hold
                    </Button>
                  )}
                </td>
              </tr>
            ))}
            {payouts.data?.length === 0 && (
              <tr>
                <td className="py-3 text-muted">No payouts yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>

      <Card>
        <h2 className="text-lg font-bold text-navy-700">Credits & refunds</h2>
        <p className="text-sm text-muted">Above Rs 20,000 a second admin must approve.</p>
        <IssueCredit
          onIssue={(userId, amount, reason) =>
            action.mutate({ path: '/admin/credits', body: { userId, amount, reason } })
          }
        />
        <table className="mt-4 w-full text-sm">
          <tbody className="divide-y divide-line">
            {credits.data?.map((c) => (
              <tr key={c.id}>
                <td className="py-2 text-navy-700">{c.user.name}</td>
                <td className="py-2 font-semibold">{formatRs(c.amount)}</td>
                <td className="py-2">
                  <Pill tone={c.status === 'PROCESSED' ? 'success' : 'brand'}>
                    {c.status === 'PENDING' ? 'Needs 2nd approval' : c.status}
                  </Pill>
                </td>
                <td className="py-2 text-end">
                  {c.status === 'PENDING' && (
                    <Button
                      size="sm"
                      onClick={() => {
                        const reason = askReason('Approve this credit');
                        if (reason)
                          action.mutate({
                            path: `/admin/credits/${c.id}/approve`,
                            body: { reason },
                          });
                      }}
                    >
                      Approve
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <Card>
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 text-xl font-bold text-navy-700">{formatRs(value)}</p>
    </Card>
  );
}

function IssueCredit({
  onIssue,
}: {
  onIssue: (userId: string, amount: number, reason: string) => void;
}) {
  const [userId, setUserId] = useState('');
  const [amount, setAmount] = useState('');
  return (
    <form
      className="mt-3 grid gap-2 sm:grid-cols-[1fr_160px_auto]"
      onSubmit={(e) => {
        e.preventDefault();
        const reason = askReason(`Issue Rs ${amount} credit`);
        if (reason && userId && Number(amount) > 0) onIssue(userId.trim(), Number(amount), reason);
      }}
    >
      <Input
        placeholder="User id"
        value={userId}
        onChange={(e) => setUserId(e.target.value)}
        aria-label="User id for credit"
      />
      <Input
        placeholder="Rs"
        inputMode="numeric"
        value={amount}
        onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))}
        aria-label="Credit amount in rupees"
      />
      <Button type="submit" variant="outline">
        Issue credit
      </Button>
    </form>
  );
}
