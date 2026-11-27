'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Trash2 } from 'lucide-react';
import type { QuestionDTO, TaskDetail } from '@dastras/shared';
import { api, errorMessage } from '@/lib/api';
import { useAuth, useViewer } from '@/lib/auth';
import { timeAgo } from '@/lib/format';
import { Avatar } from '@/components/ui/avatar';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, Spinner, Textarea } from '@/components/ui/field';

/** S12 / S20 public questions. Contact details are hidden by the server (§19.8). */
export function QuestionsSection({ task }: { task: TaskDetail }) {
  const qc = useQueryClient();
  const pathname = usePathname();
  const { status, user } = useAuth();
  const { ready, viewerKey } = useViewer();
  const key = ['questions', task.id, viewerKey];
  const list = useQuery({
    queryKey: key,
    queryFn: () => api<QuestionDTO[]>(`/tasks/${task.id}/questions`),
    enabled: ready,
  });
  const [body, setBody] = useState('');

  const onPosted = (res: { questions: QuestionDTO[]; hidden: boolean }) => {
    qc.setQueryData(key, res.questions);
    if (res.hidden)
      toast.info('Contact details were hidden. Share them in private messages after assignment.');
  };

  const ask = useMutation({
    mutationFn: () =>
      api<{ questions: QuestionDTO[]; hidden: boolean }>(`/tasks/${task.id}/questions`, {
        method: 'POST',
        body: { body },
      }),
    onSuccess: (res) => {
      setBody('');
      onPosted(res);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const remove = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: string }) =>
      api(`/questions/${id}`, { method: 'DELETE', body: reason ? { reason } : undefined }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
    onError: (e) => toast.error(errorMessage(e)),
  });

  const open = task.status === 'OPEN';
  const canAsk = open && !task.viewer.isOwner;
  const items = list.data ?? [];

  return (
    <Card>
      <h2 className="text-lg font-bold text-navy-700">Questions ({items.length})</h2>
      <p className="text-sm text-muted">
        Questions are public. Don’t share phone numbers or addresses here.
      </p>

      {canAsk &&
        (status === 'authed' ? (
          <form
            className="mt-4 space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (body.trim()) ask.mutate();
            }}
          >
            <Textarea
              rows={2}
              value={body}
              maxLength={1500}
              onChange={(e) => setBody(e.target.value)}
              placeholder={`Ask ${task.owner.displayName.split(' ')[0]} a question`}
              aria-label="Your question"
            />
            <Button type="submit" size="sm" disabled={ask.isPending || !body.trim()}>
              {ask.isPending && <Spinner />} Ask question
            </Button>
          </form>
        ) : (
          <Link
            href={`/login?next=${encodeURIComponent(pathname)}`}
            className={buttonVariants({ variant: 'outline', size: 'sm', className: 'mt-4' })}
          >
            Log in to ask a question
          </Link>
        ))}

      <div className="mt-4 divide-y divide-line">
        {list.isLoading && <Spinner />}
        {!list.isLoading && items.length === 0 && (
          <p className="py-4 text-sm text-muted">No questions yet.</p>
        )}
        {items.map((q) => (
          <QuestionItem
            key={q.id}
            q={q}
            task={task}
            canReply={open && !!user && (user.id === task.owner.id || user.id === q.author.id)}
            onPosted={onPosted}
            onDelete={(id) => {
              if (user?.id === q.author.id) return remove.mutate({ id });
              // Staff removing someone else's question: the reason goes to the audit log.
              const reason = window.prompt('Reason for removing this question (audit log):');
              if (reason && reason.trim().length >= 3) remove.mutate({ id, reason: reason.trim() });
            }}
          />
        ))}
      </div>
    </Card>
  );
}

function QuestionItem({
  q,
  task,
  canReply,
  onPosted,
  onDelete,
}: {
  q: QuestionDTO;
  task: TaskDetail;
  canReply: boolean;
  onPosted: (r: { questions: QuestionDTO[]; hidden: boolean }) => void;
  onDelete: (id: string) => void;
}) {
  const [replying, setReplying] = useState(false);
  const [body, setBody] = useState('');
  const reply = useMutation({
    mutationFn: () =>
      api<{ questions: QuestionDTO[]; hidden: boolean }>(`/questions/${q.id}/replies`, {
        method: 'POST',
        body: { body },
      }),
    onSuccess: (res) => {
      setBody('');
      setReplying(false);
      onPosted(res);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <article className="py-4">
      <Message m={q} onDelete={onDelete} />
      <div className="ms-11 mt-2 space-y-3 border-s-2 border-line ps-3">
        {q.replies.map((r) => (
          <Message
            key={r.id}
            m={r}
            onDelete={onDelete}
            ownerLabel={r.author.id === task.owner.id}
          />
        ))}
        {canReply &&
          (replying ? (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (body.trim()) reply.mutate();
              }}
            >
              <Textarea
                rows={2}
                value={body}
                maxLength={1500}
                onChange={(e) => setBody(e.target.value)}
                aria-label="Your reply"
                autoFocus
              />
              <div className="flex gap-2">
                <Button size="sm" type="submit" disabled={reply.isPending || !body.trim()}>
                  Reply
                </Button>
                <Button size="sm" variant="ghost" type="button" onClick={() => setReplying(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setReplying(true)}
              className="text-sm font-semibold text-brand-600"
            >
              Reply
            </button>
          ))}
      </div>
    </article>
  );
}

function Message({
  m,
  onDelete,
  ownerLabel,
}: {
  m: QuestionDTO;
  onDelete: (id: string) => void;
  ownerLabel?: boolean;
}) {
  return (
    <div className="flex gap-3">
      <Avatar src={m.author.avatarUrl} name={m.author.displayName} size={32} />
      <div className="min-w-0 flex-1">
        <p className="text-sm">
          <Link href={`/u/${m.author.id}`} className="font-semibold text-navy-700 hover:underline">
            {m.author.displayName}
          </Link>
          {ownerLabel && (
            <span className="ms-2 rounded bg-brand-100 px-1.5 py-0.5 text-[11px] font-semibold text-brand-800">
              Poster
            </span>
          )}
          <span className="ms-2 text-xs text-muted">{timeAgo(m.createdAt)}</span>
        </p>
        <p className="mt-0.5 whitespace-pre-line text-sm text-navy-700">{m.body}</p>
      </div>
      {m.canDelete && (
        <button
          type="button"
          aria-label="Delete"
          onClick={() => onDelete(m.id)}
          className="self-start rounded p-1 text-muted hover:text-danger-700"
        >
          <Trash2 className="size-4" />
        </button>
      )}
    </div>
  );
}
