import { Star } from 'lucide-react';
import { cn } from '@/lib/cn';

export function Stars({
  value,
  size = 16,
  className,
}: {
  value: number;
  size?: number;
  className?: string;
}) {
  return (
    <span
      className={cn('inline-flex', className)}
      aria-label={`${value.toFixed(1)} out of 5 stars`}
      role="img"
    >
      {[1, 2, 3, 4, 5].map((i) => (
        <Star
          key={i}
          aria-hidden
          style={{ width: size, height: size }}
          className={i <= Math.round(value) ? 'fill-brand-500 text-brand-500' : 'text-line'}
        />
      ))}
    </span>
  );
}

export function RatingLine({ rating, count }: { rating: number | null; count: number }) {
  if (!rating || !count) return <span className="text-sm text-muted">No reviews yet</span>;
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-navy-700">
      <Stars value={rating} />
      <strong>{rating.toFixed(1)}</strong>
      <span className="text-muted">({count})</span>
    </span>
  );
}
