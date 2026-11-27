import type { Metadata } from 'next';
import { PostWizardClient } from './client';

export const metadata: Metadata = { title: 'Post a task' };

/** S10 · Post a task (4-step wizard). */
export default function PostPage() {
  return <PostWizardClient />;
}
