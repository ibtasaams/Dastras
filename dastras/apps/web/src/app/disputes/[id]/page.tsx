'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Check } from 'lucide-react';
import { formatRs } from '@dastras/shared';
import { api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { Card, PageShell, Spinner } from '@/components/ui/field';
import { RequireAuth } from '@/components/auth/require-auth';
import { DisputeFormFields, type DisputeFormValue } from '@/components/tasks/dispute-dialog';

interface Case {
  id: string;
  status: string;
  task: { id: string; title: string };
  formsDueAt: string;
  slaEndsAt: string | null;
  held: number;
  myFormSubmitted: boolean;
  forms: {
    role: string;
    name: string;
    agreed: string;
    statement: string;
    proposedToTasker: number;
  }[];
  decision: { toTasker: number; refund: number; reason: string | null } | null;
}

const STEPS = ['Waiting for forms', 'Under review', 'Decided'];
const stepOf = (s: string) => (s === 'AWAITING_FORMS' ? 0 : s === 'UNDER_REVIEW' ? 1 : 2);

/** S32 · Dispute case page. */
export default function DisputePage() {
  return (
    <RequireAuth>
      <DisputeCase />
    </RequireAuth>
  );
}

function DisputeCase() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['dispute', id], queryFn: () => api<Case>(`/disputes/${id}`) });
  const submit = useMutation({
    mutationFn: (v: DisputeFormValue) =>
      api<Case>(`/disputes/${id}/submission`, { method: 'POST', body: v }),
    onSuccess: (c) => {
      qc.setQueryData(['dispute', id], c);
      toast.success('Thanks. Our team will review both sides.');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (q.isLoading || !q.data)
    return (
      <PageShell narrow>
        <Spinner />
      </PageShell>
    );
  const c = q.data;
  const at = stepOf(c.status);
  const ended = c.status === 'LAPSED';

  return (
    <PageShell narrow>
      <Link href={`/tasks/${c.task.id}`} className="text-sm font-semibold text-brand-600">
        ← {c.task.title}
      </Link>
      <h1 className="mt-2 text-2xl font-bold text-navy-700">Dispute</h1>
      <p className="text-sm text-muted">
        {formatRs(c.held)} stays held by the payment partner until a decision.
      </p>

      <ol className="mt-5 grid grid-cols-3 gap-2">
        {STEPS.map((s, i) => (
          <li key={s} className="flex flex-col gap-1">
            <span
              className={cn('h-1.5 rounded-full', !ended && i <= at ? 'bg-brand-600' : 'bg-line')}
            />
            <span className="text-xs font-semibold text-navy-700">
              {s} {!ended && i < at && <Check className="inline size-3" aria-hidden />}
            </span>
          </li>
        ))}
      </ol>

      {c.decision && (
        <Card className="mt-5 border-success-700 bg-success-50 text-success-700">
          <p className="font-bold">Decision</p>
          <p>
            {formatRs(c.decision.toTasker)} to the Tasker (before the service fee) ·{' '}
            {formatRs(c.decision.refund)} refunded to the Customer as credit.
          </p>
          {c.decision.reason && <p className="mt-1">{c.decision.reason}</p>}
        </Card>
      )}
      {ended && (
        <Card className="mt-5 text-sm text-navy-700">
          This dispute lapsed because no forms were sent. The task went back to where it was.
        </Card>
      )}
      {c.status === 'AWAITING_FORMS' && !c.myFormSubmitted && (
        <Card className="mt-5 space-y-3">
          <p className="font-bold text-navy-700">Tell us your side</p>
          <p className="text-sm text-muted">
            Due by {new Date(c.formsDueAt).toLocaleString('en-PK')}. If you don’t respond, our team
            decides on what we have.
          </p>
          <DisputeFormFields
            held={c.held}
            busy={submit.isPending}
            submitLabel="Send my side"
            onSubmit={(v) => submit.mutate(v)}
          />
        </Card>
      )}
      {c.status === 'UNDER_REVIEW' && c.slaEndsAt && (
        <Card className="mt-5 text-sm text-navy-700">
          Our team is reviewing both sides. You’ll get a written decision by{' '}
          {new Date(c.slaEndsAt).toLocaleDateString('en-PK')}.
        </Card>
      )}

      {c.forms.map((f) => (
        <Card key={f.role} className="mt-4 space-y-1 text-sm">
          <p className="font-semibold capitalize text-navy-700">
            {f.role}: {f.name}
          </p>
          <p>
            <strong>Agreed:</strong> {f.agreed}
          </p>
          <p>
            <strong>What went wrong:</strong> {f.statement}
          </p>
          <p>
            <strong>Proposed to Tasker:</strong> {formatRs(f.proposedToTasker)}
          </p>
        </Card>
      ))}
    </PageShell>
  );
}
