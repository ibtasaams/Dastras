import type { TaskStatus } from '@dastras/shared';

export { formatRs } from '@dastras/shared';

const TIME_LABEL: Record<string, string> = {
  morning: 'Morning',
  midday: 'Midday',
  afternoon: 'Afternoon',
  evening: 'Evening',
};

function day(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  return d.toLocaleDateString('en-PK', { weekday: 'short', day: 'numeric', month: 'short' });
}

/** "On Sat 28 Nov · Morning", "Before Mon 30 Nov", "Flexible". */
export function whenLabel(
  dateType: string,
  dueDate: string | null,
  timeOfDay?: string | null,
): string {
  const time = timeOfDay ? ` · ${TIME_LABEL[timeOfDay] ?? timeOfDay}` : '';
  if (dateType === 'flexible' || !dueDate) return `Flexible${time}`;
  return `${dateType === 'on' ? 'On' : 'Before'} ${day(dueDate)}${time}`;
}

export function timeAgo(iso: string | null): string {
  if (!iso) return '';
  const mins = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 60) return `${mins} min ago`;
  if (mins < 60 * 24) return `${Math.round(mins / 60)} h ago`;
  return `${Math.round(mins / 1440)} d ago`;
}

export const STATUS_LABEL: Record<TaskStatus, string> = {
  DRAFT: 'Draft',
  OPEN: 'Open',
  ASSIGNED: 'Assigned',
  COMPLETED: 'Payment requested',
  CLOSED: 'Completed',
  CANCELLED: 'Cancelled',
  EXPIRED: 'Expired',
  DISPUTED: 'In dispute',
};

export const STATUS_STYLE: Record<TaskStatus, string> = {
  DRAFT: 'bg-navy-50 text-navy-700',
  OPEN: 'bg-success-50 text-success-700',
  ASSIGNED: 'bg-brand-100 text-brand-800',
  COMPLETED: 'bg-brand-100 text-brand-800',
  CLOSED: 'bg-navy-100 text-navy-800',
  CANCELLED: 'bg-danger-50 text-danger-700',
  EXPIRED: 'bg-navy-50 text-muted',
  DISPUTED: 'bg-danger-50 text-danger-700',
};
