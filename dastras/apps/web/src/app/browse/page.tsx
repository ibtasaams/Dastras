import { Suspense } from 'react';
import type { Metadata } from 'next';
import { BrowseTasks } from './browse-tasks';

export const metadata: Metadata = { title: 'Browse tasks' };

/** S19 (Tasker) / S03 (logged out) · Browse tasks. */
export default function BrowsePage() {
  return (
    <Suspense>
      <BrowseTasks />
    </Suspense>
  );
}
