'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { API_URL, api, currentAccessToken } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, Input, Spinner } from '@/components/ui/field';
import { AdminTitle } from '@/components/admin/ui';

interface Row {
  id: string;
  action: string;
  target: string;
  before: unknown;
  after: unknown;
  reason: string;
  at: string;
  admin: string;
}

/** A11 · Audit log: every admin action, filterable, CSV export. */
export default function AdminAudit() {
  const [action, setAction] = useState('');
  const [applied, setApplied] = useState('');
  const q = useQuery({
    queryKey: ['admin-audit', applied],
    queryFn: () => api<Row[]>(`/admin/audit?action=${encodeURIComponent(applied)}`),
  });

  async function exportCsv() {
    const res = await fetch(
      `${API_URL}/api/v1/admin/audit?format=csv&action=${encodeURIComponent(applied)}`,
      {
        headers: { Authorization: `Bearer ${currentAccessToken() ?? ''}` },
        credentials: 'include',
      },
    );
    if (!res.ok) return toast.error('Export failed');
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = 'dastras-audit.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <AdminTitle title="Audit log" sub="Who did what, when and why.">
        <Button variant="outline" onClick={() => void exportCsv()}>
          Export CSV
        </Button>
      </AdminTitle>
      <form
        className="mb-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setApplied(action);
        }}
      >
        <Input
          value={action}
          onChange={(e) => setAction(e.target.value)}
          placeholder="Filter by action, e.g. dispute or payout"
          aria-label="Filter by action"
        />
        <Button type="submit">Filter</Button>
      </form>
      <Card className="overflow-x-auto p-0">
        {q.isLoading && <Spinner className="m-4" />}
        <table className="w-full text-sm">
          <thead className="border-b border-line text-muted">
            <tr>
              <th className="px-4 py-2 text-start font-medium">When</th>
              <th className="px-4 py-2 text-start font-medium">Admin</th>
              <th className="px-4 py-2 text-start font-medium">Action</th>
              <th className="px-4 py-2 text-start font-medium">Target</th>
              <th className="px-4 py-2 text-start font-medium">Reason</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {q.data?.map((r) => (
              <tr key={r.id} title={JSON.stringify({ before: r.before, after: r.after })}>
                <td className="px-4 py-2 text-xs text-muted">
                  {new Date(r.at).toLocaleString('en-PK')}
                </td>
                <td className="px-4 py-2 text-navy-700">{r.admin}</td>
                <td className="px-4 py-2 font-mono text-xs text-navy-700">{r.action}</td>
                <td className="px-4 py-2 font-mono text-xs text-muted">{r.target}</td>
                <td className="px-4 py-2 text-navy-700">{r.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}
