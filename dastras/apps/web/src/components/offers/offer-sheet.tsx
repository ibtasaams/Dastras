'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, Info } from 'lucide-react';
import {
  OFFER_EXPIRY_HOURS,
  formatBps,
  formatRs,
  type OfferDTO,
  type OfferPreview,
  type TaskDetail,
} from '@dastras/shared';
import { api, ApiError, errorMessage } from '@/lib/api';
import { useDebounced } from '@/lib/use-debounced';
import { Button } from '@/components/ui/button';
import { Field, Spinner, Textarea, inputClass } from '@/components/ui/field';
import { FairPrice, usePriceBand } from './fair-price';
import { Dialog } from '@/components/ui/dialog';

const CONTACT_HINT = /(\d[\s.\-]?){7,}|@\w|https?:|www\.|whats\s?app|insta|facebook/i;
const EXPIRY_LABEL: Record<number, string> = {
  4: '4 hours',
  12: '12 hours',
  24: '1 day',
  72: '3 days',
  168: '7 days',
};

/** S21 · Make / update offer. */
export function OfferSheet({
  open,
  onClose,
  task,
  mine,
}: {
  open: boolean;
  onClose: () => void;
  task: TaskDetail;
  mine: OfferDTO | null;
}) {
  const band = usePriceBand(task);
  const qc = useQueryClient();
  const [amount, setAmount] = useState(
    mine ? String(mine.amount / 100) : String(task.budget / 100),
  );
  const [message, setMessage] = useState(mine?.message ?? '');
  const [expiry, setExpiry] = useState<string>('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const debounced = useDebounced(amount);
  const n = Number(debounced);
  const valid = Number.isInteger(n) && n >= 100;

  const preview = useQuery({
    queryKey: ['offer-preview', task.id, n],
    queryFn: () => api<OfferPreview>(`/offers/preview?taskId=${task.id}&amount=${n}`),
    enabled: open && valid,
    placeholderData: (prev) => prev,
  });

  const save = useMutation({
    mutationFn: async () => {
      const body = {
        amount: Number(amount),
        message: message.trim(),
        // Updating with no choice keeps the current expiry; a new offer with no choice never expires.
        ...(expiry ? { expiresInHours: Number(expiry) } : mine ? {} : { expiresInHours: null }),
      };
      if (mine) await api(`/offers/${mine.id}`, { method: 'PATCH', body });
      else await api(`/tasks/${task.id}/offers`, { method: 'POST', body });
    },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['offers', task.id] }),
        qc.invalidateQueries({ queryKey: ['task', task.id] }),
      ]);
      toast.success(mine ? 'Offer updated' : 'Offer sent. The Customer has been notified.');
      onClose();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'LOWBALL') setErrors({ amount: e.message });
      else if (e instanceof ApiError && e.code === 'VALIDATION_FAILED')
        setErrors({ form: 'Please check the amount and message.' });
      else setErrors({ form: errorMessage(e) });
    },
  });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const a = Number(amount);
    if (!Number.isInteger(a) || a < 100)
      errs.amount = 'Enter the total price in whole rupees (at least Rs 100).';
    if (!message.trim()) errs.message = 'Tell the Customer why you’re a good fit.';
    setErrors(errs);
    if (!Object.keys(errs).length) save.mutate();
  }

  const p = preview.data;
  return (
    <Dialog open={open} onClose={onClose} title={mine ? 'Update your offer' : 'Make an offer'}>
      <form onSubmit={submit} className="space-y-5" noValidate>
        <Field label="Your total price for the job" htmlFor="offer-amount" error={errors.amount}>
          <div className="flex overflow-hidden rounded-xl border border-line bg-white focus-within:border-brand-600 focus-within:ring-2 focus-within:ring-brand-100">
            <span className="flex items-center border-e border-line bg-cream px-3 font-semibold text-navy-700">
              Rs
            </span>
            <input
              id="offer-amount"
              inputMode="numeric"
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value.replace(/\D/g, '').slice(0, 8));
                setErrors((x) => ({ ...x, amount: '' }));
              }}
              className="w-full px-3 py-3 text-2xl font-bold text-navy-700 outline-none"
              aria-describedby="you-receive"
            />
          </div>
        </Field>

        {band.data && valid && <FairPrice amount={Number(amount) * 100} band={band.data} />}

        <div
          id="you-receive"
          className="rounded-xl bg-success-50 p-4 text-sm text-success-700"
          aria-live="polite"
        >
          {valid && p ? (
            <>
              <p className="text-base">
                You’ll receive <strong className="text-lg">{formatRs(p.youReceive)}</strong>
              </p>
              <p className="mt-0.5">
                Service fee {formatRs(p.serviceFee)} ({formatBps(p.serviceRateBps)}
                {p.isRepeat ? ', repeat customer rate' : ` · ${p.tier} tier`})
              </p>
              {p.tier !== p.currentTier && !p.isRepeat && (
                <p className="mt-1 flex gap-1.5 text-xs">
                  <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden /> Winning this task moves
                  you up to {p.tier}, so you get its lower fee.
                </p>
              )}
            </>
          ) : (
            <p>Enter a price to see what you’ll receive.</p>
          )}
        </div>
        <p className="text-xs text-muted">
          Offer one total price for the whole job, including your time. Materials can be added later
          with receipts.
        </p>

        <Field
          label="Message to the Customer"
          htmlFor="offer-message"
          error={errors.message}
          hint={`${message.length}/1500`}
        >
          <Textarea
            id="offer-message"
            rows={4}
            maxLength={1500}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Your experience with this kind of job, when you can come, what you’ll bring."
          />
        </Field>
        {CONTACT_HINT.test(message) && (
          <p
            className="flex gap-2 rounded-xl bg-brand-50 px-3 py-2 text-sm text-brand-800"
            role="status"
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            Phone numbers, emails and links will be hidden. You can share them in private messages
            once you’re assigned.
          </p>
        )}

        <Field label="Offer expires (optional)" htmlFor="offer-expiry">
          <select
            id="offer-expiry"
            className={inputClass}
            value={expiry}
            onChange={(e) => setExpiry(e.target.value)}
          >
            <option value="">{mine?.expiresAt ? 'Keep current expiry' : 'Doesn’t expire'}</option>
            {OFFER_EXPIRY_HOURS.map((h) => (
              <option key={h} value={h}>
                In {EXPIRY_LABEL[h]}
              </option>
            ))}
          </select>
        </Field>

        {errors.form && (
          <p className="text-sm text-danger-700" role="alert">
            {errors.form}
          </p>
        )}
        <Button type="submit" size="lg" className="w-full" disabled={save.isPending}>
          {save.isPending && <Spinner />} {mine ? 'Update offer' : 'Submit offer'}
        </Button>
      </form>
    </Dialog>
  );
}
