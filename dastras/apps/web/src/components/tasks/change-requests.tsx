'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CalendarClock, CircleDollarSign, Clock, Info, XCircle } from 'lucide-react';
import {
  CANCEL_REASONS,
  CANCEL_REASON_LABELS,
  formatRs,
  responsibleFor,
  type CancelReason,
  type CancellationDTO,
  type PriceIncreaseDTO,
  type RescheduleDTO,
  type TaskChanges,
  type TaskDetail,
} from '@dastras/shared';
import { api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/button';
import { Card, Field, Input, Spinner, Textarea, inputClass } from '@/components/ui/field';
import { Dialog } from '@/components/ui/dialog';

type Kind = 'increase' | 'reschedule' | 'cancel';
const TIMES = ['morning', 'midday', 'afternoon', 'evening'] as const;

function useInvalidate(taskId: string) {
  const qc = useQueryClient();
  return async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['changes', taskId] }),
      qc.invalidateQueries({ queryKey: ['task', taskId] }),
      qc.invalidateQueries({ queryKey: ['receipt', taskId] }),
    ]);
  };
}

export function useTaskChanges(task: TaskDetail) {
  const live = ['ASSIGNED', 'COMPLETED', 'CANCELLED', 'CLOSED', 'DISPUTED'].includes(task.status);
  return useQuery({
    queryKey: ['changes', task.id, task.status],
    queryFn: () => api<TaskChanges>(`/tasks/${task.id}/changes`),
    enabled: live && (task.viewer.isOwner || task.viewer.isAssignedTasker),
  });
}

/** Banners for requests waiting on someone (S15/S23 "Review request"). */
export function ChangeBanners({ task }: { task: TaskDetail }) {
  const { data } = useTaskChanges(task);
  if (!data) return null;
  const me = data.viewerRole;
  const items = [
    ...data.priceIncreases
      .filter((p) => p.status === 'PENDING')
      .map((p) => <PriceBanner key={p.id} taskId={task.id} req={p} mine={p.requestedBy === me} />),
    ...data.reschedules
      .filter((r) => r.status === 'PENDING')
      .map((r) => (
        <RescheduleBanner key={r.id} taskId={task.id} req={r} mine={r.requestedBy === me} />
      )),
    ...data.cancellations
      .filter((c) => c.status === 'PENDING' || c.status === 'ESCALATED')
      .map((c) => (
        <CancelBanner key={c.id} taskId={task.id} req={c} mine={c.requestedBy === me} viewer={me} />
      )),
  ];
  if (!items.length) return null;
  return <div className="space-y-3">{items}</div>;
}

function Banner({
  icon: Icon,
  tone = 'brand',
  title,
  children,
  actions,
}: {
  icon: typeof Info;
  tone?: 'brand' | 'danger' | 'navy';
  title: string;
  children?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        'rounded-2xl border p-4',
        tone === 'danger'
          ? 'border-danger-700/20 bg-danger-50'
          : tone === 'navy'
            ? 'border-navy-100 bg-navy-50'
            : 'border-brand-200 bg-brand-50',
      )}
      role="status"
    >
      <div className="flex gap-3">
        <Icon
          className={cn(
            'mt-0.5 size-5 shrink-0',
            tone === 'danger' ? 'text-danger-700' : 'text-brand-700',
          )}
          aria-hidden
        />
        <div className="flex-1 space-y-1">
          <p className="font-semibold text-navy-700">{title}</p>
          {children && <div className="text-sm text-muted">{children}</div>}
          {actions && <div className="flex flex-wrap gap-2 pt-2">{actions}</div>}
        </div>
      </div>
    </div>
  );
}

function PriceBanner({
  taskId,
  req,
  mine,
}: {
  taskId: string;
  req: PriceIncreaseDTO;
  mine: boolean;
}) {
  const done = useInvalidate(taskId);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState('');
  const [idempotencyKey] = useState(() => `pi-approve-${crypto.randomUUID()}`);
  const act = useMutation({
    mutationFn: (action: 'approve' | 'decline' | 'withdraw') =>
      api(`/price-increases/${req.id}/${action}`, {
        method: 'POST',
        body: action === 'decline' ? { reason } : {},
        idempotencyKey: action === 'approve' ? idempotencyKey : undefined,
      }),
    onSuccess: async (_d, action) => {
      toast.success(
        action === 'approve'
          ? `Paid ${formatRs(req.amountAdd)}. The price is updated.`
          : action === 'decline'
            ? 'Request declined'
            : 'Request withdrawn',
      );
      await done();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Banner
      icon={CircleDollarSign}
      title={
        mine
          ? `You asked to add ${formatRs(req.amountAdd)}`
          : `The Tasker asked to add ${formatRs(req.amountAdd)}`
      }
      actions={
        mine ? (
          <Button
            size="sm"
            variant="outline"
            disabled={act.isPending}
            onClick={() => act.mutate('withdraw')}
          >
            Withdraw request
          </Button>
        ) : declining ? (
          <form
            className="flex w-full flex-col gap-2 sm:flex-row"
            onSubmit={(e) => {
              e.preventDefault();
              act.mutate('decline');
            }}
          >
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Why are you declining?"
              aria-label="Reason for declining"
              className="py-2"
            />
            <Button
              size="sm"
              variant="outline"
              disabled={reason.trim().length < 3 || act.isPending}
            >
              Decline
            </Button>
          </form>
        ) : (
          <>
            <Button
              size="sm"
              disabled={act.isPending || act.isSuccess}
              onClick={() => act.mutate('approve')}
            >
              {act.isPending && <Spinner />} Approve &amp; pay {formatRs(req.amountAdd)}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setDeclining(true)}>
              Decline
            </Button>
          </>
        )
      }
    >
      “{req.reason}”
      {!mine && ' Approving charges your wallet now and adds it to the Protected Payment.'}
    </Banner>
  );
}

function RescheduleBanner({
  taskId,
  req,
  mine,
}: {
  taskId: string;
  req: RescheduleDTO;
  mine: boolean;
}) {
  const done = useInvalidate(taskId);
  const act = useMutation({
    mutationFn: (action: 'accept' | 'decline' | 'withdraw') =>
      api(`/reschedules/${req.id}/${action}`, { method: 'POST' }),
    onSuccess: async (_d, a) => {
      toast.success(
        a === 'accept' ? 'New date agreed' : a === 'decline' ? 'Declined' : 'Withdrawn',
      );
      await done();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const when = `${formatDate(req.newDate)}${req.timeOfDay ? `, ${req.timeOfDay}` : ''}`;
  return (
    <Banner
      icon={CalendarClock}
      tone="navy"
      title={mine ? `You asked to move it to ${when}` : `Reschedule request: ${when}`}
      actions={
        mine ? (
          <Button
            size="sm"
            variant="outline"
            disabled={act.isPending}
            onClick={() => act.mutate('withdraw')}
          >
            Withdraw request
          </Button>
        ) : (
          <>
            <Button
              size="sm"
              variant="navy"
              disabled={act.isPending}
              onClick={() => act.mutate('accept')}
            >
              Accept new date
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={act.isPending}
              onClick={() => act.mutate('decline')}
            >
              Decline
            </Button>
          </>
        )
      }
    >
      {req.note ? `“${req.note}”` : null}
    </Banner>
  );
}

function CancelBanner({
  taskId,
  req,
  mine,
  viewer,
}: {
  taskId: string;
  req: CancellationDTO;
  mine: boolean;
  viewer: 'customer' | 'tasker';
}) {
  const done = useInvalidate(taskId);
  const act = useMutation({
    mutationFn: (action: 'accept' | 'reject' | 'withdraw') =>
      api(`/cancellations/${req.id}/${action}`, { method: 'POST', body: {} }),
    onSuccess: async (_d, a) => {
      toast.success(
        a === 'accept'
          ? 'Task cancelled'
          : a === 'reject'
            ? 'Sent to Dastras Support'
            : 'Withdrawn',
      );
      await done();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const impact = impactText(req.responsible, req.feeAmount, viewer);
  if (req.status === 'ESCALATED') {
    return (
      <Banner icon={Clock} tone="navy" title="Cancellation under review by Dastras Support">
        {CANCEL_REASON_LABELS[req.reasonCode]}. The other side rejected the request, so our team
        will decide who is responsible. The task continues until then.
      </Banner>
    );
  }
  return (
    <Banner
      icon={XCircle}
      tone="danger"
      title={mine ? 'You asked to cancel this task' : 'Cancellation request'}
      actions={
        mine ? (
          <Button
            size="sm"
            variant="outline"
            disabled={act.isPending}
            onClick={() => act.mutate('withdraw')}
          >
            Withdraw request
          </Button>
        ) : (
          <>
            <Button
              size="sm"
              variant="danger"
              disabled={act.isPending}
              onClick={() => act.mutate('accept')}
            >
              {act.isPending && <Spinner />} Accept &amp; cancel
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={act.isPending}
              onClick={() => act.mutate('reject')}
            >
              Reject
            </Button>
          </>
        )
      }
    >
      <p>
        {CANCEL_REASON_LABELS[req.reasonCode]}
        {req.details ? `: “${req.details}”` : '.'}
      </p>
      <p className="mt-1">{impact}</p>
      {!mine && req.autoAcceptAt && (
        <p className="mt-1 text-xs">
          If you don’t answer by {new Date(req.autoAcceptAt).toLocaleString('en-PK')}, it is
          accepted automatically.
        </p>
      )}
    </Banner>
  );
}

function impactText(responsible: string, fee: number, viewer: 'customer' | 'tasker'): string {
  if (responsible === 'nobody')
    return 'Nobody is responsible: the Customer gets everything back as credit and no fees apply.';
  if (responsible === 'customer')
    return viewer === 'customer'
      ? `You’re responsible: the task price comes back as credit, the ${formatRs(fee)} connection fee is kept, and it counts on your completion rate.`
      : `The Customer is responsible: they get the price back as credit and keep no fee refund. Your completion rate is not affected.`;
  return viewer === 'tasker'
    ? `You’re responsible: the Customer gets a full refund and a ${formatRs(fee)} cancellation fee comes off your next payout. It counts on your completion rate.`
    : `The Tasker is responsible: you get everything back (incl. the connection fee) as credit.`;
}

function formatDate(iso: string) {
  return new Date(`${iso}T00:00:00`).toLocaleDateString('en-PK', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

/** "Need a change?" card (S15/S23): Increase price · Reschedule · Cancel. */
export function NeedAChange({ task }: { task: TaskDetail }) {
  const { data } = useTaskChanges(task);
  const [open, setOpen] = useState<Kind | null>(null);
  if (!data) return null;
  if (!data.canIncrease && !data.canReschedule && !data.canCancel) return null;
  return (
    <Card className="space-y-3">
      <h2 className="text-lg font-bold text-navy-700">Need a change?</h2>
      <div className="flex flex-wrap gap-2">
        {data.canIncrease && (
          <Button variant="outline" onClick={() => setOpen('increase')}>
            Increase price
          </Button>
        )}
        {data.canReschedule && (
          <Button variant="outline" onClick={() => setOpen('reschedule')}>
            Reschedule
          </Button>
        )}
        {data.canCancel && (
          <Button variant="outline" onClick={() => setOpen('cancel')}>
            Cancel
          </Button>
        )}
      </div>
      <p className="text-xs text-muted">
        {data.increasesLeft} of 3 price increases left. Changes are agreed inside Dastras so your
        payment stays protected.
      </p>
      {open === 'increase' && (
        <IncreaseDialog task={task} changes={data} onClose={() => setOpen(null)} />
      )}
      {open === 'reschedule' && <RescheduleDialog task={task} onClose={() => setOpen(null)} />}
      {open === 'cancel' && (
        <CancelDialog
          task={task}
          changes={data}
          onClose={() => setOpen(null)}
          onSwitch={(k) => setOpen(k)}
        />
      )}
    </Card>
  );
}

function IncreaseDialog({
  task,
  changes,
  onClose,
}: {
  task: TaskDetail;
  changes: TaskChanges;
  onClose: () => void;
}) {
  const done = useInvalidate(task.id);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [idempotencyKey] = useState(() => `pi-${crypto.randomUUID()}`);
  const isCustomer = changes.viewerRole === 'customer';
  const rs = Number(amount || 0);
  const submit = useMutation({
    mutationFn: () =>
      api<{ status: string }>(`/tasks/${task.id}/price-increases`, {
        method: 'POST',
        body: { amountAdd: rs, reason },
        idempotencyKey,
      }),
    onSuccess: async (r) => {
      toast.success(
        r.status === 'APPROVED'
          ? `Paid ${formatRs(rs * 100)}. The new price is held safely.`
          : 'Request sent. The Customer will approve or decline it.',
      );
      await done();
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Dialog open onClose={onClose} title="Increase price">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (rs > 0 && reason.trim().length >= 3) submit.mutate();
        }}
      >
        <p className="text-sm text-muted">
          {isCustomer
            ? 'Pay for extra work now. It’s added to the Protected Payment and released with the rest.'
            : 'Ask the Customer to pay for extra work. They approve (and pay) or decline.'}
        </p>
        <Field label="Amount to add" htmlFor="pi-amount" hint="Whole rupees. Not the new total.">
          <div className="flex overflow-hidden rounded-xl border border-line">
            <span className="flex items-center border-e border-line bg-cream px-3 font-semibold text-navy-700">
              Rs
            </span>
            <input
              id="pi-amount"
              inputMode="numeric"
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/\D/g, '').slice(0, 7))}
              className="w-full px-3 py-2.5 text-navy-700 outline-none"
              placeholder="500"
            />
          </div>
        </Field>
        <Field label="What is the extra work?" htmlFor="pi-reason">
          <Textarea
            id="pi-reason"
            rows={2}
            value={reason}
            maxLength={500}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. A new mixer cartridge was needed"
            className="min-h-20"
          />
        </Field>
        <p className="text-xs text-muted">
          {changes.increasesLeft} of 3 increases left. The connection fee doesn’t change; the
          Tasker’s service fee applies at their locked rate.
        </p>
        <Button
          size="lg"
          className="w-full"
          disabled={!rs || reason.trim().length < 3 || submit.isPending || submit.isSuccess}
        >
          {submit.isPending && <Spinner />}
          {isCustomer ? `Pay ${rs ? formatRs(rs * 100) : ''}` : 'Send request'}
        </Button>
      </form>
    </Dialog>
  );
}

function RescheduleDialog({ task, onClose }: { task: TaskDetail; onClose: () => void }) {
  const done = useInvalidate(task.id);
  const [date, setDate] = useState('');
  const [time, setTime] = useState<(typeof TIMES)[number] | ''>('');
  const [note, setNote] = useState('');
  const today = new Date().toISOString().slice(0, 10);
  const submit = useMutation({
    mutationFn: () =>
      api(`/tasks/${task.id}/reschedules`, {
        method: 'POST',
        body: { newDate: date, timeOfDay: time || null, note: note || undefined },
      }),
    onSuccess: async () => {
      toast.success('Reschedule request sent');
      await done();
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Dialog open onClose={onClose} title="Reschedule">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (date) submit.mutate();
        }}
      >
        <p className="text-sm text-muted">
          Suggest a new date. The other side accepts or declines; nothing changes until they do.
        </p>
        <Field label="New date" htmlFor="rs-date">
          <Input
            id="rs-date"
            type="date"
            min={today}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </Field>
        <div>
          <p className="mb-1.5 text-sm font-semibold text-navy-700">Time of day (optional)</p>
          <div className="flex flex-wrap gap-2">
            {TIMES.map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={time === t}
                onClick={() => setTime(time === t ? '' : t)}
                className={cn(
                  'rounded-full border px-3 py-1.5 text-sm font-semibold capitalize',
                  time === t
                    ? 'border-brand-600 bg-brand-600 text-white'
                    : 'border-line bg-white text-navy-700',
                )}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
        <Field label="Note (optional)" htmlFor="rs-note">
          <Input
            id="rs-note"
            value={note}
            maxLength={500}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
        <Button size="lg" className="w-full" disabled={!date || submit.isPending}>
          {submit.isPending && <Spinner />} Send request
        </Button>
      </form>
    </Dialog>
  );
}

function CancelDialog({
  task,
  changes,
  onClose,
  onSwitch,
}: {
  task: TaskDetail;
  changes: TaskChanges;
  onClose: () => void;
  onSwitch: (k: Kind) => void;
}) {
  const done = useInvalidate(task.id);
  const [step, setStep] = useState<'before' | 'form'>('before');
  const [reason, setReason] = useState<CancelReason | ''>('');
  const [details, setDetails] = useState('');
  const me = changes.viewerRole;
  const responsible = reason ? responsibleFor(reason, me) : null;
  const fee = responsible === 'nobody' ? 0 : changes.connectionFee;
  const submit = useMutation({
    mutationFn: () =>
      api(`/tasks/${task.id}/cancellations`, {
        method: 'POST',
        body: { reasonCode: reason, details: details || undefined },
      }),
    onSuccess: async () => {
      toast.success('Cancellation request sent. They have 48 hours to answer.');
      await done();
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <Dialog open onClose={onClose} title="Cancel this task">
      {step === 'before' ? (
        <div className="space-y-4">
          <div className="rounded-2xl bg-brand-50 p-4 text-sm text-brand-800">
            <p className="font-semibold">Before you cancel</p>
            <p className="mt-1">
              Most problems are fixed by moving the date or agreeing a fair price. Cancelling counts
              against whoever is responsible: they pay a fee equal to the connection fee (
              {formatRs(changes.connectionFee)}) and their completion rate drops.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {changes.canReschedule && (
              <Button variant="outline" onClick={() => onSwitch('reschedule')}>
                Reschedule instead
              </Button>
            )}
            {changes.canIncrease && (
              <Button variant="outline" onClick={() => onSwitch('increase')}>
                Change the price instead
              </Button>
            )}
          </div>
          <Button variant="danger" className="w-full" onClick={() => setStep('form')}>
            I still want to cancel
          </Button>
        </div>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (reason) submit.mutate();
          }}
        >
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-semibold text-navy-700">
              Why do you want to cancel?
            </legend>
            {CANCEL_REASONS.map((r) => (
              <label
                key={r}
                className={cn(
                  'flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 text-sm',
                  reason === r ? 'border-brand-600 bg-brand-50' : 'border-line',
                )}
              >
                <input
                  type="radio"
                  name="reason"
                  className="accent-brand-600"
                  checked={reason === r}
                  onChange={() => setReason(r)}
                />
                <span className="text-navy-700">{CANCEL_REASON_LABELS[r]}</span>
              </label>
            ))}
          </fieldset>
          {responsible && (
            <p className="rounded-xl bg-navy-50 p-3 text-sm text-navy-700">
              {impactText(responsible, fee, me)}
            </p>
          )}
          <Field label="Details (optional)" htmlFor="cx-details">
            <textarea
              id="cx-details"
              rows={2}
              className={cn(inputClass, 'min-h-20')}
              value={details}
              maxLength={1000}
              onChange={(e) => setDetails(e.target.value)}
            />
          </Field>
          <p className="text-xs text-muted">
            The other side can accept or reject. If they don’t answer in 48 hours it’s accepted
            automatically. You can withdraw until they answer.
          </p>
          <Button
            size="lg"
            variant="danger"
            className="w-full"
            disabled={!reason || submit.isPending}
          >
            {submit.isPending && <Spinner />} Send request
          </Button>
        </form>
      )}
    </Dialog>
  );
}
