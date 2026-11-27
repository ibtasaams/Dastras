'use client';

import Link from 'next/link';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft, Camera, CheckCheck, Flag, Info, Send } from 'lucide-react';
import { api, ApiError, errorMessage, uploadImage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useRoom } from '@/lib/socket';
import { compressImage } from '@/lib/image';
import { STATUS_LABEL, timeAgo } from '@/lib/format';
import { cn } from '@/lib/cn';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card, PageShell, Spinner } from '@/components/ui/field';
import { RequireAuth } from '@/components/auth/require-auth';
import { ChatCard } from '@/components/rebooking/rebooking';
import type { TaskStatus } from '@dastras/shared';

interface ConversationDTO {
  id: string;
  other: { id: string; displayName: string; avatarUrl: string | null };
  lastMessage: { body: string; kind: string; senderId: string | null; createdAt: string } | null;
  unread: number;
  task: { id: string; title: string; status: TaskStatus } | null;
}
interface MessageDTO {
  id: string;
  conversationId: string;
  senderId: string | null;
  kind: string;
  body: string;
  attachments: string[];
  taskId: string | null;
  payload?: unknown;
  readAt: string | null;
  createdAt: string;
  pending?: boolean;
}

/** S27 · Messages. */
export default function MessagesPage() {
  return (
    <RequireAuth>
      <Suspense>
        <Messages />
      </Suspense>
    </RequireAuth>
  );
}

function Messages() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const active = params.get('c');
  const withUser = params.get('with');

  // ?with=<userId> (from S15/S23 "Message" buttons) → resolve the pair's conversation.
  const resolve = useQuery({
    queryKey: ['conversation-with', withUser],
    queryFn: () => api<{ id: string }>(`/conversations/with/${withUser}`),
    enabled: !!withUser && !active,
  });
  useEffect(() => {
    if (resolve.data) router.replace(`${pathname}?c=${resolve.data.id}`);
  }, [resolve.data, pathname, router]);

  const list = useQuery({
    queryKey: ['conversations'],
    queryFn: () => api<ConversationDTO[]>('/conversations'),
  });
  const current = list.data?.find((c) => c.id === active) ?? null;

  return (
    <PageShell>
      <h1 className="text-2xl font-bold text-navy-700">Messages</h1>
      {resolve.error instanceof ApiError && (
        <p className="mt-3 text-sm text-muted">{resolve.error.message}</p>
      )}
      <div className="mt-5 grid h-[70vh] overflow-hidden rounded-[var(--radius-card)] border border-line bg-white md:grid-cols-[320px_1fr]">
        <aside
          className={cn('overflow-y-auto border-e border-line', active && 'hidden md:block')}
          aria-label="Conversations"
        >
          {list.isLoading && <Spinner className="m-4" />}
          {list.data?.length === 0 && (
            <p className="p-6 text-sm text-muted">
              No messages yet. A private chat opens when you assign a Tasker or get assigned.
            </p>
          )}
          {list.data?.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => router.replace(`${pathname}?c=${c.id}`)}
              className={cn(
                'flex w-full gap-3 border-b border-line p-4 text-start hover:bg-cream',
                c.id === active && 'bg-brand-50',
              )}
            >
              <Avatar src={c.other.avatarUrl} name={c.other.displayName} size={44} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate font-semibold text-navy-700">
                    {c.other.displayName}
                  </span>
                  {c.lastMessage && (
                    <span className="shrink-0 text-xs text-muted">
                      {timeAgo(c.lastMessage.createdAt)}
                    </span>
                  )}
                </span>
                {c.task && (
                  <span className="block truncate text-xs text-brand-700">{c.task.title}</span>
                )}
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm text-muted">
                    {c.lastMessage?.body || 'Photo'}
                  </span>
                  {c.unread > 0 && (
                    <span className="rounded-full bg-brand-600 px-2 text-xs font-bold text-white">
                      {c.unread}
                    </span>
                  )}
                </span>
              </span>
            </button>
          ))}
        </aside>
        <section className={cn('flex min-h-0 flex-col', !active && 'hidden md:flex')}>
          {current ? (
            <Thread conversation={current} onBack={() => router.replace(pathname)} />
          ) : (
            <div className="m-auto p-6 text-center text-sm text-muted">Pick a conversation.</div>
          )}
        </section>
      </div>
    </PageShell>
  );
}

function Thread({ conversation, onBack }: { conversation: ConversationDTO; onBack: () => void }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const key = ['messages', conversation.id];
  useRoom(`conversation:${conversation.id}`);
  const q = useQuery({
    queryKey: key,
    queryFn: () =>
      api<{ items: MessageDTO[]; nextCursor: string | null }>(
        `/conversations/${conversation.id}/messages`,
      ),
  });
  const [text, setText] = useState('');
  const [pending, setPending] = useState<MessageDTO[]>([]);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const items = useMemo(() => [...(q.data?.items ?? []), ...pending], [q.data, pending]);

  // Mark read whenever new messages from the other person arrive.
  const lastFromOther = [...(q.data?.items ?? [])]
    .reverse()
    .find((m) => m.senderId === conversation.other.id && !m.readAt);
  useEffect(() => {
    if (!lastFromOther) return;
    void api(`/conversations/${conversation.id}/read`, { method: 'POST' }).then(() =>
      qc.invalidateQueries({ queryKey: ['conversations'] }),
    );
  }, [lastFromOther, conversation.id, qc]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'end' });
  }, [items.length]);

  const send = useMutation({
    mutationFn: (vars: { body: string; attachments: string[]; tempId: string }) =>
      api<MessageDTO>(`/conversations/${conversation.id}/messages`, {
        method: 'POST',
        body: {
          body: vars.body,
          attachments: vars.attachments,
          taskId: conversation.task?.id ?? null,
        },
      }),
    onMutate: (vars) => {
      // Optimistic bubble
      setPending((p) => [
        ...p,
        {
          id: vars.tempId,
          conversationId: conversation.id,
          senderId: user!.id,
          kind: 'text',
          body: vars.body,
          attachments: vars.attachments,
          taskId: null,
          readAt: null,
          createdAt: new Date().toISOString(),
          pending: true,
        },
      ]);
    },
    onSettled: async (_d, _e, vars) => {
      await qc.invalidateQueries({ queryKey: key });
      setPending((p) => p.filter((m) => m.id !== vars.tempId));
      void qc.invalidateQueries({ queryKey: ['conversations'] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  function submit(e?: React.FormEvent, attachments: string[] = []) {
    e?.preventDefault();
    const body = text.trim();
    if (!body && !attachments.length) return;
    setText('');
    send.mutate({ body, attachments, tempId: `tmp-${crypto.randomUUID()}` });
  }

  async function attach(files: FileList | null) {
    if (!files?.length) return;
    setUploading(true);
    try {
      const urls: string[] = [];
      for (const f of [...files].slice(0, 6)) urls.push(await uploadImage(await compressImage(f)));
      submit(undefined, urls);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function report(m: MessageDTO) {
    try {
      await api('/reports', {
        method: 'POST',
        body: { targetType: 'message', targetId: m.id, reason: 'offensive' },
      });
      toast.success('Thanks. Our team will review this message.');
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  return (
    <>
      <header className="flex items-center gap-3 border-b border-line p-3">
        <button
          type="button"
          onClick={onBack}
          className="rounded-lg p-1 text-navy-700 md:hidden"
          aria-label="Back to conversations"
        >
          <ArrowLeft className="size-5" />
        </button>
        <Avatar
          src={conversation.other.avatarUrl}
          name={conversation.other.displayName}
          size={36}
        />
        <div className="min-w-0 flex-1">
          <Link
            href={`/u/${conversation.other.id}`}
            className="font-semibold text-navy-700 hover:underline"
          >
            {conversation.other.displayName}
          </Link>
          {conversation.task && (
            <Link
              href={`/tasks/${conversation.task.id}`}
              className="ms-2 rounded-full bg-brand-100 px-2 py-0.5 text-xs font-semibold text-brand-800"
            >
              {conversation.task.title} · {STATUS_LABEL[conversation.task.status]}
            </Link>
          )}
        </div>
      </header>

      <div className="flex-1 space-y-2 overflow-y-auto bg-cream/50 p-4" aria-live="polite">
        {q.isLoading && <Spinner />}
        {items.map((m) => {
          if (m.kind === 'system') {
            return (
              <p
                key={m.id}
                className="mx-auto flex max-w-md items-center justify-center gap-1.5 rounded-full bg-navy-50 px-3 py-1 text-center text-xs text-navy-700"
              >
                <Info className="size-3.5 shrink-0" aria-hidden /> {m.body}
              </p>
            );
          }
          const mine = m.senderId === user?.id;
          if (m.kind === 'private_offer' || m.kind === 'rebook_request') {
            return (
              <div key={m.id} className={cn('flex', mine ? 'justify-end' : 'justify-start')}>
                <ChatCard
                  kind={m.kind}
                  payload={m.payload}
                  mine={mine}
                  senderId={m.senderId}
                  senderName={conversation.other.displayName}
                />
              </div>
            );
          }
          return (
            <div key={m.id} className={cn('group flex', mine ? 'justify-end' : 'justify-start')}>
              <div
                className={cn(
                  'max-w-[78%] rounded-2xl px-3.5 py-2 text-sm shadow-sm',
                  mine
                    ? 'rounded-ee-sm bg-navy-700 text-white'
                    : 'rounded-es-sm bg-white text-navy-700',
                  m.pending && 'opacity-60',
                )}
              >
                {m.attachments.map((a) => (
                  <a
                    key={a}
                    href={a}
                    target="_blank"
                    rel="noreferrer"
                    className="mb-1 block overflow-hidden rounded-lg"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={a} alt="Attachment" className="max-h-60 w-full object-cover" />
                  </a>
                ))}
                {m.body && <p className="whitespace-pre-line break-words">{m.body}</p>}
                <span
                  className={cn(
                    'mt-0.5 flex items-center justify-end gap-1 text-[11px]',
                    mine ? 'text-navy-100' : 'text-muted',
                  )}
                >
                  {timeAgo(m.createdAt)}
                  {mine && m.readAt && <CheckCheck className="size-3.5" aria-label="Read" />}
                </span>
              </div>
              {!mine && (
                <button
                  type="button"
                  onClick={() => void report(m)}
                  className="ms-1 self-center rounded p-1 text-muted opacity-0 hover:text-danger-700 group-hover:opacity-100"
                  aria-label="Report message"
                >
                  <Flag className="size-3.5" />
                </button>
              )}
            </div>
          );
        })}
        <div ref={bottom} />
      </div>

      <form onSubmit={submit} className="flex items-end gap-2 border-t border-line p-3">
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={uploading}
          className="rounded-xl p-2.5 text-navy-700 hover:bg-cream"
          aria-label="Attach photo"
        >
          {uploading ? <Spinner /> : <Camera className="size-5" />}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          className="sr-only"
          onChange={(e) => void attach(e.target.files)}
          aria-label="Photo attachment"
        />
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) submit(e);
          }}
          rows={1}
          maxLength={4000}
          placeholder="Write a message"
          aria-label="Message"
          className="max-h-32 min-h-11 flex-1 resize-none rounded-xl border border-line px-3 py-2.5 text-sm text-navy-700 outline-none focus:border-brand-600"
        />
        <Button type="submit" aria-label="Send" disabled={!text.trim()}>
          <Send className="size-4" />
        </Button>
      </form>
      <Card className="sr-only">Messages are private between you two.</Card>
    </>
  );
}
