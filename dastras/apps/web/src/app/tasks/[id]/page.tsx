'use client';

import Link from 'next/link';
import { useParams, usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  Calendar,
  Check,
  Laptop,
  Lightbulb,
  MapPin,
  MoreHorizontal,
  ShieldCheck,
  Tag,
} from 'lucide-react';
import type { TaskDetail } from '@dastras/shared';
import { api, ApiError, errorMessage } from '@/lib/api';
import { formatRs, timeAgo, whenLabel } from '@/lib/format';
import { cn } from '@/lib/cn';
import { Avatar } from '@/components/ui/avatar';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, PageShell, Spinner } from '@/components/ui/field';
import { RatingLine } from '@/components/ui/stars';
import { StatusPill } from '@/components/tasks/task-card';
import { QuestionsSection } from '@/components/tasks/questions';
import { StaticPinMap } from '@/components/map';

const TIMELINE = [
  { key: 'OPEN', label: 'Open' },
  { key: 'ASSIGNED', label: 'Assigned' },
  { key: 'COMPLETED', label: 'Completed' },
] as const;

function stepIndex(status: TaskDetail['status']): number {
  if (status === 'OPEN' || status === 'DRAFT') return 0;
  if (status === 'ASSIGNED' || status === 'DISPUTED') return 1;
  return 2;
}

/** S12 (owner) / S20 (Tasker) / S04 (logged out) · Task page. */
export default function TaskPage() {
  const { id } = useParams<{ id: string }>();
  const q = useQuery({ queryKey: ['task', id], queryFn: () => api<TaskDetail>(`/tasks/${id}`) });

  if (q.isLoading) {
    return (
      <PageShell>
        <div className="flex justify-center py-20 text-navy-700">
          <Spinner className="size-6" />
        </div>
      </PageShell>
    );
  }
  if (!q.data) {
    const nf = q.error instanceof ApiError && q.error.status === 404;
    return (
      <PageShell narrow>
        <Card className="text-center">
          <p className="font-semibold text-navy-700">
            {nf ? 'This task isn’t available.' : 'We couldn’t load this task.'}
          </p>
          <Link
            href="/browse"
            className={buttonVariants({ variant: 'outline', className: 'mt-4' })}
          >
            Browse tasks
          </Link>
        </Card>
      </PageShell>
    );
  }
  return <TaskView task={q.data} />;
}

function TaskView({ task }: { task: TaskDetail }) {
  const isOwner = task.viewer.isOwner;
  return (
    <PageShell>
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          {task.status === 'DRAFT' && <DraftBanner task={task} />}
          <Card className="space-y-5">
            {task.status !== 'DRAFT' && <Timeline status={task.status} />}
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <StatusPill status={task.status} />
                <h1 className="mt-2 text-2xl font-bold text-navy-700">{task.title}</h1>
                <p className="mt-1 text-sm text-muted">
                  {task.postedAt ? `Posted ${timeAgo(task.postedAt)}` : 'Not posted yet'}
                  {task.category && ` · ${task.category.nameEn}`}
                </p>
              </div>
              {isOwner && <MoreOptions task={task} />}
            </div>

            <dl className="grid gap-3 text-sm sm:grid-cols-3">
              <Fact
                icon={task.isOnline ? Laptop : MapPin}
                label="Location"
                value={task.isOnline ? 'Online' : (task.areaText ?? '—')}
              />
              <Fact
                icon={Calendar}
                label="Due"
                value={whenLabel(task.dateType, task.dueDate, task.timeOfDay)}
              />
              <Fact icon={Tag} label="Budget" value={formatRs(task.budget)} strong />
            </dl>

            {task.addressText && (
              <div className="space-y-2 rounded-xl bg-cream p-3 text-sm">
                <p className="text-navy-700">
                  <strong>Exact address:</strong> {task.addressText}
                </p>
                <p className="text-xs text-muted">
                  Only you{isOwner ? ' and the Tasker you assign' : ''} can see this.
                </p>
                {task.exactLat !== null && task.exactLng !== null && (
                  <StaticPinMap lat={task.exactLat} lng={task.exactLng} />
                )}
              </div>
            )}

            <section>
              <h2 className="font-semibold text-navy-700">Details</h2>
              <p className="mt-1 whitespace-pre-line text-navy-700">{task.details}</p>
              {isOwner && task.hiddenContactDetails && (
                <p className="mt-2 text-xs text-brand-800">
                  Some contact details were hidden. Share them in private messages after you assign
                  a Tasker.
                </p>
              )}
            </section>

            {task.photos.length > 0 && (
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {task.photos.map((p) => (
                  <a
                    key={p.id}
                    href={p.url}
                    target="_blank"
                    rel="noreferrer"
                    className="aspect-square overflow-hidden rounded-lg"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p.url} alt="Task photo" className="size-full object-cover" />
                  </a>
                ))}
              </div>
            )}
          </Card>

          {isOwner && task.status === 'OPEN' && <WaitingForOffers task={task} />}
          {task.status !== 'DRAFT' && <QuestionsSection task={task} />}
        </div>

        <aside className="space-y-4">
          <Card className="space-y-3">
            <p className="text-sm text-muted">Task budget</p>
            <p className="text-3xl font-bold text-navy-700">{formatRs(task.budget)}</p>
            <p className="text-sm text-muted">
              {task.offersCount} {task.offersCount === 1 ? 'offer' : 'offers'} so far
            </p>
            <p className="flex gap-2 text-xs text-muted">
              <ShieldCheck className="size-4 shrink-0 text-success-700" aria-hidden />
              Payment is protected and held by a licensed payment partner until the job is done.
            </p>
          </Card>
          {!isOwner && <PosterCard task={task} />}
        </aside>
      </div>
    </PageShell>
  );
}

function Fact({
  icon: Icon,
  label,
  value,
  strong,
}: {
  icon: typeof MapPin;
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className="flex gap-2 rounded-xl border border-line p-3">
      <Icon className="mt-0.5 size-4 shrink-0 text-brand-600" aria-hidden />
      <div>
        <dt className="text-xs text-muted">{label}</dt>
        <dd className={cn('text-navy-700', strong && 'text-lg font-bold')}>{value}</dd>
      </div>
    </div>
  );
}

function Timeline({ status }: { status: TaskDetail['status'] }) {
  const at = stepIndex(status);
  const ended = status === 'CANCELLED' || status === 'EXPIRED';
  return (
    <ol className="flex items-center gap-2" aria-label="Task progress">
      {TIMELINE.map((s, i) => (
        <li key={s.key} className="flex flex-1 flex-col gap-1">
          <span
            className={cn(
              'h-1.5 rounded-full',
              !ended && i <= at ? (i < at ? 'bg-success-700' : 'bg-brand-600') : 'bg-line',
            )}
          />
          <span
            className={cn(
              'text-xs font-semibold',
              !ended && i <= at ? 'text-navy-700' : 'text-muted',
            )}
          >
            {s.label}
            {!ended && i < at && <Check className="ms-1 inline size-3" aria-hidden />}
          </span>
        </li>
      ))}
    </ol>
  );
}

function DraftBanner({ task }: { task: TaskDetail }) {
  const router = useRouter();
  const qc = useQueryClient();
  const post = useMutation({
    mutationFn: () => api<TaskDetail>(`/tasks/${task.id}/post`, { method: 'POST' }),
    onSuccess: (t) => {
      qc.setQueryData(['task', task.id], t);
      toast.success('Your task is live');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Card className="flex flex-col gap-3 border-brand-200 bg-brand-50 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm text-navy-700">This task is a draft. Only you can see it.</p>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" onClick={() => router.push(`/post?edit=${task.id}`)}>
          Edit
        </Button>
        <Button size="sm" onClick={() => post.mutate()} disabled={post.isPending}>
          {post.isPending && <Spinner />} Post task
        </Button>
      </div>
    </Card>
  );
}

function MoreOptions({ task }: { task: TaskDetail }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);

  const similar = useMutation({
    mutationFn: () => api<{ id: string }>(`/tasks/${task.id}/similar`, { method: 'POST' }),
    onSuccess: ({ id }) => router.push(`/post?edit=${id}`),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const cancel = useMutation({
    mutationFn: () => api<TaskDetail>(`/tasks/${task.id}/cancel`, { method: 'POST' }),
    onSuccess: (t) => {
      qc.setQueryData(['task', task.id], t);
      setConfirmCancel(false);
      toast.success('Task cancelled. No fees were charged.');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const canEdit = task.status === 'OPEN' || task.status === 'DRAFT';
  return (
    <div className="relative">
      <Button
        variant="outline"
        size="sm"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <MoreHorizontal className="size-4" aria-hidden /> More options
      </Button>
      {open && (
        <div
          role="menu"
          className="absolute end-0 z-10 mt-2 w-52 overflow-hidden rounded-xl border border-line bg-white py-1 shadow-lg"
        >
          {canEdit && (
            <button
              role="menuitem"
              type="button"
              className="block w-full px-4 py-2.5 text-start text-sm text-navy-700 hover:bg-cream"
              onClick={() => router.push(`/post?edit=${task.id}`)}
            >
              Edit task
            </button>
          )}
          <button
            role="menuitem"
            type="button"
            className="block w-full px-4 py-2.5 text-start text-sm text-navy-700 hover:bg-cream"
            onClick={() => similar.mutate()}
          >
            Post a similar task
          </button>
          {task.status === 'OPEN' && (
            <button
              role="menuitem"
              type="button"
              className="block w-full px-4 py-2.5 text-start text-sm text-danger-700 hover:bg-cream"
              onClick={() => {
                setOpen(false);
                setConfirmCancel(true);
              }}
            >
              Cancel task
            </button>
          )}
        </div>
      )}
      {confirmCancel && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        >
          <Card className="w-full max-w-sm space-y-4">
            <h2 id="cancel-title" className="text-lg font-bold text-navy-700">
              Cancel this task?
            </h2>
            <p className="text-sm text-muted">
              Nobody has been assigned, so cancelling is free. Taskers who offered will see the task
              as cancelled.
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setConfirmCancel(false)}>
                Keep task
              </Button>
              <Button variant="danger" onClick={() => cancel.mutate()} disabled={cancel.isPending}>
                {cancel.isPending && <Spinner />} Cancel task
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}

function WaitingForOffers({ task }: { task: TaskDetail }) {
  return (
    <Card className="space-y-3">
      <h2 className="text-lg font-bold text-navy-700">Waiting for offers</h2>
      <p className="text-sm text-muted">
        Taskers nearby can now see your task. You’ll be notified when offers arrive.
      </p>
      <ul className="space-y-2 text-sm text-navy-700">
        {[
          'Answer questions quickly. Taskers offer more when details are clear.',
          'Add photos so Taskers can price the job accurately.',
          'If no offers arrive in a day, consider raising your budget.',
        ].map((t) => (
          <li key={t} className="flex gap-2">
            <Lightbulb className="mt-0.5 size-4 shrink-0 text-brand-600" aria-hidden /> {t}
          </li>
        ))}
      </ul>
      <Link
        href={`/post?edit=${task.id}`}
        className={buttonVariants({ variant: 'outline', size: 'sm' })}
      >
        Increase budget
      </Link>
    </Card>
  );
}

function PosterCard({ task }: { task: TaskDetail }) {
  const pathname = usePathname();
  return (
    <Card className="space-y-3">
      <p className="text-sm text-muted">Posted by</p>
      <Link href={`/u/${task.owner.id}`} className="flex items-center gap-3">
        <Avatar src={task.owner.avatarUrl} name={task.owner.displayName} size={48} />
        <div>
          <p className="font-semibold text-navy-700">{task.owner.displayName}</p>
          <RatingLine rating={task.owner.rating} count={task.owner.ratingCount} />
          {task.owner.completionRate !== null && (
            <p className="text-xs text-muted">
              {Math.round(task.owner.completionRate * 100)}% completion as a Customer
            </p>
          )}
        </div>
      </Link>
      {!task.viewer.loggedIn && task.status === 'OPEN' && (
        <Link
          href={`/login?next=${encodeURIComponent(pathname)}`}
          className={buttonVariants({ size: 'lg', className: 'w-full' })}
        >
          Log in to make an offer
        </Link>
      )}
    </Card>
  );
}
