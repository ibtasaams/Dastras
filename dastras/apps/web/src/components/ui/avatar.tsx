import { cn } from '@/lib/cn';

/** Photo or initial in the brand orange circle (teammate's provider-card style). */
export function Avatar({
  src,
  name,
  size = 48,
  className,
}: {
  src?: string | null;
  name?: string | null;
  size?: number;
  className?: string;
}) {
  const initial = (name?.trim()[0] ?? '?').toUpperCase();
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element -- user uploads from the API host
    <img
      src={src}
      alt={name ? `${name}'s photo` : ''}
      width={size}
      height={size}
      className={cn('shrink-0 rounded-full object-cover', className)}
      style={{ width: size, height: size }}
    />
  ) : (
    <span
      aria-hidden
      className={cn(
        'flex shrink-0 items-center justify-center rounded-full bg-brand-700 font-bold text-white',
        className,
      )}
      style={{ width: size, height: size, fontSize: size * 0.42 }}
    >
      {initial}
    </span>
  );
}
