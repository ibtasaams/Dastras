'use client';

import Link from 'next/link';
import { Suspense, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { MY_OFFER_TABS, MY_TASK_FILTERS, formatRs, type TaskCard as Card } from '@dastras/shared';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { buttonVariants } from '@/components/ui/button';
import { PageShell } from '@/components/ui/field';
import { RequireAuth } from '@/components/auth/require-auth';
import { TaskCard, TaskCardSkeleton } from '@/components/tasks/task-card';

const CUSTOMER_LABELS: Record<(typeof MY_TASK_FILTERS)[number], string> = {
  all: 'All',
  open: 'Open',
  assigned: 'Assigned',
  completed: 'Completed',
  cancelled: 'Cancelled / Expired',
  drafts: 'Drafts',
};
const TASKER_LABELS: Record<(typeof MY_OFFER_TABS)[number], string> = {
  pending: 'Offers pending',
  assigned: 'Assigned',
  awaiting_release: 'Awaiting release',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

interface MyOfferItem {
  task: Card;
  offer: { id: string; amount: number; status: string; isExpired: boolean } | null;
}

/** S11 (Customer) + S22 (Tasker) · My tasks. */
export default function MyTasksPage() {
  return (
    <RequireAuth>
      <Suspense>
        <MyTasks />
      </Suspense>
    </RequireAuth>
  );
}

function MyTasks() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const view = params.get('view') === 'tasker' ? 'tasker' : 'customer';

  return (
    <PageShell>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-navy-700">My tasks</h1>
        <div
          className="flex rounded-xl border border-line bg-white p-1"
          role="tablist"
          aria-label="View"
        >
          {(['customer', 'tasker'] as const).map((v) => (
            <button
              key={v}
              role="tab"
              aria-selected={view === v}
              onClick={() => router.replace(v === 'tasker' ? `${pathname}?view=tasker` : pathname)}
              className={cn(
                'rounded-lg px-4 py-1.5 text-sm font-semibold',
                view === v ? 'bg-navy-700 text-white' : 'text-navy-700',
              )}
            >
              {v === 'customer' ? 'Posted by me' : 'As a Tasker'}
            </button>
          ))}
        </div>
      </div>
      {view === 'customer' ? <CustomerView /> : <TaskerView />}
    </PageShell>
  );
}

function Chips<T extends string>({
  items,
  labels,
  value,
  onChange,
}: {
  items: readonly T[];
  labels: Record<T, string>;
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="mt-5 flex gap-2 overflow-x-auto pb-1" role="tablist">
      {items.map((f) => (
        <button
          key={f}
          role="tab"
          aria-selected={value === f}
          onClick={() => onChange(f)}
          className={cn(
            'shrink-0 rounded-full border px-4 py-1.5 text-sm font-semibold',
            value === f
              ? 'border-brand-600 bg-brand-600 text-white'
              : 'border-line bg-white text-navy-700 hover:bg-cream',
          )}
        >
          {labels[f]}
        </button>
      ))}
    </div>
  );
}

function CustomerView() {
  const [filter, setFilter] = useState<(typeof MY_TASK_FILTERS)[number]>('all');
  const q = useQuery({
    queryKey: ['my-tasks', filter],
    queryFn: () => api<Card[]>(`/me/tasks?role=customer&status=${filter}`),
  });
  return (
    <>
      <Chips items={MY_TASK_FILTERS} labels={CUSTOMER_LABELS} value={filter} onChange={setFilter} />
      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {q.isLoading && Array.from({ length: 3 }, (_, i) => <TaskCardSkeleton key={i} />)}
        {q.data?.map((t) => (
          <TaskCard key={t.id} task={t} />
        ))}
      </div>
      {q.data?.length === 0 && (
        <Empty
          text={
            filter === 'all'
              ? 'You haven’t posted a task yet.'
              : `No ${CUSTOMER_LABELS[filter].toLowerCase()} tasks.`
          }
        >
          <Link href="/post" className={buttonVariants({ className: 'mt-4' })}>
            Post a task
          </Link>
        </Empty>
      )}
    </>
  );
}

function TaskerView() {
  const [tab, setTab] = useState<(typeof MY_OFFER_TABS)[number]>('pending');
  const q = useQuery({
    queryKey: ['my-offers', tab],
    queryFn: () => api<MyOfferItem[]>(`/me/offers?tab=${tab}`),
  });
  return (
    <>
      <Chips items={MY_OFFER_TABS} labels={TASKER_LABELS} value={tab} onChange={setTab} />
      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {q.isLoading && Array.from({ length: 3 }, (_, i) => <TaskCardSkeleton key={i} />)}
        {q.data?.map(({ task, offer }) => (
          <div key={task.id + (offer?.id ?? '')} className="space-y-2">
            <TaskCard task={task} />
            {offer && (
              <p className="px-2 text-sm text-navy-700">
                Your offer <strong>{formatRs(offer.amount)}</strong>
                {offer.isExpired && <span className="ms-2 text-danger-700">Expired</span>}
                {offer.status === 'WITHDRAWN' && <span className="ms-2 text-muted">Withdrawn</span>}
                {offer.status === 'NOT_SELECTED' && (
                  <span className="ms-2 text-muted">Not selected</span>
                )}
              </p>
            )}
          </div>
        ))}
      </div>
      {q.data?.length === 0 && (
        <Empty
          text={
            tab === 'pending'
              ? 'No pending offers. Find work near you.'
              : `Nothing in ${TASKER_LABELS[tab].toLowerCase()}.`
          }
        >
          <Link href="/browse" className={buttonVariants({ className: 'mt-4' })}>
            Browse tasks
          </Link>
        </Empty>
      )}
    </>
  );
}

function Empty({ text, children }: { text: string; children: React.ReactNode }) {
  return (
    <div className="mt-6 rounded-[var(--radius-card)] border border-dashed border-line bg-white p-10 text-center">
      <p className="font-semibold text-navy-700">{text}</p>
      {children}
    </div>
  );
}
