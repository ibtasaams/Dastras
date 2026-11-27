'use client'; // Error boundaries must be Client Components

import Link from 'next/link';
import { useEffect } from 'react';
import { buttonVariants } from '@/components/ui/button';

/** Every page's error boundary (Phase 10 resilience): no stack traces, a way back. */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 px-4 py-20 text-center">
      <p className="font-urdu text-2xl text-brand-600" lang="ur" dir="rtl">
        معذرت
      </p>
      <h1 className="text-2xl font-bold text-navy-700">Something went wrong</h1>
      <p className="text-muted">
        Your money and data are safe. Try again, or go back to the home page.
      </p>
      <div className="flex gap-2">
        <button type="button" onClick={() => retry()} className={buttonVariants()}>
          Try again
        </button>
        <Link href="/" className={buttonVariants({ variant: 'outline' })}>
          Home
        </Link>
      </div>
    </div>
  );
}
