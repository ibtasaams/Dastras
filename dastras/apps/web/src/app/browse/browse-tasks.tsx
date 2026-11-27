'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { List, Map as MapIcon, Search, SlidersHorizontal } from 'lucide-react';
import { AREAS, FEED_RADII, findArea, type Page, type TaskCard as Card } from '@dastras/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useCategories } from '@/lib/queries';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/button';
import { Input, PageShell, inputClass } from '@/components/ui/field';
import { TaskCard, TaskCardSkeleton } from '@/components/tasks/task-card';
import { TasksMap } from '@/components/map';
import { SaveSearchAlert } from '@/components/alerts/alerts';

const SORTS = [
  { value: 'newest', label: 'Newest' },
  { value: 'closest', label: 'Closest' },
  { value: 'due_soon', label: 'Due soonest' },
  { value: 'price_desc', label: 'Price high → low' },
];
const DEFAULT_CENTER = { lat: 33.6844, lng: 73.0479 }; // Islamabad

export function BrowseTasks() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { user } = useAuth();
  const { data: categories } = useCategories();
  const [showFilters, setShowFilters] = useState(false);
  const [q, setQ] = useState(params.get('q') ?? '');

  // Filters live in the URL (S19), so links and the back button keep them.
  const get = (k: string, d = '') => params.get(k) ?? d;
  function update(patch: Record<string, string | null>) {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === '') next.delete(k);
      else next.set(k, v);
    }
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  }

  const view = get('view', 'list');
  const areaName = get('area', user?.areaText?.split(',')[0] ?? '');
  const area = findArea(areaName);
  const origin = area ? { lat: area.lat, lng: area.lng } : null;

  const query = new URLSearchParams();
  for (const k of ['q', 'cats', 'mode', 'min', 'max', 'sort', 'radius']) {
    const v = params.get(k);
    if (v) query.set(k, v);
  }
  if (params.get('available') === 'false') query.set('available', 'false');
  if (origin) {
    query.set('lat', String(origin.lat));
    query.set('lng', String(origin.lng));
  }
  query.set('limit', view === 'map' ? '50' : '20');
  const qs = query.toString();

  const feed = useInfiniteQuery({
    queryKey: ['feed', qs],
    queryFn: ({ pageParam }) =>
      api<Page<Card>>(`/tasks?${qs}${pageParam ? `&cursor=${pageParam}` : ''}`),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const items = feed.data?.pages.flatMap((p) => p.items) ?? [];

  // Infinite scroll
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el || view !== 'list') return;
    const io = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting && feed.hasNextPage && !feed.isFetchingNextPage)
        void feed.fetchNextPage();
    });
    io.observe(el);
    return () => io.disconnect();
  }, [feed, view]);

  const filterBar = (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <select
        aria-label="Category"
        className={inputClass}
        value={get('cats')}
        onChange={(e) => update({ cats: e.target.value })}
      >
        <option value="">All categories</option>
        {categories?.map((c) => (
          <option key={c.slug} value={c.slug}>
            {c.nameEn}
          </option>
        ))}
      </select>
      <select
        aria-label="Your area"
        className={inputClass}
        value={areaName}
        onChange={(e) => update({ area: e.target.value })}
      >
        <option value="">Anywhere</option>
        {AREAS.map((a) => (
          <option key={a.name} value={a.name}>
            {a.name}, {a.city}
          </option>
        ))}
      </select>
      <select
        aria-label="Distance"
        className={inputClass}
        value={get('radius')}
        disabled={!origin}
        onChange={(e) => update({ radius: e.target.value })}
      >
        <option value="">Any distance</option>
        {FEED_RADII.map((r) => (
          <option key={r} value={r}>
            Within {r} km
          </option>
        ))}
      </select>
      <select
        aria-label="In person or online"
        className={inputClass}
        value={get('mode', 'all')}
        onChange={(e) => update({ mode: e.target.value === 'all' ? null : e.target.value })}
      >
        <option value="all">In person & online</option>
        <option value="in_person">In person</option>
        <option value="online">Online</option>
      </select>
      <div className="flex gap-2 sm:col-span-2">
        <Input
          aria-label="Minimum price (Rs)"
          inputMode="numeric"
          placeholder="Min Rs"
          defaultValue={get('min')}
          onBlur={(e) => update({ min: e.target.value.replace(/\D/g, '') })}
        />
        <Input
          aria-label="Maximum price (Rs)"
          inputMode="numeric"
          placeholder="Max Rs"
          defaultValue={get('max')}
          onBlur={(e) => update({ max: e.target.value.replace(/\D/g, '') })}
        />
      </div>
      <label className="flex items-center gap-2 text-sm text-navy-700">
        <input
          type="checkbox"
          className="size-4 accent-brand-600"
          checked={get('available', 'true') !== 'false'}
          onChange={(e) => update({ available: e.target.checked ? null : 'false' })}
        />
        Available tasks only
      </label>
    </div>
  );

  return (
    <PageShell wide>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="flex items-baseline gap-3 text-3xl font-bold text-navy-700">
              Browse tasks
              <span className="font-urdu text-2xl font-normal text-brand-600" lang="ur">
                ٹاسک دیکھیں
              </span>
            </h1>
            <p className="text-sm text-muted">
              {area ? `Near ${area.name}, ${area.city}` : 'Across Pakistan'}
            </p>
          </div>
          <div className="flex gap-2">
            <SaveSearchAlert
              q={get('q')}
              categoryId={get('cats').split(',')[0] || null}
              areaName={area?.name ?? null}
              radiusKm={get('radius') ? Number(get('radius')) : null}
              mode={get('mode') || null}
            />
            <select
              aria-label="Sort"
              className={cn(inputClass, 'w-auto py-2')}
              value={get('sort', 'newest')}
              onChange={(e) =>
                update({ sort: e.target.value === 'newest' ? null : e.target.value })
              }
            >
              {SORTS.map((s) => (
                <option key={s.value} value={s.value} disabled={s.value === 'closest' && !origin}>
                  {s.label}
                </option>
              ))}
            </select>
            <Button
              variant="outline"
              size="sm"
              className="h-11"
              onClick={() => update({ view: view === 'map' ? null : 'map' })}
            >
              {view === 'map' ? (
                <List className="size-4" aria-hidden />
              ) : (
                <MapIcon className="size-4" aria-hidden />
              )}
              {view === 'map' ? 'List' : 'Map'}
            </Button>
          </div>
        </div>

        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            update({ q: q.trim() || null });
          }}
        >
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted"
              aria-hidden
            />
            <Input
              className="ps-9"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search tasks, e.g. “nalka” or “AC service”"
              aria-label="Search tasks"
            />
          </div>
          <Button type="submit">Search</Button>
          <Button
            type="button"
            variant="outline"
            className="md:hidden"
            onClick={() => setShowFilters((v) => !v)}
            aria-expanded={showFilters}
            aria-label="Filters"
          >
            <SlidersHorizontal className="size-4" />
          </Button>
        </form>

        <div
          className={cn(
            'rounded-[var(--radius-card)] border border-line bg-white p-4',
            !showFilters && 'hidden md:block',
          )}
        >
          {filterBar}
        </div>

        {view === 'map' ? (
          <TasksMap tasks={items} center={origin ?? DEFAULT_CENTER} />
        ) : (
          <>
            <div className="gap-5 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <div className="grid content-start gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                {feed.isLoading &&
                  Array.from({ length: 6 }, (_, i) => <TaskCardSkeleton key={i} />)}
                {items.map((t) => (
                  <TaskCard key={t.id} task={t} showStatus={get('available') === 'false'} />
                ))}
              </div>
              {/* S19 list + map side by side on desktop (design board) */}
              <div className="hidden lg:block">
                <div className="sticky top-24">
                  <TasksMap tasks={items} center={origin ?? DEFAULT_CENTER} />
                </div>
              </div>
            </div>
            {!feed.isLoading && items.length === 0 && (
              <div className="rounded-[var(--radius-card)] border border-dashed border-line bg-white p-10 text-center">
                <p className="font-semibold text-navy-700">No tasks match these filters.</p>
                <p className="mt-1 text-sm text-muted">Try a wider distance or fewer filters.</p>
              </div>
            )}
            {feed.isError && (
              <p className="text-center text-sm text-danger-700">
                We couldn’t load tasks. Pull to refresh or try again.
              </p>
            )}
            <div ref={sentinel} className="h-10" aria-hidden />
            {feed.isFetchingNextPage && <TaskCardSkeleton />}
          </>
        )}
      </div>
    </PageShell>
  );
}
