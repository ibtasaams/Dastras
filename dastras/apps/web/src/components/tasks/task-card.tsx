import Link from 'next/link';
import { Calendar, Laptop, MapPin, MessageSquare } from 'lucide-react';
import type { TaskCard as Card } from '@dastras/shared';
import { STATUS_LABEL, STATUS_STYLE, formatRs, whenLabel } from '@/lib/format';
import { cn } from '@/lib/cn';
import { Avatar } from '@/components/ui/avatar';

export function StatusPill({ status }: { status: Card['status'] }) {
  return (
    <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-semibold', STATUS_STYLE[status])}>
      {STATUS_LABEL[status]}
    </span>
  );
}

/** Task card for S01 / S11 / S19. Shows the area only, never the address. */
export function TaskCard({ task, showStatus = true }: { task: Card; showStatus?: boolean }) {
  return (
    <Link
      href={`/tasks/${task.id}`}
      className="group flex flex-col gap-3 rounded-[var(--radius-card)] border border-line bg-white p-4 transition hover:-translate-y-0.5 hover:shadow-md"
    >
      <div className="flex items-start justify-between gap-3">
        <h3 className="line-clamp-2 font-semibold text-navy-700 group-hover:text-brand-600">
          {task.title}
        </h3>
        <span className="shrink-0 text-lg font-bold text-navy-700">{formatRs(task.budget)}</span>
      </div>
      <ul className="space-y-1 text-sm text-muted">
        <li className="flex items-center gap-1.5">
          {task.isOnline ? (
            <>
              <Laptop className="size-4" aria-hidden /> Remote / online
            </>
          ) : (
            <>
              <MapPin className="size-4" aria-hidden /> {task.areaText ?? 'Location set'}
              {task.distanceKm !== null && <span className="text-xs">· {task.distanceKm} km</span>}
            </>
          )}
        </li>
        <li className="flex items-center gap-1.5">
          <Calendar className="size-4" aria-hidden />{' '}
          {whenLabel(task.dateType, task.dueDate, task.timeOfDay)}
        </li>
      </ul>
      <div className="mt-auto flex items-center justify-between gap-2 border-t border-line pt-3">
        <span className="flex items-center gap-2 text-sm text-navy-700">
          <Avatar src={task.owner.avatarUrl} name={task.owner.displayName} size={26} />
          {task.owner.displayName}
        </span>
        <span className="flex items-center gap-2">
          {showStatus && <StatusPill status={task.status} />}
          <span className="inline-flex items-center gap-1 text-xs text-muted">
            <MessageSquare className="size-3.5" aria-hidden />
            {task.offersCount} {task.offersCount === 1 ? 'offer' : 'offers'}
          </span>
        </span>
      </div>
    </Link>
  );
}

export function TaskCardSkeleton() {
  return (
    <div className="h-40 animate-pulse rounded-[var(--radius-card)] border border-line bg-white p-4">
      <div className="h-4 w-2/3 rounded bg-line" />
      <div className="mt-3 h-3 w-1/2 rounded bg-line" />
      <div className="mt-2 h-3 w-1/3 rounded bg-line" />
    </div>
  );
}
