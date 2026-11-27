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
import { LangToggle, useLang, type TKey } from '@/lib/i18n';

/** Global header (Part B: "Post a task · Browse tasks · My tasks · Messages · Notifications · profile"). */
const NAV: { href: string; label: TKey; authed?: boolean }[] = [
  { href: '/post', label: 'nav.post' },
  { href: '/browse', label: 'nav.browse' },
  { href: '/my-tasks', label: 'nav.myTasks', authed: true },
  { href: '/messages', label: 'nav.messages', authed: true },
  { href: '/notifications', label: 'nav.notifications', authed: true },
];

export function SiteHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const { status, user, signOut } = useAuth();
  const { t } = useLang();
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

        <nav className="hidden items-center gap-7 lg:flex" aria-label="Main">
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
                {t(item.label)}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          <LangToggle className="hidden items-center sm:flex" />
          {authed ? (
            <>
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
                    <MenuLink href={`/u/${user.id}`} icon={User} label={t('nav.profile')} />
                    <MenuLink
                      href="/tasker/setup"
                      icon={Wrench}
                      label={t(user.taskerSetupDone ? 'nav.editTasker' : 'nav.becomeTasker')}
                    />
                    {user.taskerSetupDone && (
                      <MenuLink
                        href="/tasker/dashboard"
                        icon={LayoutDashboard}
                        label={t('nav.dashboard')}
                      />
                    )}
                    <MenuLink href="/payments" icon={CreditCard} label={t('nav.payments')} />
                    <MenuLink href="/verification" icon={BadgeCheck} label={t('nav.badges')} />
                    <MenuLink href="/settings" icon={Settings} label={t('nav.settings')} />
                    {user.roles.length > 0 && (
                      <MenuLink href="/admin" icon={Shield} label={t('nav.admin')} />
                    )}
                    <button
                      role="menuitem"
                      type="button"
                      onClick={() => void logout()}
                      className="flex w-full items-center gap-3 px-4 py-2.5 text-start text-sm text-navy-700 hover:bg-cream"
                    >
                      <LogOut className="size-4" aria-hidden /> {t('nav.logout')}
                    </button>
                  </div>
                )}
              </div>
            </>
          ) : status === 'anon' ? (
            <Link href="/login" className={cn(buttonVariants({ variant: 'navy', size: 'md' }))}>
              {t('nav.login')}
            </Link>
          ) : (
            <span className="h-11 w-20" aria-hidden />
          )}
          <button
            type="button"
            className="rounded-lg p-2 text-navy-700 lg:hidden"
            aria-label={open ? 'Close menu' : 'Open menu'}
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <X className="size-6" /> : <Menu className="size-6" />}
          </button>
        </div>
      </div>

      {open && (
        <nav className="border-t border-line bg-white px-4 py-3 lg:hidden" aria-label="Mobile">
          {nav.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="block rounded-lg px-3 py-3 font-medium text-navy-700 hover:bg-brand-50"
            >
              {t(item.label)}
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
