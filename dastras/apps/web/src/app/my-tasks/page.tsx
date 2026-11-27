'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MY_TASK_FILTERS, type TaskCard as Card } from '@dastras/shared';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { buttonVariants } from '@/components/ui/button';
import { PageShell } from '@/components/ui/field';
import { RequireAuth } from '@/components/auth/require-auth';
import { TaskCard, TaskCardSkeleton } from '@/components/tasks/task-card';

const LABELS: Record<(typeof MY_TASK_FILTERS)[number], string> = {
  all: 'All',
  open: 'Open',
  assigned: 'Assigned',
  completed: 'Completed',
  cancelled: 'Cancelled / Expired',
  drafts: 'Drafts',
};

/** S11 · My tasks (Customer view). The Tasker view (S22) arrives with offers in Phase 4. */
export default function MyTasksPage() {
  return (
    <RequireAuth>
      <MyTasks />
    </RequireAuth>
  );
}

function MyTasks() {
  const [filter, setFilter] = useState<(typeof MY_TASK_FILTERS)[number]>('all');
  const q = useQuery({
    queryKey: ['my-tasks', filter],
    queryFn: () => api<Card[]>(`/me/tasks?role=customer&status=${filter}`),
  });

  return (
    <PageShell>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-navy-700">My tasks</h1>
        <Link href="/post" className={buttonVariants()}>
          Post a task
        </Link>
      </div>
      <div className="mt-5 flex gap-2 overflow-x-auto pb-1" role="tablist">
        {MY_TASK_FILTERS.map((f) => (
          <button
            key={f}
            role="tab"
            aria-selected={filter === f}
            onClick={() => setFilter(f)}
            className={cn(
              'shrink-0 rounded-full border px-4 py-1.5 text-sm font-semibold',
              filter === f
                ? 'border-navy-700 bg-navy-700 text-white'
                : 'border-line bg-white text-navy-700 hover:bg-cream',
            )}
          >
            {LABELS[f]}
          </button>
        ))}
      </div>
      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {q.isLoading && Array.from({ length: 3 }, (_, i) => <TaskCardSkeleton key={i} />)}
        {q.data?.map((t) => (
          <TaskCard key={t.id} task={t} />
        ))}
      </div>
      {q.data?.length === 0 && (
        <div className="mt-6 rounded-[var(--radius-card)] border border-dashed border-line bg-white p-10 text-center">
          <p className="font-semibold text-navy-700">
            {filter === 'all'
              ? 'You haven’t posted a task yet.'
              : `No ${LABELS[filter].toLowerCase()} tasks.`}
          </p>
          <Link href="/post" className={buttonVariants({ className: 'mt-4' })}>
            Post a task
          </Link>
        </div>
      )}
    </PageShell>
  );
}
