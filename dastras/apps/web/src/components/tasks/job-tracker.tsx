'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Bike, Check, MapPinCheck, Phone, Share2, ShieldAlert, Wrench } from 'lucide-react';
import type { TaskDetail } from '@dastras/shared';
import { api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { timeAgo } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Card, Spinner } from '@/components/ui/field';
import { Dialog } from '@/components/ui/dialog';

type Stage = 'on_the_way' | 'arrived' | 'started';
interface Progress {
  taskerName: string | null;
  updates: { stage: Stage; etaMinutes: number | null; at: string }[];
}

const STEPS: { stage: Stage; label: string; icon: typeof Bike; action: string }[] = [
  { stage: 'on_the_way', label: 'On the way', icon: Bike, action: 'I’m on my way' },
  { stage: 'arrived', label: 'Arrived', icon: MapPinCheck, action: 'I’ve arrived' },
  { stage: 'started', label: 'Job started', icon: Wrench, action: 'Start the job' },
];

/** Live job tracker (both sides) + safety tools (Customer). Updates arrive over the socket. */
export function JobTracker({ task }: { task: TaskDetail }) {
  const qc = useQueryClient();
  const isTasker = task.viewer.isAssignedTasker;
  const q = useQuery({
    queryKey: ['changes', task.id, 'progress'],
    queryFn: () => api<Progress>(`/tasks/${task.id}/progress`),
  });
  const [eta, setEta] = useState('20');
  const [sos, setSos] = useState(false);
  const [note, setNote] = useState('');
  const update = useMutation({
    mutationFn: (stage: Stage) =>
      api(`/tasks/${task.id}/progress`, {
        method: 'POST',
        body: { stage, etaMinutes: stage === 'on_the_way' ? Number(eta) : null },
      }),
    onSuccess: async () => {
      toast.success('The Customer has been told');
      await qc.invalidateQueries({ queryKey: ['changes', task.id] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const report = useMutation({
    mutationFn: () => api(`/tasks/${task.id}/safety`, { method: 'POST', body: { note } }),
    onSuccess: () => {
      toast.success('Our safety team has been alerted and will call you.');
      setSos(false);
      setNote('');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (task.status !== 'ASSIGNED') return null;
  if (!q.data) return <Spinner />;
  const done = new Set(q.data.updates.map((u) => u.stage));
  const last = q.data.updates.at(-1);
  const nextStep = STEPS.find((s) => !done.has(s.stage));
  const name = q.data.taskerName ?? 'Your Tasker';
  const shareText = encodeURIComponent(
    `Dastras job today: "${task.title}". Tasker: ${name}${
      last ? ` (${STEPS.find((s) => s.stage === last.stage)?.label.toLowerCase()})` : ''
    }. Payment is held safely by Dastras until the job is done.`,
  );

  return (
    <Card className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold text-navy-700">Live job tracker</h2>
        {last && <span className="text-xs text-muted">Updated {timeAgo(last.at)}</span>}
      </div>
      <ol className="grid grid-cols-3 gap-2">
        {STEPS.map((s) => {
          const u = q.data!.updates.findLast((x) => x.stage === s.stage);
          const isDone = !!u;
          return (
            <li
              key={s.stage}
              className={cn(
                'flex flex-col items-center gap-1 rounded-xl border p-3 text-center',
                isDone ? 'border-success-700/30 bg-success-50' : 'border-line',
              )}
            >
              <span
                className={cn(
                  'flex size-9 items-center justify-center rounded-full',
                  isDone ? 'bg-success-700 text-white' : 'bg-cream text-muted',
                )}
              >
                {isDone ? (
                  <Check className="size-4" aria-hidden />
                ) : (
                  <s.icon className="size-4" aria-hidden />
                )}
              </span>
              <span
                className={cn('text-xs font-semibold', isDone ? 'text-success-700' : 'text-muted')}
              >
                {s.label}
              </span>
              {u && (
                <span className="text-[11px] text-muted">
                  {new Date(u.at).toLocaleTimeString('en-PK', {
                    hour: 'numeric',
                    minute: '2-digit',
                  })}
                  {u.etaMinutes ? ` · ETA ${u.etaMinutes} min` : ''}
                </span>
              )}
            </li>
          );
        })}
      </ol>

      {isTasker && nextStep && (
        <div className="flex flex-wrap items-center gap-2">
          {nextStep.stage === 'on_the_way' && (
            <select
              aria-label="Arriving in"
              value={eta}
              onChange={(e) => setEta(e.target.value)}
              className="h-11 rounded-xl border border-line bg-white px-3 text-sm text-navy-700"
            >
              {[10, 20, 30, 45, 60, 90].map((m) => (
                <option key={m} value={m}>
                  Arriving in {m} min
                </option>
              ))}
            </select>
          )}
          <Button disabled={update.isPending} onClick={() => update.mutate(nextStep.stage)}>
            {update.isPending && <Spinner />} <nextStep.icon className="size-4" aria-hidden />{' '}
            {nextStep.action}
          </Button>
        </div>
      )}
      {isTasker && !nextStep && (
        <p className="text-sm text-muted">When you finish, tap “Request payment” below.</p>
      )}

      {!isTasker && (
        <div className="flex flex-wrap gap-2 border-t border-line pt-4">
          <a
            href={`https://wa.me/?text=${shareText}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-9 items-center gap-2 rounded-xl border border-navy-700 bg-white px-3 text-sm font-semibold text-navy-700 hover:bg-navy-50"
          >
            <Share2 className="size-4" aria-hidden /> Share with family
          </a>
          <Button
            size="sm"
            variant="ghost"
            className="text-danger-700"
            onClick={() => setSos(true)}
          >
            <ShieldAlert className="size-4" aria-hidden /> Safety help
          </Button>
        </div>
      )}
      <Dialog open={sos} onClose={() => setSos(false)} title="Safety help">
        <div className="space-y-4">
          <a
            href="tel:15"
            className="flex items-center justify-center gap-2 rounded-xl bg-danger-700 py-3 font-bold text-white"
          >
            <Phone className="size-5" aria-hidden /> In danger now? Call 15 (Police)
          </a>
          <p className="text-sm text-muted">
            Not an emergency but something feels wrong? Tell our safety team. They see it first and
            call you back.
          </p>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            aria-label="What happened?"
            placeholder="What happened?"
            className="w-full rounded-xl border border-line p-3 text-navy-700 outline-none focus:border-brand-600"
          />
          <Button
            className="w-full"
            variant="danger"
            disabled={note.trim().length < 3 || report.isPending}
            onClick={() => report.mutate()}
          >
            Send to the safety team
          </Button>
        </div>
      </Dialog>
    </Card>
  );
}
