'use client';

import dynamic from 'next/dynamic';
import { Spinner } from '@/components/ui/field';

/** The wizard restores a saved draft from sessionStorage, so it renders in the browser only. */
export const PostWizardClient = dynamic(() => import('./post-wizard').then((m) => m.PostWizard), {
  ssr: false,
  loading: () => (
    <div className="flex justify-center py-20 text-navy-700">
      <Spinner className="size-6" />
    </div>
  ),
});
