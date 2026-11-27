'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Award, BadgeCheck, Clock, Search, TrendingUp, Wallet } from 'lucide-react';
import { formatBps, formatRs, type Earnings, type PayoutRow } from '@dastras/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/cn';
import { buttonVariants } from '@/components/ui/button';
import { Card, PageShell, Spinner } from '@/components/ui/field';
import { RequireAuth } from '@/components/auth/require-auth';
import { PastCustomers } from '@/components/rebooking/rebooking';
import { TrustMeter } from '@/components/onboarding/smart-onboarding';
import type { TrustScore } from '@dastras/shared';

interface TierInfo {
  tier: { name: string; rateBps: number };
  next: {
    name: string;
    rateBps: number;
    minEarnings: number;
    minCompletion: number;
    remaining: number;
  } | null;
  earned30d: number;
  completion: { rate: number | null; total: number; cancelled: number };
  offersSent: number;
  offersWon: number;
  winRate: number | null;
  tasksCompleted: number;
  rating: number | null;
  ratingCount: number;
  tiers: { name: string; rateBps: number; minEarnings: number }[];
}

const PAYOUT_STATUS: Record<string, string> = {
  SCHEDULED: 'Scheduled',
  SENT: 'Sent',
  FAILED: 'Failed',
  HELD_ID: 'Waiting for ID verification',
  HELD: 'On hold',
};

const pct = (x: number | null) => (x === null ? '—' : `${Math.round(x * 100)}%`);

/** S24 · Tasker dashboard: tier card, earnings, payouts. */
export default function TaskerDashboardPage() {
  return (
    <RequireAuth>
      <Dashboard />
    </RequireAuth>
  );
}

function Dashboard() {
  const { user } = useAuth();
  const tier = useQuery({ queryKey: ['me-tier'], queryFn: () => api<TierInfo>('/me/tier') });
  const earnings = useQuery({
    queryKey: ['me-earnings'],
    queryFn: () => api<Earnings>('/me/earnings'),
  });
  const payouts = useQuery({
    queryKey: ['me-payouts'],
    queryFn: () => api<PayoutRow[]>('/me/payouts'),
  });
  const trust = useQuery({ queryKey: ['me-trust'], queryFn: () => api<TrustScore>('/me/trust') });
  const e = earnings.data;
  const t = tier.data;

  return (
    <PageShell>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-baseline gap-3 text-3xl font-bold text-navy-700">
            Tasker dashboard
            <span className="font-urdu text-2xl font-normal text-brand-600" lang="ur" dir="rtl">
              ڈیش بورڈ
            </span>
          </h1>
          <p className="text-muted">Welcome back, {user?.firstName}</p>
        </div>
        <Link href="/browse" className={buttonVariants()}>
          <Search className="size-4" aria-hidden /> Find tasks
        </Link>
      </div>

      <div className="mt-6 grid gap-5 lg:grid-cols-2">
        {/* Tier card */}
        <Card className="space-y-4">
          <div className="flex items-center gap-2 text-navy-700">
            <Award className="size-5 text-brand-600" aria-hidden />
            <h2 className="font-semibold">Your tier</h2>
          </div>
          {!t ? (
            <Spinner />
          ) : (
            <>
              <p className="text-4xl font-bold text-navy-700">
                {t.tier.name}
                <span className="ms-2 text-base font-semibold text-muted">
                  · fee {formatBps(t.tier.rateBps)}
                </span>
              </p>
              <p className="text-sm text-muted">
                {formatRs(t.earned30d)} earned in the last 30 days.
                {t.next
                  ? ` Reach ${formatRs(t.next.minEarnings)} for a ${formatBps(t.next.rateBps)} fee (${t.next.name}).`
                  : ' You’re on the lowest fee.'}
              </p>
              {t.next && (
                <div
                  className="h-2.5 overflow-hidden rounded-full bg-brand-100"
                  role="progressbar"
                  aria-label={`Progress to ${t.next.name}`}
                  aria-valuemin={0}
                  aria-valuemax={t.next.minEarnings}
                  aria-valuenow={t.earned30d}
                >
                  <div
                    className="h-full rounded-full bg-brand-600 transition-all"
                    style={{
                      width: `${Math.min(100, (t.earned30d / t.next.minEarnings) * 100)}%`,
                    }}
                  />
                </div>
              )}
              <ol className="grid grid-cols-4 gap-1 text-center text-[11px]">
                {t.tiers.map((x) => (
                  <li
                    key={x.name}
                    className={cn(
                      'rounded-lg px-1 py-1.5',
                      x.name === t.tier.name
                        ? 'bg-navy-700 font-semibold text-white'
                        : 'bg-cream text-muted',
                    )}
                  >
                    {x.name}
                    <br />
                    {formatBps(x.rateBps)}
                  </li>
                ))}
              </ol>
              <dl className="divide-y divide-line text-sm">
                <Row
                  label="Completion rating (last 20)"
                  value={
                    t.completion.total < 5
                      ? `${pct(t.completion.rate)} · new`
                      : pct(t.completion.rate)
                  }
                />
                <Row label="Offers sent · Win rate" value={`${t.offersSent} · ${pct(t.winRate)}`} />
                <Row
                  label="Jobs completed · Rating"
                  value={`${t.tasksCompleted} · ${t.rating ? `${t.rating.toFixed(1)}★ (${t.ratingCount})` : 'no reviews yet'}`}
                />
              </dl>
              <p className="text-xs text-muted">
                Your fee is locked on each task when the Customer accepts your offer. Only
                cancellations you cause lower your completion rating.
              </p>
            </>
          )}
        </Card>

        {/* Earnings */}
        <Card className="space-y-4">
          <div className="flex items-center gap-2 text-navy-700">
            <Wallet className="size-5 text-brand-600" aria-hidden />
            <h2 className="font-semibold">Earnings</h2>
          </div>
          {earnings.isLoading || !e ? (
            <Spinner />
          ) : (
            <>
              <dl className="divide-y divide-line text-sm">
                <Row label="Held in Protected Payments" value={formatRs(e.held)} />
                <Row label="Awaiting release" value={formatRs(e.awaitingRelease)} />
                <Row label="Available to pay out" value={formatRs(e.available)} />
                <Row label="Paid out" value={formatRs(e.paidOut)} />
              </dl>
              <p className="flex items-center gap-2 text-xs text-muted">
                <TrendingUp className="size-4" aria-hidden />
                Next payout{' '}
                {new Date(e.nextPayoutDate).toLocaleString('en-PK', {
                  weekday: 'short',
                  hour: 'numeric',
                  minute: '2-digit',
                })}
              </p>
              {e.heldForId > 0 && (
                <div className="flex gap-3 rounded-xl bg-brand-50 p-3">
                  <BadgeCheck className="mt-0.5 size-5 shrink-0 text-brand-600" aria-hidden />
                  <div className="text-sm text-brand-800">
                    <p>
                      <strong>{formatRs(e.heldForId)}</strong> is waiting for your ID check. Payouts
                      are held until your CNIC is verified.
                    </p>
                    <Link
                      href="/verification"
                      className={cn(buttonVariants({ size: 'sm' }), 'mt-2')}
                    >
                      Verify ID
                    </Link>
                  </div>
                </div>
              )}
            </>
          )}
        </Card>
      </div>

      <Card className="mt-5">
        <h2 className="font-semibold text-navy-700">Recent payouts</h2>
        {payouts.data?.length === 0 && (
          <p className="mt-2 text-sm text-muted">
            No payouts yet. Released payments are paid out daily at 10:00.
          </p>
        )}
        <ul className="mt-2 divide-y divide-line">
          {payouts.data?.map((p) => (
            <li key={p.id} className="flex items-center justify-between py-3 text-sm">
              <span className="flex items-center gap-2 text-navy-700">
                <Clock className="size-4 text-muted" aria-hidden />
                {new Date(p.sentAt ?? p.scheduledFor).toLocaleDateString('en-PK', {
                  day: 'numeric',
                  month: 'short',
                })}{' '}
                · Dastras Wallet
              </span>
              <span className="text-muted">{PAYOUT_STATUS[p.status] ?? p.status}</span>
              <span className="font-semibold text-navy-700">{formatRs(p.amount)}</span>
            </li>
          ))}
        </ul>
      </Card>

      {trust.data && (
        <Card className="mt-5 space-y-3">
          <h2 className="font-semibold text-navy-700">Your Trust Score</h2>
          <p className="text-sm text-muted">
            Customers see this on your profile and offers. Raise it with the steps below.
          </p>
          <TrustMeter trust={trust.data} compact />
        </Card>
      )}

      <PastCustomers />
    </PageShell>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <dt className="text-muted">{label}</dt>
      <dd className="font-semibold text-navy-700">{value}</dd>
    </div>
  );
}
