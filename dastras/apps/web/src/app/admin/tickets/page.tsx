'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, Spinner } from '@/components/ui/field';
import { AdminTitle, Pill, askReason, useAdminAction } from '@/components/admin/ui';

interface Ticket {
  id: string;
  subject: string;
  body: string;
  source: string;
  status: 'OPEN' | 'ASSIGNED' | 'CLOSED';
  taskId: string | null;
  taskTitle: string | null;
  createdAt: string;
}

const SOURCE: Record<string, string> = {
  release_escalation: 'Release chase (96 h)',
  dispute_sla: 'Dispute SLA',
  ledger_reconcile: 'Ledger check',
  contact_us: 'Contact us',
  safety: '🚨 Safety report',
};

/** A10 · Support tickets (minimal): raised by §20 jobs and users. */
export default function AdminTickets() {
  const q = useQuery({
    queryKey: ['admin-tickets'],
    queryFn: () => api<Ticket[]>('/admin/tickets'),
  });
  const action = useAdminAction([['admin-tickets']]);
  if (q.isLoading || !q.data) return <Spinner />;
  return (
    <>
      <AdminTitle title="Support tickets" sub="Raised automatically by timers, or by users." />
      {q.data.length === 0 && <Card className="text-sm text-muted">No tickets yet.</Card>}
      <div className="space-y-3">
        {q.data.map((t) => (
          <Card key={t.id} className="space-y-2" role="article">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold text-navy-700">{t.subject}</p>
              <div className="flex gap-2">
                <Pill tone="brand">{SOURCE[t.source] ?? t.source}</Pill>
                <Pill tone={t.status === 'CLOSED' ? 'success' : 'navy'}>{t.status}</Pill>
              </div>
            </div>
            <p className="text-sm text-muted">{t.body}</p>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
              <span>
                {new Date(t.createdAt).toLocaleString('en-PK')}
                {t.taskId && (
                  <>
                    {' · '}
                    <Link href={`/tasks/${t.taskId}`} className="font-semibold text-brand-600">
                      {t.taskTitle}
                    </Link>
                  </>
                )}
              </span>
              {t.status !== 'CLOSED' && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={action.isPending}
                  onClick={() => {
                    const reason = askReason('Close this ticket');
                    if (reason)
                      action.mutate({ path: `/admin/tickets/${t.id}/close`, body: { reason } });
                  }}
                >
                  Close
                </Button>
              )}
            </div>
          </Card>
        ))}
      </div>
    </>
  );
}
