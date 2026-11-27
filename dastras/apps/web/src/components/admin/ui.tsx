'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { API_URL, api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';

export function AdminTitle({
  title,
  sub,
  children,
}: {
  title: string;
  sub?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold text-navy-700">{title}</h1>
        {sub && <p className="text-sm text-muted">{sub}</p>}
      </div>
      {children}
    </div>
  );
}

export function Pill({
  children,
  tone = 'navy',
}: {
  children: React.ReactNode;
  tone?: 'navy' | 'brand' | 'success' | 'danger';
}) {
  const tones = {
    navy: 'bg-navy-50 text-navy-700',
    brand: 'bg-brand-100 text-brand-800',
    success: 'bg-success-50 text-success-700',
    danger: 'bg-danger-50 text-danger-700',
  };
  return (
    <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-semibold', tones[tone])}>
      {children}
    </span>
  );
}

/** Every staff mutation needs a reason (audit_log, CLAUDE.md rule 9). */
export function askReason(label: string, preset = ''): string | null {
  const r = window.prompt(`${label}\n\nReason (saved to the audit log):`, preset);
  if (r === null) return null;
  if (r.trim().length < 3) {
    toast.error('Add a reason of at least 3 characters.');
    return null;
  }
  return r.trim();
}

/** POST an admin action, toast the result and refresh the given queries. */
export function useAdminAction<T = unknown>(invalidate: string[][]) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ path, body }: { path: string; body?: unknown }) =>
      // Every staff mutation carries an Idempotency-Key (money endpoints require one).
      api<T>(path, {
        method: 'POST',
        body: body ?? {},
        idempotencyKey: `admin-${crypto.randomUUID()}`,
      }),
    onSuccess: async () => {
      toast.success('Done');
      for (const key of invalidate) await qc.invalidateQueries({ queryKey: key });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

/** Signed private-file paths from the API are relative; images need the API origin. */
export const privateFileUrl = (path: string) =>
  path.startsWith('http') ? path : `${API_URL}${path}`;
