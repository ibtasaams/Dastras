'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, XCircle } from 'lucide-react';
import { formatRs } from '@dastras/shared';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { Card, Spinner } from '@/components/ui/field';
import { AdminTitle } from '@/components/admin/ui';
import { AdminAnalytics } from '@/components/admin/analytics';

interface Overview {
  postedToday: number;
  assignedToday: number;
  gmv7d: number;
  gmv30d: number;
  monetisationRate: number | null;
  fillRate: number | null;
  offersPerOpenTask: number;
  medianTimeToFirstOfferMin: number | null;
  cancellationRate: number | null;
  disputeRate: number | null;
  moneyHeldNow: number;
  openDisputes: number;
  flaggedItems: number;
  pendingVerifications: number;
  escalatedCancellations: number;
  trialBalance: number;
}

const pct = (v: number | null) => (v === null ? '—' : `${(v * 100).toFixed(1)}%`);

/** A01 · Overview: §7 KPIs, money held now, queues with counts. */
export default function AdminOverview() {
  const q = useQuery({
    queryKey: ['admin-overview'],
    queryFn: () => api<Overview>('/admin/overview'),
    refetchInterval: 30_000,
  });
  if (q.isLoading || !q.data) return <Spinner />;
  const o = q.data;
  const balanced = o.trialBalance === 0;
  return (
    <>
      <AdminTitle title="Overview" sub="Live marketplace health (last 30 days unless stated)" />
      <Link
        href="/admin/payments"
        className={cn(
          'mb-5 flex items-center gap-3 rounded-2xl p-4 font-semibold',
          balanced ? 'bg-success-50 text-success-700' : 'bg-danger-50 text-danger-700',
        )}
      >
        {balanced ? (
          <CheckCircle2 className="size-6" aria-hidden />
        ) : (
          <XCircle className="size-6" aria-hidden />
        )}
        {balanced
          ? 'Ledger balanced: Rs 0.00'
          : `Ledger out of balance by ${formatRs(o.trialBalance)}`}
      </Link>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Tile
          label="Money held now"
          value={formatRs(o.moneyHeldNow)}
          href="/admin/payments"
          strong
        />
        <Tile
          label="Open disputes"
          value={o.openDisputes}
          href="/admin/disputes"
          alert={o.openDisputes > 0}
        />
        <Tile
          label="Flagged items"
          value={o.flaggedItems}
          href="/admin/moderation"
          alert={o.flaggedItems > 0}
        />
        <Tile
          label="Pending verifications"
          value={o.pendingVerifications}
          href="/admin/verifications"
          alert={o.pendingVerifications > 0}
        />
        <Tile label="Posted today" value={o.postedToday} />
        <Tile label="Assigned today" value={o.assignedToday} />
        <Tile label="GMV 7 days" value={formatRs(o.gmv7d)} />
        <Tile label="GMV 30 days" value={formatRs(o.gmv30d)} />
        <Tile
          label="Monetisation rate"
          value={pct(o.monetisationRate)}
          hint="(connection + service fees) ÷ GMV"
        />
        <Tile label="Fill rate" value={pct(o.fillRate)} hint="assigned ÷ posted" />
        <Tile label="Offers per open task" value={o.offersPerOpenTask} />
        <Tile
          label="Median time to first offer"
          value={o.medianTimeToFirstOfferMin === null ? '—' : `${o.medianTimeToFirstOfferMin} min`}
        />
        <Tile
          label="Cancellation rate"
          value={pct(o.cancellationRate)}
          hint="cancelled after assignment ÷ assigned"
        />
        <Tile label="Dispute rate" value={pct(o.disputeRate)} hint="disputes ÷ assigned" />
      </div>
      <div className="mt-8">
        <AdminAnalytics />
      </div>
    </>
  );
}

function Tile({
  label,
  value,
  hint,
  href,
  strong,
  alert,
}: {
  label: string;
  value: string | number;
  hint?: string;
  href?: string;
  strong?: boolean;
  alert?: boolean;
}) {
  const body = (
    <Card
      className={cn(
        'h-full',
        href && 'transition hover:shadow-md',
        strong && 'bg-navy-700 text-white',
      )}
    >
      <p className={cn('text-sm', strong ? 'text-navy-100' : 'text-muted')}>{label}</p>
      <p
        className={cn(
          'mt-1 text-2xl font-bold',
          strong ? 'text-white' : alert ? 'text-brand-600' : 'text-navy-700',
        )}
      >
        {value}
      </p>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </Card>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}
