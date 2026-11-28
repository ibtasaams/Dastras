'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatBps, formatRs } from '@dastras/shared';
import { api } from '@/lib/api';
import { Card, Spinner } from '@/components/ui/field';

interface Analytics {
  days: { day: string; gmv: number; revenue: number; posted: number; assigned: number }[];
  totals: { gmv: number; revenue: number; takeRateBps: number; posted: number; assigned: number };
  topCategories: { name: string; n: number }[];
}

const BRAND = 'var(--color-brand-600)';
const NAVY = 'var(--color-navy-700)';
const shortDay = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('en-PK', { day: 'numeric', month: 'short' });

/** One-series daily bar chart: rounded data-ends, 2px gaps, hover tooltip, table for a11y. */
function DailyBars({
  title,
  data,
  color,
  format,
}: {
  title: string;
  data: { day: string; value: number }[];
  color: string;
  format: (n: number) => string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 600;
  const H = 180;
  const pad = { l: 8, r: 8, t: 12, b: 22 };
  const max = Math.max(1, ...data.map((d) => d.value));
  const slot = (W - pad.l - pad.r) / data.length;
  const bw = Math.max(4, slot - 2);
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
  const h = hover !== null ? data[hover] : null;
  return (
    <Card className="space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-semibold text-navy-700">{title}</h3>
        <span className="text-xs text-muted" aria-live="polite">
          {h ? `${shortDay(h.day)}: ${format(h.value)}` : `Peak ${format(max)}`}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-44 w-full"
        role="img"
        aria-label={`${title}, last 30 days`}
      >
        <line x1={pad.l} x2={W - pad.r} y1={H - pad.b} y2={H - pad.b} stroke="var(--color-line)" />
        {data.map((d, i) => {
          const x = pad.l + i * slot + 1;
          const top = y(d.value);
          const height = H - pad.b - top;
          return (
            <g key={d.day} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              {/* hit target taller than the mark */}
              <rect
                x={x - 1}
                y={pad.t}
                width={slot}
                height={H - pad.t - pad.b}
                fill="transparent"
              />
              {d.value > 0 && (
                <path
                  d={`M${x},${H - pad.b} V${top + Math.min(4, height)} q0,-4 4,-4 h${bw - 8} q4,0 4,4 V${H - pad.b} Z`}
                  fill={color}
                  opacity={hover === null || hover === i ? 1 : 0.45}
                />
              )}
            </g>
          );
        })}
        {[0, Math.floor(data.length / 2), data.length - 1].map((i) => (
          <text
            key={i}
            x={pad.l + i * slot + slot / 2}
            y={H - 6}
            textAnchor="middle"
            className="fill-current text-[10px] text-muted"
          >
            {shortDay(data[i]!.day)}
          </text>
        ))}
      </svg>
      <table className="sr-only">
        <caption>{title}</caption>
        <tbody>
          {data.map((d) => (
            <tr key={d.day}>
              <th>{d.day}</th>
              <td>{format(d.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <Card>
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 text-2xl font-bold text-navy-700">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-muted">{sub}</p>}
    </Card>
  );
}

/** A01 · Business analytics (30 days). */
export function AdminAnalytics() {
  const q = useQuery({
    queryKey: ['admin-analytics'],
    queryFn: () => api<Analytics>('/admin/analytics'),
  });
  if (!q.data) return <Spinner />;
  const { days, totals, topCategories } = q.data;
  const maxCat = Math.max(1, ...topCategories.map((c) => c.n));
  return (
    <section className="space-y-4" aria-label="Analytics">
      <h2 className="text-lg font-bold text-navy-700">Last 30 days</h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Paid into Protected Payments"
          value={formatRs(totals.gmv)}
          sub="Task prices + increases"
        />
        <Stat
          label="Dastras revenue"
          value={formatRs(totals.revenue)}
          sub="Service + connection + cancellation fees"
        />
        <Stat
          label="Take rate"
          value={formatBps(totals.takeRateBps)}
          sub="Revenue ÷ money paid in"
        />
        <Stat
          label="Tasks posted → assigned"
          value={`${totals.posted} → ${totals.assigned}`}
          sub={
            totals.posted
              ? `${Math.round((totals.assigned / totals.posted) * 100)}% fill rate`
              : undefined
          }
        />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <DailyBars
          title="Money paid in per day"
          data={days.map((d) => ({ day: d.day, value: d.gmv }))}
          color={BRAND}
          format={formatRs}
        />
        <DailyBars
          title="Tasks posted per day"
          data={days.map((d) => ({ day: d.day, value: d.posted }))}
          color={NAVY}
          format={(n) => `${n} tasks`}
        />
      </div>
      <Card className="space-y-3">
        <h3 className="font-semibold text-navy-700">Top categories (tasks posted)</h3>
        <ul className="space-y-2">
          {topCategories.map((c) => (
            <li key={c.name} className="grid grid-cols-[130px_1fr_40px] items-center gap-3 text-sm">
              <span className="truncate text-navy-700">{c.name}</span>
              <span className="h-3 rounded-e bg-cream">
                <span
                  className="block h-3 rounded-e"
                  style={{ width: `${(c.n / maxCat) * 100}%`, background: NAVY }}
                  title={`${c.name}: ${c.n}`}
                />
              </span>
              <span className="text-end font-semibold text-navy-700">{c.n}</span>
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
}
