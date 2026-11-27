import type { Metadata } from 'next';
import { formatRs, type TaskDetail } from '@dastras/shared';
import { publicGet } from '@/lib/server-api';

/** SEO + share cards for public task pages (S04). Private and draft tasks stay generic. */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const t = await publicGet<TaskDetail>(`/tasks/${id}`);
  if (!t) return { title: 'Task' };
  const where = t.isOnline ? 'Online' : `${t.areaText ?? ''}${t.city ? `, ${t.city}` : ''}`;
  const description = `${formatRs(t.budget)} · ${where}. ${t.details.slice(0, 140)}`;
  return {
    title: t.title,
    description,
    openGraph: {
      title: `${t.title} · ${formatRs(t.budget)}`,
      description,
      type: 'article',
      images: t.thumbnailUrl ? [{ url: t.thumbnailUrl }] : ['/logo-full.png'],
    },
    twitter: { card: 'summary', title: t.title, description },
  };
}

export default function TaskLayout({ children }: { children: React.ReactNode }) {
  return children;
}
