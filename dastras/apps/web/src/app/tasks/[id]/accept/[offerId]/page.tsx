'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft, ShieldCheck, Wallet } from 'lucide-react';
import { formatRs, type AcceptQuote, type AcceptResult, type TaskDetail } from '@dastras/shared';
import { api, ApiError, errorMessage } from '@/lib/api';
import { useViewer } from '@/lib/auth';
import { whenLabel } from '@/lib/format';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card, PageShell, Spinner } from '@/components/ui/field';
import { RequireAuth } from '@/components/auth/require-auth';

/** S14 · Accept & pay (§19.5). */
export default function AcceptPage() {
  return (
    <RequireAuth>
      <Accept />
    </RequireAuth>
  );
}

function Accept() {
  const { id, offerId } = useParams<{ id: string; offerId: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const { viewerKey } = useViewer();
  // One key per page load: a double click or a retry replays instead of charging twice.
  const [idempotencyKey] = useState(() => `accept-${crypto.randomUUID()}`);
  const [useCredits, setUseCredits] = useState(true);

  const task = useQuery({
    queryKey: ['task', id, viewerKey],
    queryFn: () => api<TaskDetail>(`/tasks/${id}`),
  });
  const quote = useQuery({
    queryKey: ['accept-quote', id, offerId],
    queryFn: () => api<AcceptQuote>(`/tasks/${id}/accept-quote?offerId=${offerId}`),
  });

  const pay = useMutation({
    mutationFn: () =>
      api<AcceptResult>(`/tasks/${id}/accept`, {
        method: 'POST',
        body: { offerId, useCredits },
        idempotencyKey,
      }),
    onSuccess: async (r) => {
      await qc.invalidateQueries({ queryKey: ['task', id] });
      await qc.invalidateQueries({ queryKey: ['offers', id] });
      toast.success(`You assigned ${r.taskerName}`);
      router.replace(`/tasks/${id}`);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 409) {
        toast.error(e.message);
        void qc.invalidateQueries({ queryKey: ['task', id] });
      }
    },
  });

  if (task.isLoading || quote.isLoading) {
    return (
      <PageShell narrow>
        <div className="flex justify-center py-20 text-navy-700">
          <Spinner className="size-6" />
        </div>
      </PageShell>
    );
  }
  if (!task.data || !quote.data) {
    return (
      <PageShell narrow>
        <Card className="text-center text-navy-700">We couldn’t load this offer.</Card>
      </PageShell>
    );
  }

  const q = quote.data;
  const t = task.data;
  const credits = useCredits ? Math.min(q.creditsAvailable, q.total) : 0;
  const toCharge = q.total - credits;
  const enough = q.walletBalance >= toCharge;

  return (
    <PageShell narrow>
      <Link
        href={`/tasks/${id}`}
        className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-navy-700 hover:text-brand-600"
      >
        <ArrowLeft className="size-4" aria-hidden /> Back to offers
      </Link>
      <h1 className="text-2xl font-bold text-navy-700">Accept offer & pay</h1>

      <Card className="mt-5 space-y-4">
        <div className="flex items-center gap-3">
          <Avatar src={q.tasker.avatarUrl} name={q.tasker.displayName} size={48} />
          <div>
            <p className="font-semibold text-navy-700">{q.tasker.displayName}</p>
            <p className="text-sm text-muted">
              {t.title} · {whenLabel(t.dateType, t.dueDate, t.timeOfDay)}
            </p>
          </div>
        </div>

        <dl className="space-y-2 border-t border-line pt-4 text-sm">
          <Row label="Offer price" value={formatRs(q.price)} />
          <Row
            label="Connection fee"
            value={formatRs(q.connectionFee)}
            hint="One-time fee, fixed now"
          />
          {q.creditsAvailable > 0 && (
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 text-navy-700">
                <input
                  type="checkbox"
                  className="size-4 accent-brand-600"
                  checked={useCredits}
                  onChange={(e) => setUseCredits(e.target.checked)}
                />
                Use credits ({formatRs(q.creditsAvailable)} available)
              </label>
              {useCredits && <span className="text-success-700">−{formatRs(credits)}</span>}
            </div>
          )}
          <div className="flex items-center justify-between border-t border-line pt-3 text-base">
            <dt className="font-bold text-navy-700">Total to pay</dt>
            <dd className="text-2xl font-bold text-navy-700">{formatRs(toCharge)}</dd>
          </div>
        </dl>
      </Card>

      <Card className="mt-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-xl bg-navy-700 text-white">
            <Wallet className="size-5" aria-hidden />
          </span>
          <div>
            <p className="font-semibold text-navy-700">Dastras Wallet (demo)</p>
            <p className="text-sm text-muted">Balance {formatRs(q.walletBalance)}</p>
          </div>
        </div>
        {!enough && (
          <span className="text-sm font-semibold text-danger-700">Not enough balance</span>
        )}
      </Card>

      <p className="mt-4 flex gap-2 rounded-xl bg-success-50 p-3 text-sm text-success-700">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
        Your payment is protected and held by a licensed payment partner until you release it.
      </p>

      {pay.error && !(pay.error instanceof ApiError && pay.error.status === 409) && (
        <p className="mt-4 rounded-xl bg-danger-50 p-3 text-sm text-danger-700" role="alert">
          {errorMessage(pay.error)} Nothing was charged.
        </p>
      )}

      <Button
        size="lg"
        className="mt-5 w-full"
        disabled={pay.isPending || pay.isSuccess || t.status !== 'OPEN'}
        onClick={() => pay.mutate()}
      >
        {pay.isPending && <Spinner />} Confirm & pay {formatRs(toCharge)}
      </Button>
      {t.status !== 'OPEN' && (
        <p className="mt-2 text-center text-sm text-muted">This task is no longer open.</p>
      )}
    </PageShell>
  );
}

function Row({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex items-center justify-between">
      <dt className="text-navy-700">
        {label}
        {hint && <span className="ms-2 text-xs text-muted">{hint}</span>}
      </dt>
      <dd className="font-semibold text-navy-700">{value}</dd>
    </div>
  );
}
