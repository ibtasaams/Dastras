'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { BadgeCheck, CreditCard, FileCheck2, MapPin, ShieldCheck, X } from 'lucide-react';
import type { Badge, Page, PublicProfile, PublicReview } from '@dastras/shared';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { Avatar } from '@/components/ui/avatar';
import { buttonVariants } from '@/components/ui/button';
import { Card, PageShell, Spinner } from '@/components/ui/field';
import { BookAgain } from '@/components/rebooking/rebooking';
import { RatingLine, Stars } from '@/components/ui/stars';

const BADGE_ICON: Record<Badge['type'], typeof BadgeCheck> = {
  id_verified: BadgeCheck,
  police_check: ShieldCheck,
  payment_method: CreditCard,
  skill: FileCheck2,
};

const monthYear = (iso: string) =>
  new Date(iso).toLocaleDateString('en-PK', { month: 'long', year: 'numeric' });

function lastOnline(iso: string | null): string | null {
  if (!iso) return null;
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 10) return 'Online recently';
  if (mins < 60 * 24) return `Last online ${Math.round(mins / 60) || 1}h ago`;
  return `Last online ${Math.round(mins / 1440)}d ago`;
}

/** S05 · Public profile. */
export default function ProfilePage() {
  const { id } = useParams<{ id: string }>();
  const [tab, setTab] = useState<'tasker' | 'customer'>('tasker');
  const [lightbox, setLightbox] = useState<string | null>(null);

  const trust = useQuery({
    queryKey: ['trust', id],
    queryFn: () => api<{ score: number; level: string }>(`/users/${id}/trust`),
  });
  const profile = useQuery({
    queryKey: ['profile', id],
    queryFn: () => api<PublicProfile>(`/users/${id}`),
  });
  const reviews = useInfiniteQuery({
    queryKey: ['reviews', id, tab],
    queryFn: ({ pageParam }) =>
      api<Page<PublicReview>>(
        `/users/${id}/reviews?role=${tab}${pageParam ? `&cursor=${pageParam}` : ''}`,
      ),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: profile.isSuccess,
  });

  if (profile.isLoading) {
    return (
      <PageShell>
        <div className="flex justify-center py-20 text-navy-700">
          <Spinner className="size-6" />
        </div>
      </PageShell>
    );
  }
  if (profile.isError || !profile.data) {
    const notFound = profile.error instanceof ApiError && profile.error.status === 404;
    return (
      <PageShell narrow>
        <Card className="text-center">
          <p className="font-semibold text-navy-700">
            {notFound ? 'This profile isn’t available.' : 'We couldn’t load this profile.'}
          </p>
        </Card>
      </PageShell>
    );
  }

  const p = profile.data;
  const stats = p.asTasker.ratingCount || p.isTasker ? p.asTasker : p.asCustomer;
  const items = reviews.data?.pages.flatMap((pg) => pg.items) ?? [];

  return (
    <PageShell>
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-6">
          <Card className="flex flex-col gap-5 sm:flex-row sm:items-center">
            <Avatar src={p.avatarUrl} name={p.displayName} size={96} />
            <div className="flex-1">
              <h1 className="flex flex-wrap items-center gap-3 text-2xl font-bold text-navy-700">
                {p.displayName}
                {trust.data && (
                  <span
                    className="inline-flex items-center gap-1 rounded-full bg-navy-700 px-3 py-1 text-xs font-semibold text-white"
                    title="Dastras Trust Score: built only from verified signals"
                  >
                    <ShieldCheck className="size-3.5 text-brand-500" aria-hidden />
                    Trust {trust.data.score} · {trust.data.level}
                  </span>
                )}
              </h1>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
                {p.areaText && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="size-4" aria-hidden /> {p.areaText}
                  </span>
                )}
                <span>Member since {monthYear(p.memberSince)}</span>
                {lastOnline(p.lastSeenAt) && <span>{lastOnline(p.lastSeenAt)}</span>}
              </p>
              <a href="#reviews" className="mt-3 flex flex-wrap items-center gap-3">
                <RatingLine rating={stats.rating} count={stats.ratingCount} />
                {stats.completionRate !== null && (
                  <span className="rounded-full bg-success-50 px-2.5 py-0.5 text-xs font-semibold text-success-700">
                    {Math.round(stats.completionRate * 100)}% completion rate
                  </span>
                )}
              </a>
              {p.badges.length > 0 && (
                <ul className="mt-3 flex flex-wrap gap-2">
                  {p.badges.map((b) => {
                    const Icon = BADGE_ICON[b.type];
                    return (
                      <li key={b.label} className="group relative">
                        <span
                          tabIndex={0}
                          className="inline-flex items-center gap-1 rounded-full bg-success-50 px-2.5 py-1 text-xs font-semibold text-success-700"
                        >
                          <Icon className="size-3.5" aria-hidden /> {b.label}
                        </span>
                        <span
                          role="tooltip"
                          className="pointer-events-none absolute start-0 top-full z-10 mt-1 hidden w-56 rounded-lg bg-navy-800 p-2 text-xs text-white shadow-lg group-focus-within:block group-hover:block"
                        >
                          {b.description}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </Card>

          {(p.bio || p.skills.length > 0) && (
            <Card className="space-y-4">
              {p.bio && (
                <section>
                  <h2 className="font-semibold text-navy-700">About</h2>
                  <p className="mt-1 whitespace-pre-line text-muted">{p.bio}</p>
                </section>
              )}
              {p.skills.length > 0 && (
                <section>
                  <h2 className="font-semibold text-navy-700">Skills</h2>
                  <ul className="mt-2 flex flex-wrap gap-2">
                    {p.skills.map((s) => (
                      <li
                        key={s.slug}
                        className="rounded-full bg-brand-100 px-3 py-1 text-sm text-brand-800"
                      >
                        {s.nameEn}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {p.languages.length > 0 && (
                <p className="text-sm text-muted">
                  <strong className="text-navy-700">Languages:</strong> {p.languages.join(', ')}
                </p>
              )}
            </Card>
          )}

          {p.portfolioUrls.length > 0 && (
            <Card>
              <h2 className="font-semibold text-navy-700">Portfolio</h2>
              <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
                {p.portfolioUrls.map((url) => (
                  <button
                    key={url}
                    type="button"
                    onClick={() => setLightbox(url)}
                    className="aspect-square overflow-hidden rounded-lg"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={url}
                      alt="Portfolio photo"
                      className="size-full object-cover transition hover:scale-105"
                    />
                  </button>
                ))}
              </div>
            </Card>
          )}

          <Card id="reviews">
            <div className="flex gap-2 border-b border-line" role="tablist">
              {(['tasker', 'customer'] as const).map((t) => (
                <button
                  key={t}
                  role="tab"
                  aria-selected={tab === t}
                  onClick={() => setTab(t)}
                  className={cn(
                    '-mb-px border-b-2 px-3 py-2 text-sm font-semibold',
                    tab === t
                      ? 'border-brand-600 text-brand-600'
                      : 'border-transparent text-muted hover:text-navy-700',
                  )}
                >
                  As a {t === 'tasker' ? 'Tasker' : 'Customer'} (
                  {(t === 'tasker' ? p.asTasker : p.asCustomer).ratingCount})
                </button>
              ))}
            </div>
            <div className="divide-y divide-line">
              {reviews.isLoading && (
                <div className="py-6 text-center">
                  <Spinner />
                </div>
              )}
              {!reviews.isLoading && items.length === 0 && (
                <p className="py-6 text-center text-sm text-muted">No written reviews yet.</p>
              )}
              {items.map((r) => (
                <article key={r.id} className="flex gap-3 py-4">
                  <Avatar src={r.reviewer.avatarUrl} name={r.reviewer.displayName} size={40} />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-navy-700">{r.reviewer.displayName}</span>
                      <Stars value={r.stars} size={14} />
                    </div>
                    <p className="text-xs text-muted">
                      {r.task.title} · {new Date(r.publishedAt).toLocaleDateString('en-PK')}
                    </p>
                    {r.body && <p className="mt-1 text-sm text-navy-700">{r.body}</p>}
                  </div>
                </article>
              ))}
            </div>
            {reviews.hasNextPage && (
              <button
                type="button"
                onClick={() => void reviews.fetchNextPage()}
                className="mt-2 w-full rounded-lg py-2 text-sm font-semibold text-brand-600 hover:bg-brand-50"
              >
                {reviews.isFetchingNextPage ? 'Loading…' : 'Show more reviews'}
              </button>
            )}
          </Card>
        </div>

        <aside className="space-y-4">
          {p.isTasker && (
            <Card className="space-y-3">
              <h2 className="font-semibold text-navy-700">
                Want {p.displayName.split(' ')[0]} to do a job?
              </h2>
              <p className="text-sm text-muted">
                Post your task and we’ll ask them for an offer. Other Taskers can still offer too.
              </p>
              <Link
                href={`/post?invite=${p.id}`}
                className={cn(buttonVariants({ size: 'lg' }), 'w-full')}
              >
                Request a quote
              </Link>
              <BookAgain taskerId={p.id} name={p.displayName.split(' ')[0]!} />
            </Card>
          )}
          <Card>
            <h2 className="font-semibold text-navy-700">Track record</h2>
            <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-muted">Tasks done</dt>
                <dd className="text-lg font-bold text-navy-700">{p.asTasker.tasksCompleted}</dd>
              </div>
              <div>
                <dt className="text-muted">Completion</dt>
                <dd className="text-lg font-bold text-navy-700">
                  {p.asTasker.completionRate === null
                    ? '—'
                    : `${Math.round(p.asTasker.completionRate * 100)}%`}
                </dd>
              </div>
            </dl>
            {p.asTasker.completionRate === null && (
              <p className="mt-2 text-xs text-muted">
                Completion rate shows after 5 assigned tasks.
              </p>
            )}
          </Card>
        </aside>
      </div>

      {lightbox && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Portfolio photo"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setLightbox(null)}
        >
          <button
            type="button"
            aria-label="Close"
            className="absolute end-4 top-4 rounded-full bg-white/10 p-2 text-white"
          >
            <X className="size-6" />
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={lightbox} alt="Portfolio photo" className="max-h-full max-w-full rounded-lg" />
        </div>
      )}
    </PageShell>
  );
}
