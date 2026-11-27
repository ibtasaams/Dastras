'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import {
  BadgeCheck,
  CreditCard,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageCircle,
  Settings,
  Shield,
  User,
  Wrench,
  X,
} from 'lucide-react';
import { Logo } from '@/components/brand/logo';
import { NotificationBell } from './notification-bell';
import { Avatar } from '@/components/ui/avatar';
import { buttonVariants } from '@/components/ui/button';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/cn';

/** Global header (Part B: "Post a task · Browse tasks · My tasks · Messages · Notifications · profile"). */
const NAV = [
  { href: '/post', label: 'Post a task' },
  { href: '/browse', label: 'Browse tasks' },
  { href: '/my-tasks', label: 'My tasks', authed: true },
];

export function SiteHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const { status, user, signOut } = useAuth();
  // Menus remember the path they were opened on, so navigating closes them without an effect.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const [menuOn, setMenuOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const menu = menuOn === pathname;
  const setOpen = (fn: (v: boolean) => boolean) => setOpenOn(fn(open) ? pathname : null);
  const setMenu = (v: boolean | ((v: boolean) => boolean)) =>
    setMenuOn((typeof v === 'function' ? v(menu) : v) ? pathname : null);
  const menuRef = useRef<HTMLDivElement>(null);
  const authed = status === 'authed' && user;

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOn(null);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menu]);

  const nav = NAV.filter((n) => !n.authed || authed);
  const name = user?.firstName ?? 'Me';

  async function logout() {
    await signOut();
    router.push('/');
  }

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-18 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        <Logo />

        <nav className="hidden items-center gap-8 md:flex" aria-label="Main">
          {nav.map((item) => {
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
          {authed ? (
            <>
              <Link
                href="/messages"
                className="hidden rounded-full p-2 text-navy-700 hover:bg-brand-50 md:inline-flex"
                aria-label="Messages"
              >
                <MessageCircle className="size-5" />
              </Link>
              <NotificationBell />
              <div className="relative" ref={menuRef}>
                <button
                  type="button"
                  onClick={() => setMenu((v) => !v)}
                  aria-haspopup="menu"
                  aria-label={`Account menu for ${name}`}
                  aria-expanded={menu}
                  className="flex items-center gap-2 rounded-full p-1 pe-3 hover:bg-brand-50"
                >
                  <Avatar src={user.avatarUrl} name={name} size={36} />
                  <span className="hidden text-sm font-semibold text-navy-700 sm:inline">
                    {name}
                  </span>
                </button>
                {menu && (
                  <div
                    role="menu"
                    className="absolute end-0 mt-2 w-56 overflow-hidden rounded-xl border border-line bg-white py-1 shadow-lg"
                  >
                    <MenuLink href={`/u/${user.id}`} icon={User} label="My profile" />
                    <MenuLink
                      href="/tasker/setup"
                      icon={Wrench}
                      label={user.taskerSetupDone ? 'Edit Tasker profile' : 'Become a Tasker'}
                    />
                    {user.taskerSetupDone && (
                      <MenuLink
                        href="/tasker/dashboard"
                        icon={LayoutDashboard}
                        label="Tasker dashboard"
                      />
                    )}
                    <MenuLink href="/payments" icon={CreditCard} label="Payments" />
                    <MenuLink
                      href="/verification"
                      icon={BadgeCheck}
                      label="Badges & verification"
                    />
                    <MenuLink href="/settings" icon={Settings} label="Settings" />
                    {user.roles.length > 0 && (
                      <MenuLink href="/admin" icon={Shield} label="Admin console" />
                    )}
                    <button
                      role="menuitem"
                      type="button"
                      onClick={() => void logout()}
                      className="flex w-full items-center gap-3 px-4 py-2.5 text-start text-sm text-navy-700 hover:bg-cream"
                    >
                      <LogOut className="size-4" aria-hidden /> Log out
                    </button>
                  </div>
                )}
              </div>
            </>
          ) : status === 'anon' ? (
            <Link href="/login" className={cn(buttonVariants({ variant: 'navy', size: 'md' }))}>
              Log in
            </Link>
          ) : (
            <span className="h-11 w-20" aria-hidden />
          )}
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
            ...nav,
            ...(authed
              ? [
                  { href: '/messages', label: 'Messages' },
                  { href: '/notifications', label: 'Notifications' },
                ]
              : []),
          ].map((item) => (
            <Link
              key={item.href}
              href={item.href}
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

function MenuLink({ href, icon: Icon, label }: { href: string; icon: typeof User; label: string }) {
  return (
    <Link
      role="menuitem"
      href={href}
      className="flex items-center gap-3 px-4 py-2.5 text-sm text-navy-700 hover:bg-cream"
    >
      <Icon className="size-4" aria-hidden /> {label}
    </Link>
  );
}
