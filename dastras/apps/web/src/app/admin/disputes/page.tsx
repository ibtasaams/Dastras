'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatRs } from '@dastras/shared';
import { api } from '@/lib/api';
import { Card, Spinner } from '@/components/ui/field';
import { AdminTitle, Pill } from '@/components/admin/ui';

interface Row {
  id: string;
  status: string;
  formsDueAt: string;
  reviewStartedAt: string | null;
  createdAt: string;
  task: { id: string; title: string; price: number | null };
}

/** A07 · Disputes list. */
export default function AdminDisputes() {
  // Captured once per mount: render must stay pure (no Date.now() while rendering).
  const [now] = useState(Date.now);
  const q = useQuery({
    queryKey: ['admin-disputes'],
    queryFn: () => api<Row[]>('/admin/disputes'),
  });
  return (
    <>
      <AdminTitle
        title="Disputes"
        sub="Money stays held until a decision. Standard maximum 14 days from review start."
      />
      {q.isLoading && <Spinner />}
      {q.data?.length === 0 && <Card className="text-sm text-muted">No disputes.</Card>}
      <div className="space-y-3">
        {q.data?.map((d) => {
          const sla = d.reviewStartedAt
            ? Math.ceil((new Date(d.reviewStartedAt).getTime() + 14 * 864e5 - now) / 864e5)
            : null;
          return (
            <Link key={d.id} href={`/admin/disputes/${d.id}`} className="block">
              <Card className="flex flex-wrap items-center justify-between gap-3 hover:shadow-md">
                <div>
                  <p className="font-semibold text-navy-700">{d.task.title}</p>
                  <p className="text-xs text-muted">
                    Opened {new Date(d.createdAt).toLocaleString('en-PK')}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {d.task.price !== null && (
                    <span className="text-sm font-semibold text-navy-700">
                      {formatRs(d.task.price)} held
                    </span>
                  )}
                  <Pill
                    tone={d.status === 'CLOSED' || d.status === 'DECIDED' ? 'success' : 'brand'}
                  >
                    {d.status.replace('_', ' ').toLowerCase()}
                  </Pill>
                  {sla !== null && d.status === 'UNDER_REVIEW' && (
                    <Pill tone={sla <= 2 ? 'danger' : 'navy'}>{sla} d left</Pill>
                  )}
                </div>
              </Card>
            </Link>
          );
        })}
      </div>
    </>
  );
}
