'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import type { TaskCard as Card } from '@dastras/shared';
import { api } from '@/lib/api';
import { TaskCard } from './task-card';

/** S01 recent tasks strip: real OPEN tasks, area only. Hidden when there are none. */
export function RecentTasks() {
  const q = useQuery({
    queryKey: ['recent-tasks'],
    queryFn: () => api<Card[]>('/tasks/recent?limit=6'),
  });
  if (!q.data?.length) return null;
  return (
    <section className="mx-auto max-w-7xl px-4 pb-16 sm:px-6">
      <div className="flex items-end justify-between">
        <div>
          <h2 className="text-2xl font-bold text-navy-700">Recently posted</h2>
          <p className="mt-1 text-sm text-muted">Real tasks people need done right now.</p>
        </div>
        <Link href="/browse" className="text-sm font-semibold text-brand-600">
          Browse all →
        </Link>
      </div>
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {q.data.map((t) => (
          <TaskCard key={t.id} task={t} showStatus={false} />
        ))}
      </div>
    </section>
  );
}
