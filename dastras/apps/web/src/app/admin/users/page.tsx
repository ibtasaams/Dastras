'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatPkPhone, formatRs } from '@dastras/shared';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, Input, Spinner } from '@/components/ui/field';
import { AdminTitle, Pill, askReason, useAdminAction } from '@/components/admin/ui';

interface UserRow {
  id: string;
  name: string;
  phone: string;
  status: string;
  areaText: string | null;
  roles: string[];
  createdAt: string;
}
interface Detail {
  id: string;
  name: string;
  phone: string;
  status: string;
  roles: string[];
  areaText: string | null;
  counts: { tasksPosted: number; tasksAssigned: number; offers: number };
  balances: { credit: number; payable: number; wallet: number };
  flags: { rule: string; excerpt: string; status: string; created_at: string }[];
  actions: { action: string; reason: string; created_at: string }[];
}

/** A02 · Users: search by name / phone / CNIC last 4; warn, limit, suspend, reactivate. */
export default function AdminUsers() {
  const [q, setQ] = useState('');
  const [applied, setApplied] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const list = useQuery({
    queryKey: ['admin-users', applied],
    queryFn: () => api<UserRow[]>(`/admin/users?q=${encodeURIComponent(applied)}`),
  });
  const detail = useQuery({
    queryKey: ['admin-user', selected],
    queryFn: () => api<Detail>(`/admin/users/${selected}`),
    enabled: !!selected,
  });
  const action = useAdminAction([['admin-users'], ['admin-user', selected ?? '']]);
  const act = (a: 'warn' | 'limit' | 'suspend' | 'reactivate') => {
    const reason = askReason(`${a[0]!.toUpperCase()}${a.slice(1)} this account`);
    if (reason && selected)
      action.mutate({ path: `/admin/users/${selected}/actions`, body: { action: a, reason } });
  };

  return (
    <>
      <AdminTitle title="Users" />
      <form
        className="mb-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setApplied(q);
        }}
      >
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Name, phone, or CNIC last 4"
          aria-label="Search users"
        />
        <Button type="submit">Search</Button>
      </form>
      <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
        <Card className="max-h-[70vh] overflow-y-auto p-0">
          {list.isLoading && <Spinner className="m-4" />}
          {list.data?.map((u) => (
            <button
              key={u.id}
              type="button"
              onClick={() => setSelected(u.id)}
              className="flex w-full items-center justify-between gap-2 border-b border-line px-4 py-3 text-start hover:bg-cream"
            >
              <span>
                <span className="block font-semibold text-navy-700">{u.name}</span>
                <span className="text-xs text-muted">
                  {formatPkPhone(u.phone)} · {u.areaText ?? '—'}
                </span>
              </span>
              <Pill tone={u.status === 'ACTIVE' ? 'success' : 'danger'}>{u.status}</Pill>
            </button>
          ))}
        </Card>
        {detail.data && (
          <Card className="space-y-4 text-sm">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-lg font-bold text-navy-700">{detail.data.name}</p>
                <p className="text-muted">{formatPkPhone(detail.data.phone)}</p>
              </div>
              <Pill tone={detail.data.status === 'ACTIVE' ? 'success' : 'danger'}>
                {detail.data.status}
              </Pill>
            </div>
            <dl className="grid grid-cols-3 gap-2">
              <div>
                <dt className="text-muted">Posted</dt>
                <dd className="font-bold">{detail.data.counts.tasksPosted}</dd>
              </div>
              <div>
                <dt className="text-muted">Assigned</dt>
                <dd className="font-bold">{detail.data.counts.tasksAssigned}</dd>
              </div>
              <div>
                <dt className="text-muted">Offers</dt>
                <dd className="font-bold">{detail.data.counts.offers}</dd>
              </div>
              <div>
                <dt className="text-muted">Credits</dt>
                <dd className="font-bold">{formatRs(detail.data.balances.credit)}</dd>
              </div>
              <div>
                <dt className="text-muted">Owed (payable)</dt>
                <dd className="font-bold">{formatRs(detail.data.balances.payable)}</dd>
              </div>
              <div>
                <dt className="text-muted">Demo wallet</dt>
                <dd className="font-bold">{formatRs(detail.data.balances.wallet)}</dd>
              </div>
            </dl>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => act('warn')}>
                Warn
              </Button>
              <Button size="sm" variant="outline" onClick={() => act('limit')}>
                Limit
              </Button>
              <Button size="sm" variant="danger" onClick={() => act('suspend')}>
                Suspend
              </Button>
              <Button size="sm" onClick={() => act('reactivate')}>
                Reactivate
              </Button>
            </div>
            <section>
              <h3 className="font-semibold text-navy-700">Account actions</h3>
              {detail.data.actions.length === 0 && <p className="text-muted">None.</p>}
              {detail.data.actions.map((a, i) => (
                <p key={i}>
                  {a.action}: {a.reason}{' '}
                  <span className="text-xs text-muted">
                    {new Date(a.created_at).toLocaleDateString('en-PK')}
                  </span>
                </p>
              ))}
            </section>
            <section>
              <h3 className="font-semibold text-navy-700">Flags</h3>
              {detail.data.flags.length === 0 && <p className="text-muted">None.</p>}
              {detail.data.flags.map((f, i) => (
                <p key={i}>
                  {f.rule}: {f.excerpt} ({f.status})
                </p>
              ))}
            </section>
          </Card>
        )}
      </div>
    </>
  );
}
