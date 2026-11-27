'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatRs } from '@dastras/shared';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, Field, Input, Spinner, Textarea } from '@/components/ui/field';
import { AdminTitle, Pill, askReason, privateFileUrl, useAdminAction } from '@/components/admin/ui';

interface Form {
  userId: string;
  role: 'customer' | 'tasker';
  name: string;
  agreed: string;
  statement: string;
  proposedToTasker: number;
  evidence: string[];
  createdAt: string;
}
interface Case {
  id: string;
  status: string;
  task: { id: string; title: string; status: string };
  formsDueAt: string;
  reviewStartedAt: string | null;
  slaEndsAt: string | null;
  held: number;
  customerId: string;
  taskerId: string;
  forms: Form[];
  decision: { toTasker: number; refund: number; reason: string | null } | null;
  timeline: {
    event: string;
    from_status: string | null;
    to_status: string;
    actor_role: string;
    at: string;
  }[];
  transcript: { senderId: string | null; kind: string; body: string; at: string }[];
}

/** A07 · Dispute case: forms, evidence, chat, timeline, decision (ledger pays it out). */
export default function AdminDisputeCase() {
  const { id } = useParams<{ id: string }>();
  const q = useQuery({
    queryKey: ['admin-dispute', id],
    queryFn: () => api<Case>(`/admin/disputes/${id}`),
  });
  const action = useAdminAction([
    ['admin-dispute', id],
    ['admin-disputes'],
    ['admin-overview'],
    ['admin-ledger-summary'],
  ]);
  const [toTasker, setToTasker] = useState('');
  const [reason, setReason] = useState('');
  const [now] = useState(Date.now);

  if (q.isLoading || !q.data) return <Spinner />;
  const c = q.data;
  const heldRs = c.held / 100;
  const t = Number(toTasker || 0);
  const refund = heldRs - t;
  const open = c.status === 'AWAITING_FORMS' || c.status === 'UNDER_REVIEW';
  const slaDays = c.slaEndsAt ? Math.ceil((new Date(c.slaEndsAt).getTime() - now) / 864e5) : null;
  const who = (uid: string | null) =>
    uid === c.customerId ? 'Customer' : uid === c.taskerId ? 'Tasker' : 'System';

  return (
    <>
      <AdminTitle title={c.task.title} sub={`Dispute · ${formatRs(c.held)} held`}>
        <div className="flex items-center gap-2">
          <Pill tone={open ? 'brand' : 'success'}>{c.status.replace(/_/g, ' ').toLowerCase()}</Pill>
          {slaDays !== null && open && (
            <Pill tone={slaDays <= 2 ? 'danger' : 'navy'}>SLA: {slaDays} days left</Pill>
          )}
          {c.status === 'AWAITING_FORMS' && (
            <Pill>Forms due {new Date(c.formsDueAt).toLocaleString('en-PK')}</Pill>
          )}
          <Link href={`/tasks/${c.task.id}`} className="text-sm font-semibold text-brand-600">
            Task →
          </Link>
        </div>
      </AdminTitle>

      <div className="grid gap-4 lg:grid-cols-2">
        {(['customer', 'tasker'] as const).map((role) => {
          const f = c.forms.find((x) => x.role === role);
          return (
            <Card key={role} className="space-y-2 text-sm">
              <h2 className="font-bold capitalize text-navy-700">{role}’s side</h2>
              {f ? (
                <>
                  <p className="text-muted">{f.name}</p>
                  <p>
                    <strong>Agreed:</strong> {f.agreed}
                  </p>
                  <p>
                    <strong>What went wrong:</strong> {f.statement}
                  </p>
                  <p>
                    <strong>Proposed to Tasker:</strong> {formatRs(f.proposedToTasker)} · refund{' '}
                    {formatRs(c.held - f.proposedToTasker)}
                  </p>
                  {f.evidence.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {f.evidence.map((e) => (
                        <a key={e} href={privateFileUrl(e)} target="_blank" rel="noreferrer">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={privateFileUrl(e)}
                            alt="Evidence"
                            className="size-20 rounded-lg object-cover"
                          />
                        </a>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <p className="text-muted">Not submitted yet.</p>
              )}
            </Card>
          );
        })}
      </div>

      {c.decision ? (
        <Card className="mt-4 bg-success-50 text-success-700">
          Decided: {formatRs(c.decision.toTasker)} to the Tasker, {formatRs(c.decision.refund)}{' '}
          refunded as credit. {c.decision.reason}
        </Card>
      ) : (
        <Card className="mt-4 space-y-4">
          <h2 className="text-lg font-bold text-navy-700">Decision</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Rs to Tasker"
              htmlFor="to-tasker"
              hint={`Service fee is taken only on this part. Held: Rs ${heldRs.toLocaleString()}`}
            >
              <Input
                id="to-tasker"
                inputMode="numeric"
                value={toTasker}
                onChange={(e) => setToTasker(e.target.value.replace(/\D/g, ''))}
              />
            </Field>
            <Field label="Rs refunded to Customer (as credit)" htmlFor="refund">
              <Input id="refund" value={refund >= 0 ? String(refund) : 'more than held'} disabled />
            </Field>
          </div>
          <Field label="Reasons (shown to both sides)" htmlFor="reason">
            <Textarea
              id="reason"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={refund < 0 || reason.trim().length < 3 || toTasker === ''}
              onClick={() =>
                action.mutate({
                  path: `/admin/disputes/${c.id}/decide`,
                  body: { toTasker: t, refund, reason },
                })
              }
            >
              Decide split
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                const r = askReason('End for misconduct by the Customer (all to Tasker)');
                if (r)
                  action.mutate({
                    path: `/admin/disputes/${c.id}/decide`,
                    body: { toTasker: 0, refund: 0, reason: r, misconductBy: 'customer' },
                  });
              }}
            >
              Misconduct: Customer
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                const r = askReason('End for misconduct by the Tasker (full refund)');
                if (r)
                  action.mutate({
                    path: `/admin/disputes/${c.id}/decide`,
                    body: { toTasker: 0, refund: 0, reason: r, misconductBy: 'tasker' },
                  });
              }}
            >
              Misconduct: Tasker
            </Button>
            {c.status === 'AWAITING_FORMS' && (
              <Button
                variant="ghost"
                onClick={() => {
                  const r = askReason('Lapse (no forms): task returns to its previous status');
                  if (r)
                    action.mutate({ path: `/admin/disputes/${c.id}/lapse`, body: { reason: r } });
                }}
              >
                Lapse
              </Button>
            )}
          </div>
        </Card>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="font-bold text-navy-700">Chat transcript (read-only)</h2>
          <div className="mt-2 max-h-80 space-y-1.5 overflow-y-auto text-sm">
            {c.transcript.length === 0 && <p className="text-muted">No messages.</p>}
            {c.transcript.map((m, i) => (
              <p key={i} className={m.kind === 'system' ? 'text-xs text-muted' : 'text-navy-700'}>
                <strong>{who(m.senderId)}:</strong> {m.body}{' '}
                <span className="text-xs text-muted">{new Date(m.at).toLocaleString('en-PK')}</span>
              </p>
            ))}
          </div>
        </Card>
        <Card>
          <h2 className="font-bold text-navy-700">Task timeline</h2>
          <ol className="mt-2 space-y-1 text-sm">
            {c.timeline.map((e, i) => (
              <li key={i} className="text-navy-700">
                <strong>{e.event}</strong> {e.from_status ?? '—'} → {e.to_status}{' '}
                <span className="text-xs text-muted">
                  ({e.actor_role}, {new Date(e.at).toLocaleString('en-PK')})
                </span>
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </>
  );
}
