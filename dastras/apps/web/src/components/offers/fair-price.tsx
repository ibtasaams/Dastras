'use client';

import { useQuery } from '@tanstack/react-query';
import { Scale } from 'lucide-react';
import { formatRs, type PriceSuggestion, type TaskDetail } from '@dastras/shared';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';

/** §19.9 price band for this task's category + city (market percentiles, or the category band). */
export function usePriceBand(task: TaskDetail) {
  return useQuery({
    queryKey: ['price-band', task.category?.id, task.city],
    queryFn: () =>
      api<PriceSuggestion>(
        `/categories/${task.category!.id}/price-suggestion${task.city ? `?city=${encodeURIComponent(task.city)}` : ''}`,
      ),
    enabled: !!task.category,
    staleTime: 10 * 60_000,
  });
}

type Verdict = { label: string; tone: 'low' | 'fair' | 'high'; note: string };

export function verdictFor(amount: number, band: PriceSuggestion): Verdict {
  if (amount < band.low * 0.9)
    return {
      label: 'Below usual price',
      tone: 'low',
      note: 'Cheaper than most jobs like this. Check what’s included.',
    };
  if (amount > band.high * 1.1)
    return {
      label: 'Above usual price',
      tone: 'high',
      note: 'Higher than most jobs like this. Ask what makes it worth it.',
    };
  return { label: 'Fair price', tone: 'fair', note: 'In line with similar jobs.' };
}

/**
 * Fair Price Meter: where an amount sits against what similar tasks really cost.
 * `amount` in paisa. Compact = a chip for offer cards; full = a bar for the offer sheet.
 */
export function FairPrice({
  amount,
  band,
  compact,
}: {
  amount: number;
  band: PriceSuggestion;
  compact?: boolean;
}) {
  const v = verdictFor(amount, band);
  const tones = {
    low: 'bg-brand-100 text-brand-800',
    fair: 'bg-success-50 text-success-700',
    high: 'bg-danger-50 text-danger-700',
  };
  if (compact) {
    return (
      <span
        className={cn(
          'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold',
          tones[v.tone],
        )}
        title={`Usual: ${formatRs(band.low)}–${formatRs(band.high)} (${band.source === 'market' ? `${band.sampleSize} real jobs` : 'category guide'})`}
      >
        <Scale className="size-3" aria-hidden /> {v.label}
      </span>
    );
  }
  // Bar from 0.5×low to 1.5×high; the band is the middle zone.
  const min = band.low * 0.5;
  const max = band.high * 1.5;
  const pos = (x: number) => `${Math.min(100, Math.max(0, ((x - min) / (max - min)) * 100))}%`;
  return (
    <div
      className="space-y-2 rounded-xl border border-line bg-white p-3"
      aria-label="Fair price meter"
    >
      <div className="flex items-center justify-between text-sm">
        <span className="flex items-center gap-1.5 font-semibold text-navy-700">
          <Scale className="size-4 text-brand-600" aria-hidden /> Fair Price Meter
        </span>
        <span className={cn('rounded-full px-2 py-0.5 text-xs font-semibold', tones[v.tone])}>
          {v.label}
        </span>
      </div>
      <div className="relative h-2.5 rounded-full bg-brand-100">
        <div
          className="absolute inset-y-0 rounded-full bg-success-700/70"
          style={{ left: pos(band.low), right: `calc(100% - ${pos(band.high)})` }}
        />
        <div
          className="absolute -top-1 size-4.5 -translate-x-1/2 rounded-full border-2 border-white bg-navy-700 shadow"
          style={{ left: pos(amount) }}
          aria-hidden
        />
      </div>
      <p className="text-xs text-muted">
        Usual {formatRs(band.low)}–{formatRs(band.high)}, typical {formatRs(band.median)}
        {band.source === 'market'
          ? ` · from ${band.sampleSize} real jobs nearby`
          : ' · category guide (not enough local jobs yet)'}
        . {v.note}
      </p>
    </div>
  );
}
