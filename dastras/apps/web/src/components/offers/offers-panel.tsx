'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Award, BadgeCheck, Clock, Lightbulb, MessageSquare } from 'lucide-react';
import {
  OFFER_SORTS,
  formatRs,
  type OfferDTO,
  type Page,
  type PublicReview,
  type TaskDetail,
  type TaskOffersResponse,
} from '@dastras/shared';
import { api, errorMessage } from '@/lib/api';
import { useAuth, useViewer } from '@/lib/auth';
import { timeAgo } from '@/lib/format';
import { cn } from '@/lib/cn';
import { Avatar } from '@/components/ui/avatar';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, Spinner, Textarea, inputClass } from '@/components/ui/field';
import { Dialog } from '@/components/ui/dialog';
import { RatingLine, Stars } from '@/components/ui/stars';
import { FairPrice, usePriceBand } from './fair-price';
import { OfferSheet } from './offer-sheet';

const SORT_LABEL = { recommended: 'Recommended', price: 'Price (low → high)', rating: 'Rating' };

function expiresIn(iso: string | null): string | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return 'Expired';
  const h = Math.round(ms / 3600e3);
  return h < 24 ? `Expires in ${Math.max(1, h)} h` : `Expires in ${Math.round(h / 24)} d`;
}

export function useTaskOffers(taskId: string, sort = 'recommended', enabled = true) {
  const { ready, viewerKey } = useViewer();
  return useQuery({
    queryKey: ['offers', taskId, sort, viewerKey],
    queryFn: () => api<TaskOffersResponse>(`/tasks/${taskId}/offers?sort=${sort}`),
    enabled: enabled && ready,
  });
}

// ───────────── S12 owner view ─────────────

export function OwnerOffers({ task }: { task: TaskDetail }) {
  const [sort, setSort] = useState<(typeof OFFER_SORTS)[number]>('recommended');
  const [drawer, setDrawer] = useState<OfferDTO | null>(null);
  const q = useTaskOffers(task.id, sort);
  const offers = q.data?.offers ?? [];

  if (q.isLoading)
    return (
      <Card>
        <Spinner />
      </Card>
    );
  if (!offers.length) return <WaitingForOffers task={task} />;

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold text-navy-700">Offers ({offers.length})</h2>
        <select
          aria-label="Sort offers"
          className={cn(inputClass, 'w-auto py-2')}
          value={sort}
          onChange={(e) => setSort(e.target.value as typeof sort)}
        >
          {OFFER_SORTS.map((s) => (
            <option key={s} value={s}>
              {SORT_LABEL[s]}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-4">
        {offers.map((o) => (
          <OfferCard key={o.id} offer={o} task={task} onOpenProfile={() => setDrawer(o)} />
        ))}
      </div>
      <TaskerDrawer offer={drawer} task={task} onClose={() => setDrawer(null)} />
    </Card>
  );
}

function OfferCard({
  offer,
  task,
  onOpenProfile,
}: {
  offer: OfferDTO;
  task: TaskDetail;
  onOpenProfile: () => void;
}) {
  const band = usePriceBand(task);
  const qc = useQueryClient();
  const [replying, setReplying] = useState(false);
  const [body, setBody] = useState('');
  const t = offer.tasker;
  const dim = offer.isExpired || offer.status !== 'PENDING';
  const reply = useMutation({
    mutationFn: () =>
      api<{ hidden: boolean }>(`/offers/${offer.id}/replies`, { method: 'POST', body: { body } }),
    onSuccess: async (r) => {
      setBody('');
      setReplying(false);
      if (r.hidden) toast.info('Contact details were hidden.');
      await qc.invalidateQueries({ queryKey: ['offers', task.id] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <article
      className={cn(
        'rounded-2xl border p-4',
        offer.isTop ? 'border-brand-600 ring-2 ring-brand-100' : 'border-line',
        dim && 'opacity-60',
      )}
    >
      {offer.isTop && (
        <span className="mb-2 inline-flex items-center gap-1 rounded-full bg-brand-600 px-2.5 py-0.5 text-xs font-bold text-white">
          <Award className="size-3.5" aria-hidden /> Top Offer
        </span>
      )}
      <div className="flex gap-3">
        <button
          type="button"
          onClick={onOpenProfile}
          className="shrink-0"
          aria-label={`View ${t.displayName}'s profile`}
        >
          <Avatar src={t.avatarUrl} name={t.displayName} size={52} />
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <button
                type="button"
                onClick={onOpenProfile}
                className="font-semibold text-navy-700 hover:underline"
              >
                {t.displayName}
              </button>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <RatingLine rating={t.rating} count={t.ratingCount} />
                {t.completionRate !== null && (
                  <span className="text-xs text-muted">
                    {Math.round(t.completionRate * 100)}% completion
                  </span>
                )}
              </div>
              {t.badges.length > 0 && (
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {t.badges.map((b) => (
                    <span
                      key={b.label}
                      title={b.description}
                      className="inline-flex items-center gap-1 rounded-full bg-success-50 px-2 py-0.5 text-[11px] font-semibold text-success-700"
                    >
                      <BadgeCheck className="size-3" aria-hidden /> {b.label}
                    </span>
                  ))}
                </div>
              )}
            </div>
            <div className="text-end">
              <p className="text-xl font-bold text-navy-700">{formatRs(offer.amount)}</p>
              {band.data && <FairPrice amount={offer.amount} band={band.data} compact />}
              {expiresIn(offer.expiresAt) && (
                <p
                  className={cn(
                    'inline-flex items-center gap-1 text-xs',
                    offer.isExpired ? 'text-danger-700' : 'text-muted',
                  )}
                >
                  <Clock className="size-3" aria-hidden /> {expiresIn(offer.expiresAt)}
                </p>
              )}
            </div>
          </div>
          <p className="mt-2 whitespace-pre-line text-sm text-navy-700">{offer.message}</p>

          {offer.replies.length > 0 && (
            <div className="mt-3 space-y-2 border-s-2 border-line ps-3">
              {offer.replies.map((r) => (
                <p key={r.id} className="text-sm">
                  <strong className="text-navy-700">
                    {r.isOwner ? 'You' : r.author.displayName}:
                  </strong>{' '}
                  <span className="text-navy-700">{r.body}</span>{' '}
                  <span className="text-xs text-muted">{timeAgo(r.createdAt)}</span>
                </p>
              ))}
            </div>
          )}

          {replying && (
            <form
              className="mt-3 space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (body.trim()) reply.mutate();
              }}
            >
              <Textarea
                rows={2}
                value={body}
                maxLength={1500}
                onChange={(e) => setBody(e.target.value)}
                aria-label="Public reply"
                autoFocus
              />
              <div className="flex gap-2">
                <Button size="sm" type="submit" disabled={reply.isPending}>
                  Reply
                </Button>
                <Button size="sm" type="button" variant="ghost" onClick={() => setReplying(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-2">
            {task.status === 'OPEN' && !replying && (
              <Button size="sm" variant="ghost" onClick={() => setReplying(true)}>
                <MessageSquare className="size-4" aria-hidden /> Reply
              </Button>
            )}
            {task.status === 'OPEN' && offer.status === 'PENDING' && !offer.isExpired && (
              <AcceptButton task={task} offer={offer} />
            )}
            {offer.status === 'ACCEPTED' && (
              <span className="rounded-full bg-success-50 px-2.5 py-1 text-xs font-semibold text-success-700">
                Accepted
              </span>
            )}
            {offer.isExpired && (
              <span className="text-xs text-muted">
                Expired offers can’t be accepted until the Tasker extends them.
              </span>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}

/** Accept → S14 (Phase 5). */
export function AcceptButton({
  task,
  offer,
  full,
}: {
  task: TaskDetail;
  offer: OfferDTO;
  full?: boolean;
}) {
  return (
    <Link
      href={`/tasks/${task.id}/accept/${offer.id}`}
      className={buttonVariants({ size: full ? 'lg' : 'sm', className: full ? 'w-full' : '' })}
    >
      Accept
    </Link>
  );
}

/** S13 · Offer detail + Tasker profile drawer. */
function TaskerDrawer({
  offer,
  task,
  onClose,
}: {
  offer: OfferDTO | null;
  task: TaskDetail;
  onClose: () => void;
}) {
  const reviews = useQuery({
    queryKey: ['reviews-preview', offer?.tasker.id],
    queryFn: () => api<Page<PublicReview>>(`/users/${offer!.tasker.id}/reviews?role=tasker`),
    enabled: !!offer,
  });
  if (!offer) return null;
  const t = offer.tasker;
  return (
    <Dialog open={!!offer} onClose={onClose} title="Offer details" side="end">
      <div className="space-y-5">
        <div className="flex items-center gap-4">
          <Avatar src={t.avatarUrl} name={t.displayName} size={72} />
          <div>
            <p className="text-lg font-bold text-navy-700">{t.displayName}</p>
            <RatingLine rating={t.rating} count={t.ratingCount} />
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <Stat
            label="Completion rate"
            value={t.completionRate === null ? 'New' : `${Math.round(t.completionRate * 100)}%`}
          />
          <Stat
            label={`${task.category?.nameEn ?? 'Similar'} tasks`}
            value={String(t.tasksInCategory)}
          />
          <Stat label="Tasks completed" value={String(t.tasksCompleted)} />
          <Stat
            label="Response rate"
            value={t.responseRate === null ? '—' : `${Math.round(t.responseRate * 100)}%`}
          />
        </dl>
        {t.badges.length > 0 && (
          <ul className="space-y-1.5 text-sm">
            {t.badges.map((b) => (
              <li key={b.label} className="flex gap-2 text-navy-700">
                <BadgeCheck className="mt-0.5 size-4 shrink-0 text-success-700" aria-hidden />
                <span>
                  <strong>{b.label}.</strong> {b.description}
                </span>
              </li>
            ))}
          </ul>
        )}
        <div className="rounded-xl bg-cream p-4">
          <p className="text-sm text-muted">Their offer</p>
          <p className="text-2xl font-bold text-navy-700">{formatRs(offer.amount)}</p>
          <p className="mt-2 whitespace-pre-line text-sm text-navy-700">{offer.message}</p>
        </div>
        <section>
          <h3 className="font-semibold text-navy-700">Recent reviews</h3>
          {reviews.isLoading && <Spinner />}
          {reviews.data?.items.length === 0 && (
            <p className="text-sm text-muted">No written reviews yet.</p>
          )}
          <ul className="mt-2 space-y-3">
            {reviews.data?.items.slice(0, 3).map((r) => (
              <li key={r.id} className="text-sm">
                <Stars value={r.stars} size={13} />{' '}
                <span className="font-semibold text-navy-700">{r.reviewer.displayName}</span>
                <p className="text-navy-700">{r.body}</p>
              </li>
            ))}
          </ul>
          <Link
            href={`/u/${t.id}`}
            target="_blank"
            className="mt-2 inline-block text-sm font-semibold text-brand-600"
          >
            See full profile →
          </Link>
        </section>
        {task.status === 'OPEN' && offer.status === 'PENDING' && !offer.isExpired && (
          <AcceptButton task={task} offer={offer} full />
        )}
      </div>
    </Dialog>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line p-3">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="text-lg font-bold text-navy-700">{value}</dd>
    </div>
  );
}

function WaitingForOffers({ task }: { task: TaskDetail }) {
  return (
    <Card className="space-y-3">
      <h2 className="text-lg font-bold text-navy-700">Waiting for offers</h2>
      <p className="text-sm text-muted">
        Taskers nearby can now see your task. You’ll be notified when offers arrive.
      </p>
      <ul className="space-y-2 text-sm text-navy-700">
        {[
          'Answer questions quickly. Taskers offer more when details are clear.',
          'Add photos so Taskers can price the job accurately.',
          'If no offers arrive in a day, consider raising your budget.',
        ].map((t) => (
          <li key={t} className="flex gap-2">
            <Lightbulb className="mt-0.5 size-4 shrink-0 text-brand-600" aria-hidden /> {t}
          </li>
        ))}
      </ul>
      <Link
        href={`/post?edit=${task.id}`}
        className={buttonVariants({ variant: 'outline', size: 'sm' })}
      >
        Increase budget
      </Link>
    </Card>
  );
}

// ───────────── S20 Tasker view ─────────────

export function TaskerOfferPanel({ task }: { task: TaskDetail }) {
  const { status, user } = useAuth();
  const pathname = usePathname();
  const qc = useQueryClient();
  const [sheet, setSheet] = useState(false);
  const q = useTaskOffers(task.id, 'recommended', status === 'authed');
  const mine = q.data?.mine ?? null;

  const withdraw = useMutation({
    mutationFn: () => api(`/offers/${mine!.id}/withdraw`, { method: 'POST' }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['offers', task.id] });
      await qc.invalidateQueries({ queryKey: ['task', task.id] });
      toast.success('Offer withdrawn');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const extend = useMutation({
    mutationFn: () =>
      api(`/offers/${mine!.id}/extend`, { method: 'POST', body: { expiresInHours: 72 } }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['offers', task.id] });
      toast.success('Offer extended by 3 days');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (task.status !== 'OPEN' && !mine) return null;
  if (status !== 'authed') {
    return (
      <Link
        href={`/login?next=${encodeURIComponent(pathname)}`}
        className={buttonVariants({ size: 'lg', className: 'w-full' })}
      >
        Log in to make an offer
      </Link>
    );
  }
  if (!user?.taskerSetupDone) {
    return (
      <Card className="space-y-3">
        <p className="text-sm text-navy-700">
          Set up your Tasker profile (photo + skills) to start making offers.
        </p>
        <Link
          href={`/tasker/setup?next=${encodeURIComponent(pathname)}`}
          className={buttonVariants({ size: 'lg', className: 'w-full' })}
        >
          Set up Tasker profile
        </Link>
      </Card>
    );
  }
  if (q.isLoading) return <Spinner />;

  return (
    <>
      {mine ? (
        <Card className="space-y-3">
          <p className="text-sm text-muted">Your offer</p>
          <p className="text-2xl font-bold text-navy-700">{formatRs(mine.amount)}</p>
          <p className="whitespace-pre-line text-sm text-navy-700">{mine.message}</p>
          <p className="text-xs text-muted">
            {mine.status === 'PENDING' &&
              !mine.isExpired &&
              (mine.expiresAt ? expiresIn(mine.expiresAt) : 'Doesn’t expire')}
            {mine.isExpired && 'Your offer expired. Extend it so the Customer can accept.'}
            {mine.status === 'ACCEPTED' && 'Accepted. You’re assigned to this task.'}
            {mine.status === 'NOT_SELECTED' && 'The Customer chose another offer.'}
          </p>
          {task.status === 'OPEN' && mine.status === 'PENDING' && !mine.isExpired && (
            <div className="flex gap-2">
              <Button onClick={() => setSheet(true)}>Update offer</Button>
              <Button
                variant="outline"
                onClick={() => withdraw.mutate()}
                disabled={withdraw.isPending}
              >
                Withdraw
              </Button>
            </div>
          )}
          {task.status === 'OPEN' && mine.isExpired && (
            <Button onClick={() => extend.mutate()} disabled={extend.isPending}>
              Extend offer
            </Button>
          )}
        </Card>
      ) : (
        <Button size="lg" className="w-full" onClick={() => setSheet(true)}>
          Make an offer
        </Button>
      )}
      {sheet && <OfferSheet open={sheet} onClose={() => setSheet(false)} task={task} mine={mine} />}
    </>
  );
}
