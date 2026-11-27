'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, Spinner } from '@/components/ui/field';
import { AdminTitle, Pill, askReason, useAdminAction } from '@/components/admin/ui';

interface Flag {
  id: string;
  kind: 'flag';
  targetType: string;
  targetId: string;
  taskId: string | null;
  rule: string;
  excerpt: string;
  original: string | null;
  author: { id: string; name: string } | null;
  createdAt: string;
}
interface Report {
  id: string;
  kind: 'report';
  targetType: string;
  targetId: string;
  reason: string;
  note: string | null;
  reporter: string;
  createdAt: string;
}

const RULE: Record<string, string> = {
  pk_mobile: 'Phone number',
  email: 'Email',
  link: 'Link / handle',
  lowball_budget: 'Lowball budget',
};

/** A04 · Moderation queue: auto-flags (masked + original for staff) and user reports. */
export default function AdminModeration() {
  const q = useQuery({
    queryKey: ['admin-moderation'],
    queryFn: () => api<{ flags: Flag[]; reports: Report[] }>('/admin/moderation'),
  });
  const action = useAdminAction([['admin-moderation'], ['admin-overview']]);
  const act = (
    kind: 'flag' | 'report',
    id: string,
    a: 'approve' | 'remove' | 'remove_warn' | 'escalate',
    label: string,
  ) => {
    const reason = askReason(label);
    if (reason)
      action.mutate({ path: `/admin/moderation/${kind}/${id}`, body: { action: a, reason } });
  };

  if (q.isLoading || !q.data) return <Spinner />;
  return (
    <>
      <AdminTitle
        title="Moderation"
        sub="Contact details are already hidden from users; staff see the original."
      />
      <div className="space-y-3">
        {q.data.flags.length + q.data.reports.length === 0 && (
          <Card className="text-sm text-muted">Queue is clear.</Card>
        )}
        {q.data.flags.map((f) => (
          <Card key={f.id} className="space-y-2 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Pill tone="brand">{RULE[f.rule] ?? f.rule}</Pill>
              <Pill>{f.targetType}</Pill>
              {f.author && <span className="text-muted">by {f.author.name}</span>}
              {f.taskId && (
                <Link href={`/tasks/${f.taskId}`} className="ms-auto text-brand-600">
                  Open task →
                </Link>
              )}
            </div>
            <p className="text-navy-700">
              <strong>Shown:</strong> {f.excerpt}
            </p>
            {f.original && (
              <p className="rounded-lg bg-cream p-2 text-navy-700">
                <strong>Original (staff only):</strong> {f.original}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => act('flag', f.id, 'approve', 'Approve (no action needed)')}
              >
                Approve
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => act('flag', f.id, 'remove', 'Remove content')}
              >
                Remove
              </Button>
              <Button
                size="sm"
                onClick={() => act('flag', f.id, 'remove_warn', 'Remove and warn the author')}
              >
                Remove + warn
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => act('flag', f.id, 'escalate', 'Escalate')}
              >
                Escalate
              </Button>
            </div>
          </Card>
        ))}
        {q.data.reports.map((r) => (
          <Card key={r.id} className="space-y-2 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Pill tone="danger">Report: {r.reason}</Pill>
              <Pill>{r.targetType}</Pill>
              <span className="text-muted">from {r.reporter}</span>
            </div>
            {r.note && <p className="text-navy-700">{r.note}</p>}
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => act('report', r.id, 'approve', 'Dismiss report')}
              >
                Dismiss
              </Button>
              <Button
                size="sm"
                onClick={() => act('report', r.id, 'remove_warn', 'Remove and warn')}
              >
                Remove + warn
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => act('report', r.id, 'escalate', 'Escalate')}
              >
                Escalate
              </Button>
            </div>
          </Card>
        ))}
      </div>
    </>
  );
}
