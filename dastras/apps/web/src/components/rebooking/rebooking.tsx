'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Repeat, Send } from 'lucide-react';
import { formatBps, formatRs, percentOf } from '@dastras/shared';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Avatar } from '@/components/ui/avatar';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, Field, Input, Spinner, Textarea } from '@/components/ui/field';
import { Dialog } from '@/components/ui/dialog';
import { cn } from '@/lib/cn';

interface Contact {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  completedTasks: number;
  lastTaskTitle: string | null;
  pendingRebookId: string | null;
}
interface Contacts {
  repeatRateBps: number;
  rebookConnectionFee: number;
  pastCustomers: Contact[];
  pastTaskers: Contact[];
}

export function useContacts(enabled = true) {
  return useQuery({
    queryKey: ['contacts'],
    queryFn: () => api<Contacts>('/me/contacts'),
    enabled,
  });
}

/** Tasker: private offer to a past Customer (S27). Repeat customers pay the lower rebook fee. */
export function PrivateOfferDialog({
  customer,
  rebookingId,
  onClose,
}: {
  customer: { id: string; displayName: string; lastTaskTitle?: string | null };
  rebookingId: string | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const fees = useContacts().data;
  const rate = fees?.repeatRateBps ?? null;
  const [title, setTitle] = useState(customer.lastTaskTitle ?? '');
  const [details, setDetails] = useState('');
  const [price, setPrice] = useState('');
  const [date, setDate] = useState('');
  const rs = Number(price || 0);
  const send = useMutation({
    mutationFn: () =>
      api('/private-offers', {
        method: 'POST',
        body: {
          customerId: customer.id,
          title,
          details,
          price: rs,
          dueDate: date || null,
          rebookingId,
        },
      }),
    onSuccess: async () => {
      toast.success(`Private offer sent to ${customer.displayName}`);
      await qc.invalidateQueries({ queryKey: ['contacts'] });
      await qc.invalidateQueries({ queryKey: ['messages'] });
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Dialog open onClose={onClose} title={`Private offer to ${customer.displayName}`}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          send.mutate();
        }}
      >
        <p className="text-sm text-muted">
          Only {customer.displayName} sees this. Repeat bookings pay a lower connection fee and you
          keep more: {rate !== null ? formatBps(rate) : 'a lower'} service fee instead of your tier
          rate.
        </p>
        <Field label="Title" htmlFor="po-title">
          <Input
            id="po-title"
            value={title}
            maxLength={120}
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>
        <Field label="What you’ll do" htmlFor="po-details">
          <Textarea
            id="po-details"
            rows={3}
            value={details}
            maxLength={2000}
            onChange={(e) => setDetails(e.target.value)}
            className="min-h-24"
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Price" htmlFor="po-price">
            <div className="flex overflow-hidden rounded-xl border border-line">
              <span className="flex items-center border-e border-line bg-cream px-3 font-semibold text-navy-700">
                Rs
              </span>
              <input
                id="po-price"
                inputMode="numeric"
                value={price}
                onChange={(e) => setPrice(e.target.value.replace(/\D/g, '').slice(0, 7))}
                className="w-full px-3 py-2.5 text-navy-700 outline-none"
              />
            </div>
          </Field>
          <Field label="Date (optional)" htmlFor="po-date">
            <Input
              id="po-date"
              type="date"
              min={new Date().toISOString().slice(0, 10)}
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </Field>
        </div>
        {rs > 0 && rate !== null && (
          <p className="rounded-xl bg-success-50 p-3 text-sm text-success-700">
            You’ll receive {formatRs(rs * 100 - percentOf(rs * 100, rate))} after the{' '}
            {formatBps(rate)} repeat fee.
          </p>
        )}
        <Button
          size="lg"
          className="w-full"
          disabled={
            title.trim().length < 5 || details.trim().length < 10 || rs < 100 || send.isPending
          }
        >
          {send.isPending && <Spinner />} <Send className="size-4" aria-hidden /> Send private offer
        </Button>
      </form>
    </Dialog>
  );
}

function DeclineRebook({ id }: { id: string }) {
  const qc = useQueryClient();
  const decline = useMutation({
    mutationFn: () => api(`/rebookings/${id}/decline`, { method: 'POST' }),
    onSuccess: async () => {
      toast.success('Declined');
      await qc.invalidateQueries({ queryKey: ['contacts'] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Button size="sm" variant="ghost" disabled={decline.isPending} onClick={() => decline.mutate()}>
      Decline
    </Button>
  );
}

/** S24 · Past customers (rebooking). */
export function PastCustomers() {
  const q = useContacts();
  const [open, setOpen] = useState<Contact | null>(null);
  const list = q.data?.pastCustomers ?? [];
  return (
    <Card className="mt-5">
      <div className="flex items-center gap-2 text-navy-700">
        <Repeat className="size-5 text-brand-600" aria-hidden />
        <h2 className="font-semibold">Past customers</h2>
      </div>
      {q.isLoading && <Spinner className="mt-3" />}
      {!q.isLoading && list.length === 0 && (
        <p className="mt-2 text-sm text-muted">
          Customers you finish a task for appear here, so you can offer them work again.
        </p>
      )}
      <ul className="mt-2 divide-y divide-line">
        {list.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-3 py-3">
            <Avatar src={c.avatarUrl} name={c.displayName} size={40} />
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-navy-700">{c.displayName}</p>
              <p className="truncate text-xs text-muted">
                {c.completedTasks} {c.completedTasks === 1 ? 'task' : 'tasks'} together
                {c.lastTaskTitle ? ` · last: ${c.lastTaskTitle}` : ''}
              </p>
            </div>
            {c.pendingRebookId && (
              <span className="rounded-full bg-brand-100 px-2.5 py-0.5 text-xs font-semibold text-brand-800">
                Wants to book you again
              </span>
            )}
            <Button size="sm" onClick={() => setOpen(c)}>
              Send an offer
            </Button>
            {c.pendingRebookId && <DeclineRebook id={c.pendingRebookId} />}
          </li>
        ))}
      </ul>
      {open && (
        <PrivateOfferDialog
          customer={open}
          rebookingId={open.pendingRebookId}
          onClose={() => setOpen(null)}
        />
      )}
    </Card>
  );
}

/** S05 · "Book again" for a Customer who has finished a task with this Tasker. */
export function BookAgain({ taskerId, name }: { taskerId: string; name: string }) {
  const { status, user } = useAuth();
  const qc = useQueryClient();
  const q = useContacts(status === 'authed' && user?.id !== taskerId);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const ask = useMutation({
    mutationFn: () =>
      api('/rebookings', { method: 'POST', body: { taskerId, note: note || null } }),
    onSuccess: async () => {
      toast.success(`Request sent. ${name} has 24 hours to send you a private offer.`);
      await qc.invalidateQueries({ queryKey: ['contacts'] });
      setOpen(false);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const contact = q.data?.pastTaskers.find((t) => t.id === taskerId);
  if (!contact) return null;
  if (contact.pendingRebookId)
    return (
      <span className={cn(buttonVariants({ variant: 'outline' }), 'pointer-events-none')}>
        <Repeat className="size-4" aria-hidden /> Rebook requested
      </span>
    );
  return (
    <>
      <Button variant="navy" onClick={() => setOpen(true)}>
        <Repeat className="size-4" aria-hidden /> Book again
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={`Book ${name} again`}>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            ask.mutate();
          }}
        >
          <p className="text-sm text-muted">
            You’ve done {contact.completedTasks} {contact.completedTasks === 1 ? 'task' : 'tasks'}{' '}
            together. {name} replies with a private offer; repeat bookings have a lower connection
            fee.
          </p>
          <Field label="What do you need?" htmlFor="rb-note">
            <Textarea
              id="rb-note"
              rows={3}
              value={note}
              maxLength={500}
              onChange={(e) => setNote(e.target.value)}
              className="min-h-24"
            />
          </Field>
          <Button size="lg" className="w-full" disabled={ask.isPending}>
            {ask.isPending && <Spinner />} Send request
          </Button>
        </form>
      </Dialog>
    </>
  );
}

/** S27 message cards for private offers and rebook requests. */
export function ChatCard({
  kind,
  payload,
  mine,
  senderId,
  senderName,
}: {
  kind: string;
  payload: unknown;
  mine: boolean;
  senderId: string | null;
  senderName: string;
}) {
  const [offer, setOffer] = useState(false);
  const p = (payload ?? {}) as Record<string, unknown>;
  if (kind === 'private_offer') {
    return (
      <div className="w-full max-w-sm rounded-2xl border border-brand-200 bg-white p-4 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">
          Private offer
        </p>
        <p className="mt-1 font-semibold text-navy-700">{String(p.title ?? '')}</p>
        <p className="mt-1 line-clamp-3 text-sm text-muted">{String(p.details ?? '')}</p>
        <p className="mt-2 text-2xl font-bold text-navy-700">{formatRs(Number(p.price ?? 0))}</p>
        {p.dueDate ? <p className="text-xs text-muted">On {String(p.dueDate)}</p> : null}
        {mine ? (
          <p className="mt-2 text-xs text-muted">Waiting for them to accept and pay.</p>
        ) : (
          <Link
            href={`/tasks/${String(p.taskId)}/accept/${String(p.offerId)}`}
            className={cn(buttonVariants({ size: 'sm' }), 'mt-3 w-full')}
          >
            Review &amp; accept
          </Link>
        )}
      </div>
    );
  }
  // rebook_request
  return (
    <div className="w-full max-w-sm rounded-2xl border border-navy-100 bg-navy-50 p-4">
      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-navy-700">
        <Repeat className="size-3.5" aria-hidden /> Rebooking request
      </p>
      <p className="mt-1 text-sm text-navy-700">{String(p.note ?? 'Can you do another job?')}</p>
      {!mine && senderId && (
        <>
          <Button size="sm" className="mt-3 w-full" onClick={() => setOffer(true)}>
            Send a private offer
          </Button>
          {offer && (
            <PrivateOfferDialog
              customer={{ id: senderId, displayName: senderName }}
              rebookingId={typeof p.rebookingId === 'string' ? p.rebookingId : null}
              onClose={() => setOffer(false)}
            />
          )}
        </>
      )}
    </div>
  );
}
