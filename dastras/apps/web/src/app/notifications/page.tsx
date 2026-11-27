'use client';

import { useRouter } from 'next/navigation';
import { timeAgo } from '@/lib/format';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/button';
import { Card, PageShell, Spinner } from '@/components/ui/field';
import { RequireAuth } from '@/components/auth/require-auth';
import {
  useMarkRead,
  useNotifications,
  type NotificationItem,
} from '@/components/layout/notification-bell';

/** S28 · Notifications centre, grouped by day. */
export default function NotificationsPage() {
  return (
    <RequireAuth>
      <Notifications />
    </RequireAuth>
  );
}

function dayLabel(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(Date.now() - 864e5);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-PK', { weekday: 'long', day: 'numeric', month: 'short' });
}

function Notifications() {
  const q = useNotifications();
  const mark = useMarkRead();
  const router = useRouter();
  const groups = new Map<string, NotificationItem[]>();
  for (const n of q.data?.items ?? []) {
    const k = dayLabel(n.createdAt);
    groups.set(k, [...(groups.get(k) ?? []), n]);
  }

  return (
    <PageShell narrow>
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-navy-700">Notifications</h1>
        {(q.data?.unread ?? 0) > 0 && (
          <Button variant="ghost" size="sm" onClick={() => mark.mutate({ all: true })}>
            Mark all read
          </Button>
        )}
      </div>
      {q.isLoading && <Spinner className="mt-6" />}
      {q.data?.items.length === 0 && (
        <Card className="mt-6 text-center text-sm text-muted">
          Nothing yet. We’ll let you know when something happens.
        </Card>
      )}
      {[...groups.entries()].map(([day, items]) => (
        <section key={day} className="mt-6">
          <h2 className="mb-2 text-sm font-semibold text-muted">{day}</h2>
          <Card className="divide-y divide-line p-0">
            {items.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => {
                  if (!n.readAt) mark.mutate({ ids: [n.id] });
                  if (n.link) router.push(n.link);
                }}
                className={cn(
                  'block w-full px-5 py-4 text-start hover:bg-cream',
                  !n.readAt && 'bg-brand-50/60',
                )}
              >
                <span className="block font-medium text-navy-700">{n.title}</span>
                {n.body && <span className="block text-sm text-muted">{n.body}</span>}
                <span className="text-xs text-muted">{timeAgo(n.createdAt)}</span>
              </button>
            ))}
          </Card>
        </section>
      ))}
    </PageShell>
  );
}
