'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { BadgeCheck, Check, MapPin, Send, Star } from 'lucide-react';
import type { TaskDetail } from '@dastras/shared';
import { api, errorMessage } from '@/lib/api';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card, Spinner } from '@/components/ui/field';

interface Recommended {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  areaText: string | null;
  distanceKm: number | null;
  rating: number | null;
  ratingCount: number;
  tasksCompleted: number;
  idVerified: boolean;
  bio: string | null;
  invited: boolean;
}

/** S12 · "Invite Taskers": skilled Taskers nearby. The task stays public. */
export function InviteTaskers({ task }: { task: TaskDetail }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['recommended', task.id],
    queryFn: () => api<Recommended[]>(`/tasks/${task.id}/recommended-taskers`),
  });
  const invite = useMutation({
    mutationFn: (taskerId: string) =>
      api(`/tasks/${task.id}/invites`, { method: 'POST', body: { taskerId } }),
    onSuccess: async () => {
      toast.success('Invite sent. They’ll get a notification to make an offer.');
      await qc.invalidateQueries({ queryKey: ['recommended', task.id] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (q.isLoading) return <Spinner />;
  if (!q.data?.length) return null;
  return (
    <Card className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-navy-700">Invite Taskers</h2>
        <p className="text-sm text-muted">
          Skilled Taskers near this task. Inviting asks them to make an offer; anyone can still
          offer.
        </p>
      </div>
      <ul className="divide-y divide-line">
        {q.data.map((t) => (
          <li key={t.id} className="flex items-center gap-3 py-3">
            <Avatar src={t.avatarUrl} name={t.displayName} size={44} />
            <div className="min-w-0 flex-1">
              <Link
                href={`/u/${t.id}`}
                className="flex items-center gap-1 font-semibold text-navy-700 hover:underline"
              >
                {t.displayName}
                {t.idVerified && (
                  <BadgeCheck className="size-4 text-success-700" aria-label="ID verified" />
                )}
              </Link>
              <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted">
                {t.rating !== null ? (
                  <span className="flex items-center gap-0.5">
                    <Star className="size-3 fill-brand-500 text-brand-500" aria-hidden />
                    {t.rating} ({t.ratingCount})
                  </span>
                ) : (
                  <span>New Tasker</span>
                )}
                <span>{t.tasksCompleted} jobs</span>
                {t.distanceKm !== null && (
                  <span className="flex items-center gap-0.5">
                    <MapPin className="size-3" aria-hidden />
                    {t.distanceKm} km
                  </span>
                )}
              </p>
            </div>
            {t.invited ? (
              <span className="flex items-center gap-1 text-sm font-semibold text-success-700">
                <Check className="size-4" aria-hidden /> Invited
              </span>
            ) : (
              <Button
                size="sm"
                variant="outline"
                disabled={invite.isPending}
                onClick={() => invite.mutate(t.id)}
              >
                <Send className="size-3.5" aria-hidden /> Invite
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
