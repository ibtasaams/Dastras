'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { BadgeCheck, Clock } from 'lucide-react';
import { formatRs, type Earnings, type PayoutRow } from '@dastras/shared';
import { api } from '@/lib/api';
import { buttonVariants } from '@/components/ui/button';
import { Card, PageShell, Spinner } from '@/components/ui/field';
import { RequireAuth } from '@/components/auth/require-auth';

const PAYOUT_STATUS: Record<string, string> = {
  SCHEDULED: 'Scheduled',
  SENT: 'Sent',
  FAILED: 'Failed',
  HELD_ID: 'Waiting for ID verification',
  HELD: 'On hold',
};

/** S24 · Tasker dashboard (earnings + payouts; the tier card arrives in Phase 9). */
export default function TaskerDashboardPage() {
  return (
    <RequireAuth>
      <Dashboard />
    </RequireAuth>
  );
}

function Dashboard() {
  const earnings = useQuery({
    queryKey: ['me-earnings'],
    queryFn: () => api<Earnings>('/me/earnings'),
  });
  const payouts = useQuery({
    queryKey: ['me-payouts'],
    queryFn: () => api<PayoutRow[]>('/me/payouts'),
  });
  const e = earnings.data;

  return (
    <PageShell>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-navy-700">Tasker dashboard</h1>
        <Link href="/browse" className={buttonVariants()}>
          Find tasks
        </Link>
      </div>

      {earnings.isLoading || !e ? (
        <Spinner className="mt-6" />
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Tile
            label="Held (Protected Payment)"
            value={formatRs(e.held)}
            hint="Tasks you’re assigned to"
          />
          <Tile
            label="Awaiting release"
            value={formatRs(e.awaitingRelease)}
            hint="You’ve requested payment"
          />
          <Tile
            label="Available"
            value={formatRs(e.available)}
            hint={`Next payout ${new Date(e.nextPayoutDate).toLocaleString('en-PK', { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`}
          />
          <Tile label="Paid out" value={formatRs(e.paidOut)} hint="All time" />
        </div>
      )}

      {e && e.heldForId > 0 && (
        <Card className="mt-4 flex gap-3 border-brand-200 bg-brand-50">
          <BadgeCheck className="mt-0.5 size-5 shrink-0 text-brand-600" aria-hidden />
          <p className="text-sm text-brand-800">
            <strong>{formatRs(e.heldForId)} is waiting for your ID check.</strong> Verify your CNIC
            to receive payouts. You can keep making offers in the meantime.
          </p>
        </Card>
      )}

      <Card className="mt-6">
        <h2 className="text-lg font-bold text-navy-700">Payouts</h2>
        {payouts.data?.length === 0 && (
          <p className="mt-2 text-sm text-muted">
            No payouts yet. Released payments are paid out daily at 10:00.
          </p>
        )}
        <ul className="mt-3 divide-y divide-line">
          {payouts.data?.map((p) => (
            <li key={p.id} className="flex items-center justify-between py-3 text-sm">
              <span className="flex items-center gap-2 text-navy-700">
                <Clock className="size-4 text-muted" aria-hidden />
                {new Date(p.sentAt ?? p.scheduledFor).toLocaleDateString('en-PK')}
              </span>
              <span className="text-muted">{PAYOUT_STATUS[p.status] ?? p.status}</span>
              <span className="font-semibold text-navy-700">{formatRs(p.amount)}</span>
            </li>
          ))}
        </ul>
      </Card>
    </PageShell>
  );
}

function Tile({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <Card>
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 text-2xl font-bold text-navy-700">{value}</p>
      <p className="mt-1 text-xs text-muted">{hint}</p>
    </Card>
  );
}
