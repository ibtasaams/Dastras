'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { Bell, Menu, MessageCircle, X } from 'lucide-react';
import { Logo } from '@/components/brand/logo';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/cn';

/** Global header (Part B: "Post a task · Browse tasks · My tasks · Messages · Notifications · profile"). */
const NAV = [
  { href: '/post', label: 'Post a task' },
  { href: '/browse', label: 'Browse tasks' },
  { href: '/my-tasks', label: 'My tasks' },
];

export function SiteHeader() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-18 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        <Logo />

        <nav className="hidden items-center gap-8 md:flex" aria-label="Main">
          {NAV.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  'border-b-2 py-1 text-[15px] font-medium transition-colors',
                  active
                    ? 'border-brand-600 text-brand-600'
                    : 'border-transparent text-navy-700 hover:text-brand-600',
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          <Link
            href="/messages"
            className="hidden rounded-full p-2 text-navy-700 hover:bg-brand-50 md:inline-flex"
            aria-label="Messages"
          >
            <MessageCircle className="size-5" />
          </Link>
          <Link
            href="/notifications"
            className="hidden rounded-full p-2 text-navy-700 hover:bg-brand-50 md:inline-flex"
            aria-label="Notifications"
          >
            <Bell className="size-5" />
          </Link>
          <Link href="/login" className={cn(buttonVariants({ variant: 'navy', size: 'md' }))}>
            Log in
          </Link>
          <button
            type="button"
            className="rounded-lg p-2 text-navy-700 md:hidden"
            aria-label={open ? 'Close menu' : 'Open menu'}
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <X className="size-6" /> : <Menu className="size-6" />}
          </button>
        </div>
      </div>

      {open && (
        <nav className="border-t border-line bg-white px-4 py-3 md:hidden" aria-label="Mobile">
          {[
            ...NAV,
            { href: '/messages', label: 'Messages' },
            { href: '/notifications', label: 'Notifications' },
          ].map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setOpen(false)}
              className="block rounded-lg px-3 py-3 font-medium text-navy-700 hover:bg-brand-50"
            >
              {item.label}
            </Link>
          ))}
        </nav>
      )}
    </header>
  );
}
