'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatRs } from '@dastras/shared';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, Spinner } from '@/components/ui/field';
import { AdminTitle, Pill, askReason, useAdminAction } from '@/components/admin/ui';

interface Row {
  id: string;
  taskId: string;
  title: string;
  status: 'PENDING' | 'ESCALATED';
  reasonLabel: string;
  details: string | null;
  responsible: 'customer' | 'tasker' | 'nobody';
  feeAmount: number;
  requestedBy: 'customer' | 'tasker';
  customer: string;
  tasker: string | null;
  price: number | null;
  connectionFee: number | null;
  createdAt: string;
}

/** A06 · Cancellations: rejected requests escalate here; staff set responsibility or waive. */
export default function AdminCancellations() {
  const q = useQuery({
    queryKey: ['admin-cancellations'],
    queryFn: () => api<Row[]>('/admin/cancellations'),
  });
  const action = useAdminAction([['admin-cancellations'], ['admin-overview']]);
  if (q.isLoading || !q.data) return <Spinner />;
  const escalated = q.data.filter((r) => r.status === 'ESCALATED');
  const pending = q.data.filter((r) => r.status === 'PENDING');

  return (
    <>
      <AdminTitle
        title="Cancellations"
        sub="Rejected cancellation requests. Decide who is responsible, or keep the task going."
      />
      {escalated.length === 0 && (
        <Card className="text-sm text-muted">No escalated cancellations. 🎉</Card>
      )}
      <div className="space-y-4">
        {escalated.map((r) => (
          <CaseCard
            key={r.id}
            row={r}
            busy={action.isPending}
            onResolve={(body, label) => {
              const reason = askReason(label);
              if (reason)
                action.mutate({
                  path: `/admin/cancellations/${r.id}/resolve`,
                  body: { ...body, reason },
                });
            }}
          />
        ))}
      </div>
      {pending.length > 0 && (
        <>
          <h2 className="mb-2 mt-8 font-semibold text-navy-700">
            Waiting on the other side ({pending.length})
          </h2>
          <Card className="divide-y divide-line p-0">
            {pending.map((r) => (
              <div
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm"
              >
                <Link
                  href={`/tasks/${r.taskId}`}
                  className="font-semibold text-navy-700 hover:underline"
                >
                  {r.title}
                </Link>
                <span className="text-muted">
                  {r.reasonLabel} · auto-accepts 48 h after{' '}
                  {new Date(r.createdAt).toLocaleString('en-PK')}
                </span>
              </div>
            ))}
          </Card>
        </>
      )}
    </>
  );
}

function CaseCard({
  row: r,
  busy,
  onResolve,
}: {
  row: Row;
  busy: boolean;
  onResolve: (
    body: { outcome: 'cancel' | 'keep'; responsible?: string; waiveFee?: boolean },
    label: string,
  ) => void;
}) {
  const [responsible, setResponsible] = useState(r.responsible);
  return (
    <Card className="space-y-3" role="article">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <Link
            href={`/tasks/${r.taskId}`}
            className="text-lg font-bold text-navy-700 hover:underline"
          >
            {r.title}
          </Link>
          <p className="text-sm text-muted">
            Customer {r.customer} · Tasker {r.tasker ?? '—'} · held{' '}
            {r.price !== null ? formatRs(r.price) : '—'} + fee{' '}
            {r.connectionFee !== null ? formatRs(r.connectionFee) : '—'}
          </p>
        </div>
        <Pill tone="brand">Escalated</Pill>
      </div>
      <p className="text-sm text-navy-700">
        The {r.requestedBy} asked to cancel: <strong>{r.reasonLabel}</strong>
        {r.details ? ` — “${r.details}”` : ''}. The other side rejected it.
      </p>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold text-navy-700">Responsible:</span>
        {(['customer', 'tasker', 'nobody'] as const).map((x) => (
          <button
            key={x}
            type="button"
            aria-pressed={responsible === x}
            onClick={() => setResponsible(x)}
            className={
              responsible === x
                ? 'rounded-full bg-navy-700 px-3 py-1 font-semibold capitalize text-white'
                : 'rounded-full border border-line px-3 py-1 capitalize text-navy-700'
            }
          >
            {x}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="danger"
          disabled={busy}
          onClick={() =>
            onResolve(
              { outcome: 'cancel', responsible, waiveFee: false },
              `Cancel with the ${responsible} responsible`,
            )
          }
        >
          Cancel ({responsible} responsible)
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() =>
            onResolve(
              { outcome: 'cancel', responsible, waiveFee: true },
              'Cancel and waive the fee',
            )
          }
        >
          Cancel, waive fee
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => onResolve({ outcome: 'keep' }, 'Keep the task going')}
        >
          Keep the task going
        </Button>
      </div>
    </Card>
  );
}
