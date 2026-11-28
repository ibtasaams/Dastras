'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Camera, Check, MapPinned, MessageCircle, ShieldCheck, Star, X } from 'lucide-react';
import {
  formatBps,
  formatRs,
  type PublicProfile,
  type Receipt,
  type TaskDetail,
  type TaskReviewState,
} from '@dastras/shared';
import { api, errorMessage, uploadImage } from '@/lib/api';
import { compressImage } from '@/lib/image';
import { cn } from '@/lib/cn';
import { Avatar } from '@/components/ui/avatar';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, Spinner, Textarea } from '@/components/ui/field';
import { Dialog } from '@/components/ui/dialog';
import { RatingLine } from '@/components/ui/stars';
import { DisputeDialog } from './dispute-dialog';
import { ChangeBanners, NeedAChange } from './change-requests';
import { JobTracker } from './job-tracker';

const STEPS = ['Assigned', 'Payment held', 'Payment requested', 'Released'] as const;

function stepFor(status: TaskDetail['status']): number {
  if (status === 'ASSIGNED' || status === 'DISPUTED') return 1;
  if (status === 'COMPLETED') return 2;
  if (status === 'CLOSED') return 3;
  return -1;
}

/** S15 (owner) / S23 (assigned Tasker): manage the job until payment is released. */
export function AssignedPanel({ task }: { task: TaskDetail }) {
  const isOwner = task.viewer.isOwner;
  const receipt = useQuery({
    queryKey: ['receipt', task.id, task.status],
    queryFn: () => api<Receipt>(`/tasks/${task.id}/receipt`),
  });
  const tasker = useQuery({
    queryKey: ['profile', task.taskerId],
    queryFn: () => api<PublicProfile>(`/users/${task.taskerId}`),
    enabled: isOwner && !!task.taskerId,
  });
  const at = stepFor(task.status);

  return (
    <div className="space-y-6">
      <ChangeBanners task={task} />
      <JobTracker task={task} />
      <Card className="space-y-5">
        <ol className="grid grid-cols-4 gap-2" aria-label="Payment progress">
          {STEPS.map((s, i) => (
            <li key={s} className="flex flex-col gap-1">
              <span
                className={cn(
                  'h-1.5 rounded-full',
                  i < at ? 'bg-success-700' : i === at ? 'bg-brand-600' : 'bg-line',
                )}
              />
              <span
                className={cn('text-xs font-semibold', i <= at ? 'text-navy-700' : 'text-muted')}
              >
                {s}
                {i < at && <Check className="ms-1 inline size-3" aria-hidden />}
              </span>
            </li>
          ))}
        </ol>

        {isOwner && tasker.data && (
          <div className="flex items-center gap-3">
            <Avatar src={tasker.data.avatarUrl} name={tasker.data.displayName} size={52} />
            <div className="flex-1">
              <p className="text-sm text-muted">Your Tasker</p>
              <Link
                href={`/u/${tasker.data.id}`}
                className="font-semibold text-navy-700 hover:underline"
              >
                {tasker.data.displayName}
              </Link>
              <RatingLine
                rating={tasker.data.asTasker.rating}
                count={tasker.data.asTasker.ratingCount}
              />
            </div>
            <Link
              href={`/messages?with=${tasker.data.id}`}
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              <MessageCircle className="size-4" aria-hidden /> Message
            </Link>
          </div>
        )}

        {!isOwner && (
          <div className="flex items-center gap-3">
            <Avatar src={task.owner.avatarUrl} name={task.owner.displayName} size={44} />
            <div className="flex-1">
              <p className="text-sm text-muted">Customer</p>
              <p className="font-semibold text-navy-700">{task.owner.displayName}</p>
            </div>
            <Link
              href={`/messages?with=${task.owner.id}`}
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              <MessageCircle className="size-4" aria-hidden /> Message
            </Link>
          </div>
        )}

        {receipt.data && (
          <div className="rounded-2xl bg-navy-700 p-5 text-white">
            <p className="text-xs font-semibold uppercase tracking-wide text-brand-200">
              Protected Payment
            </p>
            <p className="mt-1 text-3xl font-bold">
              {formatRs((receipt.data.price ?? 0) + receipt.data.priceIncreases)}{' '}
              <span className="text-base font-normal text-navy-100">
                {task.status === 'CLOSED' ? 'released' : 'held'}
              </span>
            </p>
            {isOwner ? (
              <p className="mt-2 text-sm text-navy-100">
                You paid {formatRs(receipt.data.totalCharged)} incl. a{' '}
                {formatRs(receipt.data.connectionFee)} connection fee
                {receipt.data.creditsUsed > 0 &&
                  ` (${formatRs(receipt.data.creditsUsed)} from credits)`}
                . Held by a licensed payment partner until you release it.
              </p>
            ) : (
              receipt.data.taskerReceives !== null && (
                <p className="mt-2 text-sm text-navy-100">
                  You’ll receive {formatRs(receipt.data.taskerReceives)} after the{' '}
                  {formatBps(receipt.data.serviceRateBps ?? 0)} service fee.
                  {task.status === 'CLOSED'
                    ? ' Released to your balance.'
                    : ' Paid once the Customer releases it.'}
                </p>
              )
            )}
          </div>
        )}

        {!isOwner && task.exactLat !== null && task.exactLng !== null && (
          <a
            href={`https://www.google.com/maps/search/?api=1&query=${task.exactLat},${task.exactLng}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 text-sm font-semibold text-brand-600"
          >
            <MapPinned className="size-4" aria-hidden /> Open in Google Maps
          </a>
        )}

        {isOwner ? (
          <OwnerActions
            task={task}
            amount={receipt.data ? receipt.data.price + receipt.data.priceIncreases : null}
          />
        ) : (
          <TaskerActions task={task} />
        )}

        <ProblemSection
          task={task}
          held={receipt.data ? receipt.data.price + receipt.data.priceIncreases : null}
        />
      </Card>

      <NeedAChange task={task} />
      {task.status === 'CLOSED' && <ReviewCard task={task} />}
    </div>
  );
}

// ───────────── owner (S15 + S16) ─────────────

function OwnerActions({ task, amount }: { task: TaskDetail; amount: number | null }) {
  const [open, setOpen] = useState(false);
  if (task.status === 'ASSIGNED') {
    return (
      <p className="text-sm text-muted">
        The Tasker will request payment when the job is done. You can only release after that.
      </p>
    );
  }
  if (task.status === 'COMPLETED') {
    return (
      <>
        <div className="rounded-xl bg-brand-50 p-4">
          <p className="font-semibold text-brand-800">The Tasker has asked for payment.</p>
          <p className="text-sm text-brand-800">Check the work, then release the payment.</p>
        </div>
        <Button size="lg" className="w-full" onClick={() => setOpen(true)}>
          Release payment
        </Button>
        {open && amount !== null && (
          <ReleaseDialog task={task} amount={amount} onClose={() => setOpen(false)} />
        )}
      </>
    );
  }
  if (task.status === 'DISPUTED')
    return (
      <p className="text-sm text-danger-700">
        This task is in dispute. The payment stays held until our team decides.
      </p>
    );
  return null;
}

function ReleaseDialog({
  task,
  amount,
  onClose,
}: {
  task: TaskDetail;
  amount: number;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [checks, setChecks] = useState([false, false]);
  const [bonus, setBonus] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [idempotencyKey] = useState(() => `release-${crypto.randomUUID()}`);
  const bonusRs = Number(bonus || 0);

  const release = useMutation({
    mutationFn: () =>
      api(`/tasks/${task.id}/release`, {
        method: 'POST',
        body: { bonus: bonusRs },
        idempotencyKey,
      }),
    onSuccess: async () => {
      toast.success('Payment released');
      await qc.invalidateQueries({ queryKey: ['task', task.id] });
      await qc.invalidateQueries({ queryKey: ['receipt', task.id] });
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <Dialog open onClose={onClose} title="Release payment">
      {!confirm ? (
        <div className="space-y-4">
          <p className="text-sm text-muted">
            Once released, the money goes to the Tasker and can’t be pulled back.
          </p>
          {['The work is done as described', 'I have inspected the work'].map((label, i) => (
            <label key={label} className="flex items-center gap-3 text-navy-700">
              <input
                type="checkbox"
                className="size-5 accent-brand-600"
                checked={checks[i]}
                onChange={(e) =>
                  setChecks((c) => c.map((v, j) => (j === i ? e.target.checked : v)))
                }
              />
              {label}
            </label>
          ))}
          <div>
            <label htmlFor="bonus" className="text-sm font-semibold text-navy-700">
              Add a bonus (optional)
            </label>
            <div className="mt-1 flex overflow-hidden rounded-xl border border-line">
              <span className="flex items-center border-e border-line bg-cream px-3 font-semibold text-navy-700">
                Rs
              </span>
              <input
                id="bonus"
                inputMode="numeric"
                value={bonus}
                onChange={(e) => setBonus(e.target.value.replace(/\D/g, '').slice(0, 6))}
                className="w-full px-3 py-2.5 text-navy-700 outline-none"
                placeholder="0"
              />
            </div>
            <p className="mt-1 text-xs text-muted">
              Charged to your wallet now and paid to the Tasker in full.
            </p>
          </div>
          <Button
            size="lg"
            className="w-full"
            disabled={!checks.every(Boolean)}
            onClick={() => setConfirm(true)}
          >
            Release {formatRs(amount + bonusRs * 100)}
          </Button>
          <Link
            href={`/tasks/${task.id}#problem`}
            onClick={onClose}
            className="block text-center text-sm font-semibold text-brand-600"
          >
            Not happy? See your options
          </Link>
        </div>
      ) : (
        <div className="space-y-4 text-center">
          <ShieldCheck className="mx-auto size-10 text-brand-600" aria-hidden />
          <p className="text-lg font-bold text-navy-700">
            Release {formatRs(amount + bonusRs * 100)}?
          </p>
          <p className="text-sm text-muted">This can’t be undone.</p>
          <div className="flex gap-2">
            <Button variant="ghost" className="flex-1" onClick={() => setConfirm(false)}>
              Back
            </Button>
            <Button
              className="flex-1"
              disabled={release.isPending || release.isSuccess}
              onClick={() => release.mutate()}
            >
              {release.isPending && <Spinner />} Yes, release
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

// ───────────── tasker (S23) ─────────────

function TaskerActions({ task }: { task: TaskDetail }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [photos, setPhotos] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  const request = useMutation({
    mutationFn: () =>
      api(`/tasks/${task.id}/request-payment`, { method: 'POST', body: { photos } }),
    onSuccess: async () => {
      toast.success('Payment requested. The Customer has been notified.');
      setOpen(false);
      await qc.invalidateQueries({ queryKey: ['task', task.id] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const remind = useMutation({
    mutationFn: () => api(`/tasks/${task.id}/remind`, { method: 'POST' }),
    onSuccess: () => toast.success('Reminder sent'),
    onError: (e) => toast.error(errorMessage(e)),
  });

  async function add(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    try {
      for (const f of [...files].slice(0, 10 - photos.length)) {
        const url = await uploadImage(await compressImage(f));
        setPhotos((p) => [...p, url]);
      }
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (task.status === 'ASSIGNED') {
    return (
      <>
        <Button size="lg" className="w-full" onClick={() => setOpen(true)}>
          Request payment
        </Button>
        <Dialog open={open} onClose={() => setOpen(false)} title="Request payment">
          <div className="space-y-4">
            <p className="text-sm text-muted">
              Only request payment once the job is finished. Photos of the finished work help the
              Customer release quickly.
            </p>
            <div className="flex flex-wrap gap-2">
              {photos.map((p, i) => (
                <div
                  key={p}
                  className="relative size-20 overflow-hidden rounded-lg border border-line"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p} alt={`Proof ${i + 1}`} className="size-full object-cover" />
                  <button
                    type="button"
                    aria-label="Remove"
                    onClick={() => setPhotos((x) => x.filter((_, j) => j !== i))}
                    className="absolute end-1 top-1 rounded-full bg-black/60 p-0.5 text-white"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => file.current?.click()}
                disabled={busy}
                className="flex size-20 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-navy-700 text-xs text-navy-700"
              >
                {busy ? <Spinner /> : <Camera className="size-5" aria-hidden />} Photo
              </button>
              <input
                ref={file}
                type="file"
                accept="image/*"
                multiple
                className="sr-only"
                aria-label="Completion photos"
                onChange={(e) => void add(e.target.files)}
              />
            </div>
            <Button
              size="lg"
              className="w-full"
              onClick={() => request.mutate()}
              disabled={request.isPending}
            >
              {request.isPending && <Spinner />} Yes, the job is done
            </Button>
          </div>
        </Dialog>
      </>
    );
  }
  if (task.status === 'COMPLETED') {
    return (
      <div className="space-y-3">
        <div className="rounded-xl bg-brand-50 p-4 text-sm text-brand-800">
          <p className="font-semibold">Waiting for the Customer to release payment.</p>
          <p>If they don’t respond in 48 hours, Dastras Support will follow up with them.</p>
        </div>
        <Button variant="outline" onClick={() => remind.mutate()} disabled={remind.isPending}>
          Send a reminder
        </Button>
      </div>
    );
  }
  return null;
}

// ───────────── reviews (S33) ─────────────

function ReviewCard({ task }: { task: TaskDetail }) {
  const qc = useQueryClient();
  const state = useQuery({
    queryKey: ['review-state', task.id],
    queryFn: () => api<TaskReviewState>(`/tasks/${task.id}/reviews/state`),
  });
  const [stars, setStars] = useState(0);
  const [body, setBody] = useState('');
  const submit = useMutation({
    mutationFn: () =>
      api<TaskReviewState>(`/tasks/${task.id}/reviews`, {
        method: 'POST',
        body: { stars, body: body.trim() || undefined },
      }),
    onSuccess: (s) => {
      qc.setQueryData(['review-state', task.id], s);
      toast.success(
        s.mine?.status === 'PUBLISHED'
          ? 'Both reviews are now public'
          : 'Review saved. It goes public once they review you too.',
      );
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const s = state.data;
  if (!s) return null;
  const who = task.viewer.isOwner ? 'your Tasker' : 'the Customer';

  return (
    <Card className="space-y-4">
      <h2 className="text-lg font-bold text-navy-700">Review</h2>
      {s.mine ? (
        <div className="space-y-2 text-sm">
          <p className="text-navy-700">
            You gave {s.mine.stars} star{s.mine.stars > 1 && 's'}
            {s.mine.body && `: “${s.mine.body}”`}
          </p>
          <p className="text-muted">
            {s.mine.status === 'PUBLISHED'
              ? 'Published.'
              : `Hidden until ${who} reviews you, or 14 days pass. Nobody can see it yet.`}
          </p>
          {s.theirs && (
            <p className="text-navy-700">
              They gave you {s.theirs.stars} star{s.theirs.stars > 1 && 's'}
              {s.theirs.body && `: “${s.theirs.body}”`}
            </p>
          )}
        </div>
      ) : s.canReview ? (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (stars) submit.mutate();
          }}
        >
          <div className="flex gap-1" role="radiogroup" aria-label="Stars">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={stars === n}
                aria-label={`${n} star${n > 1 ? 's' : ''}`}
                onClick={() => setStars(n)}
              >
                <Star
                  className={cn(
                    'size-8',
                    n <= stars ? 'fill-brand-500 text-brand-500' : 'text-line',
                  )}
                />
              </button>
            ))}
          </div>
          <Textarea
            rows={3}
            value={body}
            maxLength={2000}
            onChange={(e) => setBody(e.target.value)}
            placeholder={`How was it working with ${who}? (optional)`}
            aria-label="Review text"
          />
          <p className="text-xs text-muted">
            Reviews are double-blind: yours stays hidden until {who} reviews you or 14 days pass. A
            star rating without text counts toward their average but isn’t shown as a review.
          </p>
          <Button type="submit" disabled={!stars || submit.isPending}>
            {submit.isPending && <Spinner />} Submit review
          </Button>
        </form>
      ) : (
        <p className="text-sm text-muted">{s.reason}</p>
      )}
    </Card>
  );
}

// ───────────── S32 entry ─────────────

function ProblemSection({ task, held }: { task: TaskDetail; held: number | null }) {
  const [open, setOpen] = useState(false);
  const dispute = useQuery({
    queryKey: ['task-dispute', task.id],
    queryFn: () => api<{ id: string; status: string }>(`/tasks/${task.id}/dispute`),
    enabled: task.status === 'DISPUTED' || task.status === 'CLOSED' || task.status === 'CANCELLED',
    retry: false,
  });
  if (dispute.data) {
    return (
      <Link
        id="problem"
        href={`/disputes/${dispute.data.id}`}
        className="block text-sm font-semibold text-brand-600"
      >
        View dispute →
      </Link>
    );
  }
  if (task.status !== 'ASSIGNED' && task.status !== 'COMPLETED') return null;
  return (
    <div id="problem">
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="text-sm font-semibold text-muted underline hover:text-danger-700"
      >
        Report a problem
      </button>
      {open && held !== null && (
        <DisputeDialog taskId={task.id} held={held} onClose={() => setOpen(false)} />
      )}
    </div>
  );
}
