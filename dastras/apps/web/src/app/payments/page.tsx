'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { formatRs, type PaymentRow } from '@dastras/shared';
import { api } from '@/lib/api';
import { Card, PageShell, Spinner } from '@/components/ui/field';
import { RequireAuth } from '@/components/auth/require-auth';

const PURPOSE: Record<string, string> = {
  task: 'Task payment',
  price_increase: 'Price increase',
  bonus: 'Bonus',
  membership: 'Membership',
};
const HOLD: Record<string, string> = {
  HELD: 'Held',
  FROZEN: 'Held (dispute)',
  RELEASED: 'Released',
  REFUNDED: 'Refunded',
  SPLIT: 'Split by decision',
  PENDING: 'Processing',
};

/** S17 · Payment history & credits. */
export default function PaymentsPage() {
  return (
    <RequireAuth>
      <Payments />
    </RequireAuth>
  );
}

function Payments() {
  const payments = useQuery({
    queryKey: ['me-payments'],
    queryFn: () => api<PaymentRow[]>('/me/payments'),
  });
  const credits = useQuery({
    queryKey: ['me-credits'],
    queryFn: () => api<{ balance: number }>('/me/credits'),
  });
  const wallet = useQuery({
    queryKey: ['me-wallet'],
    queryFn: () => api<{ balance: number; provider: string }>('/me/wallet'),
  });

  return (
    <PageShell>
      <h1 className="text-2xl font-bold text-navy-700">Payments</h1>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <Card>
          <p className="text-sm text-muted">Dastras credits</p>
          <p className="text-3xl font-bold text-navy-700">
            {credits.data ? formatRs(credits.data.balance) : '…'}
          </p>
          <p className="mt-1 text-xs text-muted">
            Refunds arrive here and are used first on your next task.
          </p>
        </Card>
        <Card>
          <p className="text-sm text-muted">{wallet.data?.provider ?? 'Wallet'}</p>
          <p className="text-3xl font-bold text-navy-700">
            {wallet.data ? formatRs(wallet.data.balance) : '…'}
          </p>
          <p className="mt-1 text-xs text-muted">Demo payment method. No real money moves.</p>
        </Card>
      </div>

      <Card className="mt-6 overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="border-b border-line text-start text-muted">
            <tr>
              <th className="px-4 py-3 text-start font-medium">Date</th>
              <th className="px-4 py-3 text-start font-medium">Task</th>
              <th className="px-4 py-3 text-start font-medium">Type</th>
              <th className="px-4 py-3 text-end font-medium">Amount</th>
              <th className="px-4 py-3 text-start font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {payments.isLoading && (
              <tr>
                <td colSpan={5} className="p-4">
                  <Spinner />
                </td>
              </tr>
            )}
            {payments.data?.length === 0 && (
              <tr>
                <td colSpan={5} className="p-6 text-center text-muted">
                  No payments yet.
                </td>
              </tr>
            )}
            {payments.data?.map((p) => (
              <tr key={p.id}>
                <td className="px-4 py-3 text-muted">
                  {new Date(p.createdAt).toLocaleDateString('en-PK')}
                </td>
                <td className="px-4 py-3">
                  {p.taskId ? (
                    <Link
                      href={`/tasks/${p.taskId}`}
                      className="font-medium text-navy-700 hover:underline"
                    >
                      {p.taskTitle}
                    </Link>
                  ) : (
                    '—'
                  )}
                </td>
                <td className="px-4 py-3 text-navy-700">
                  {PURPOSE[p.purpose] ?? p.purpose}
                  {p.feeAmount > 0 && (
                    <span className="block text-xs text-muted">
                      incl. {formatRs(p.feeAmount)} connection fee
                    </span>
                  )}
                </td>
                <td className="px-4 py-3 text-end font-semibold text-navy-700">
                  {formatRs(p.amount)}
                  {p.creditsUsed > 0 && (
                    <span className="block text-xs font-normal text-success-700">
                      + {formatRs(p.creditsUsed)} credits
                    </span>
                  )}
                </td>
                <td className="px-4 py-3 text-navy-700">
                  {p.status === 'SUCCEEDED' ? (HOLD[p.holdStatus ?? ''] ?? 'Paid') : p.status}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </PageShell>
  );
}
