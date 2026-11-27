'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  BadgeCheck,
  Ban,
  FileText,
  Gauge,
  Gavel,
  LifeBuoy,
  ShieldAlert,
  Users,
  Wallet,
} from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/cn';
import { Card, PageShell } from '@/components/ui/field';
import { RequireAuth } from '@/components/auth/require-auth';

const NAV = [
  { href: '/admin', label: 'Overview', icon: Gauge, code: 'A01' },
  { href: '/admin/moderation', label: 'Moderation', icon: ShieldAlert, code: 'A04' },
  { href: '/admin/verifications', label: 'Verifications', icon: BadgeCheck, code: 'A05' },
  { href: '/admin/cancellations', label: 'Cancellations', icon: Ban, code: 'A06' },
  { href: '/admin/disputes', label: 'Disputes', icon: Gavel, code: 'A07' },
  { href: '/admin/payments', label: 'Payments & ledger', icon: Wallet, code: 'A08' },
  { href: '/admin/users', label: 'Users', icon: Users, code: 'A02' },
  { href: '/admin/tickets', label: 'Support tickets', icon: LifeBuoy, code: 'A10' },
  { href: '/admin/audit', label: 'Audit log', icon: FileText, code: 'A11' },
];

/** §14 admin console: same web app, staff accounts only. */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <RequireAuth>
      <StaffOnly>{children}</StaffOnly>
    </RequireAuth>
  );
}

function StaffOnly({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const pathname = usePathname();
  if (!user?.roles.length) {
    return (
      <PageShell narrow>
        <Card className="text-center text-navy-700">
          The admin console is for Dastras staff only.
        </Card>
      </PageShell>
    );
  }
  return (
    <div className="mx-auto grid max-w-7xl gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[220px_1fr]">
      <nav className="flex gap-1 overflow-x-auto lg:flex-col" aria-label="Admin">
        <p className="hidden px-3 pb-2 text-xs font-bold uppercase tracking-wide text-muted lg:block">
          Admin · {user.roles.join(', ')}
        </p>
        {NAV.map(({ href, label, icon: Icon, code }) => {
          const active = href === '/admin' ? pathname === '/admin' : pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              className={cn(
                'flex shrink-0 items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium',
                active ? 'bg-navy-700 text-white' : 'text-navy-700 hover:bg-white',
              )}
            >
              <Icon className="size-4" aria-hidden /> {label}
              <span
                className={cn(
                  'ms-auto hidden text-[10px] lg:inline',
                  active ? 'text-navy-100' : 'text-muted',
                )}
              >
                {code}
              </span>
            </Link>
          );
        })}
      </nav>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
