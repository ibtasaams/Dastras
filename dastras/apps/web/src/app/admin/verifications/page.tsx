'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card, Spinner } from '@/components/ui/field';
import { AdminTitle, Pill, askReason, privateFileUrl, useAdminAction } from '@/components/admin/ui';

interface Item {
  id: string;
  type: 'id' | 'police' | 'skill';
  status: string;
  cnicMasked: string | null;
  documents: string[];
  certificateName: string | null;
  rejectReason: string | null;
  createdAt: string;
  user: { id: string; name: string; avatarUrl: string | null };
}
const TYPE = {
  id: 'ID check (CNIC + selfie)',
  police: 'Police character certificate',
  skill: 'Skill certificate (NAVTTC)',
};
const DOC_LABEL = ['CNIC front', 'CNIC back', 'Selfie'];

/** A05 · Verification queue. Documents load through short-lived signed links only. */
export default function AdminVerifications() {
  const [status, setStatus] = useState<'SUBMITTED' | 'APPROVED' | 'REJECTED'>('SUBMITTED');
  const q = useQuery({
    queryKey: ['admin-verifications', status],
    queryFn: () => api<Item[]>(`/admin/verifications?status=${status}`),
  });
  const action = useAdminAction([['admin-verifications'], ['admin-overview']]);

  return (
    <>
      <AdminTitle
        title="Verification queue"
        sub="CNIC numbers are stored as the last 4 digits only."
      >
        <div className="flex rounded-xl border border-line bg-white p-1">
          {(['SUBMITTED', 'APPROVED', 'REJECTED'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatus(s)}
              className={cn(
                'rounded-lg px-3 py-1.5 text-sm font-semibold',
                status === s ? 'bg-navy-700 text-white' : 'text-navy-700',
              )}
            >
              {s === 'SUBMITTED' ? 'To review' : s.toLowerCase()}
            </button>
          ))}
        </div>
      </AdminTitle>
      {q.isLoading && <Spinner />}
      {q.data?.length === 0 && <Card className="text-sm text-muted">Nothing here.</Card>}
      <div className="space-y-4">
        {q.data?.map((v) => (
          <Card
            key={v.id}
            className="space-y-4"
            role="article"
            aria-label={`${TYPE[v.type]}: ${v.user.name}`}
          >
            <div className="flex flex-wrap items-center gap-3">
              <Avatar src={v.user.avatarUrl} name={v.user.name} size={44} />
              <div className="flex-1">
                <p className="font-semibold text-navy-700">{v.user.name}</p>
                <p className="text-sm text-muted">
                  {TYPE[v.type]}
                  {v.certificateName && ` · ${v.certificateName}`} ·{' '}
                  {new Date(v.createdAt).toLocaleString('en-PK')}
                </p>
              </div>
              {v.cnicMasked && <Pill>CNIC {v.cnicMasked}</Pill>}
            </div>
            <div className="grid grid-cols-3 gap-3">
              {v.documents.map((d, i) => (
                <a
                  key={d}
                  href={privateFileUrl(d)}
                  target="_blank"
                  rel="noreferrer"
                  className="block overflow-hidden rounded-xl border border-line"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={privateFileUrl(d)}
                    alt={v.type === 'id' ? DOC_LABEL[i] : 'Certificate'}
                    className="aspect-[4/3] w-full object-cover"
                  />
                  <span className="block px-2 py-1 text-xs text-muted">
                    {v.type === 'id' ? DOC_LABEL[i] : 'Certificate'}
                  </span>
                </a>
              ))}
            </div>
            {v.rejectReason && (
              <p className="text-sm text-danger-700">Rejected: {v.rejectReason}</p>
            )}
            {v.status === 'SUBMITTED' && (
              <div className="flex flex-wrap gap-2">
                <Button
                  onClick={() =>
                    action.mutate({
                      path: `/admin/verifications/${v.id}/decide`,
                      body: { approve: true, reason: 'Documents and selfie match' },
                    })
                  }
                >
                  Approve badge
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    const reason = askReason('Reject (tell the user why)');
                    if (reason)
                      action.mutate({
                        path: `/admin/verifications/${v.id}/decide`,
                        body: { approve: false, reason },
                      });
                  }}
                >
                  Reject
                </Button>
                <Button
                  variant="ghost"
                  onClick={() =>
                    action.mutate({
                      path: `/admin/verifications/${v.id}/decide`,
                      body: {
                        approve: false,
                        reason: 'Please re-upload: the photos were blurry or cut off.',
                      },
                    })
                  }
                >
                  Request re-upload
                </Button>
              </div>
            )}
          </Card>
        ))}
      </div>
    </>
  );
}
