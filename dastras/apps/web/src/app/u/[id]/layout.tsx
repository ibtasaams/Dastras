import type { Metadata } from 'next';
import type { PublicProfile } from '@dastras/shared';
import { publicGet } from '@/lib/server-api';

/** SEO + share cards for public profiles (S05). */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const p = await publicGet<PublicProfile>(`/users/${id}`);
  if (!p) return { title: 'Profile' };
  const rating = p.asTasker.rating ? `${p.asTasker.rating}★ (${p.asTasker.ratingCount})` : 'New';
  const description = `${p.displayName} on Dastras · ${rating} · ${p.asTasker.tasksCompleted} tasks done.`;
  return {
    title: p.displayName,
    description,
    openGraph: {
      title: `${p.displayName} · Dastras`,
      description,
      type: 'profile',
      images: p.avatarUrl ? [{ url: p.avatarUrl }] : ['/logo-full.png'],
    },
  };
}

export default function ProfileLayout({ children }: { children: React.ReactNode }) {
  return children;
}
