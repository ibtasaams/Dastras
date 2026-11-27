import Link from 'next/link';
import { buttonVariants } from '@/components/ui/button';

export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 px-4 py-20 text-center">
      <h1 className="text-2xl font-bold text-navy-700">This page isn’t here</h1>
      <p className="text-muted">The link may be old, or the task may be private.</p>
      <div className="flex gap-2">
        <Link href="/browse" className={buttonVariants()}>
          Browse tasks
        </Link>
        <Link href="/" className={buttonVariants({ variant: 'outline' })}>
          Home
        </Link>
      </div>
    </div>
  );
}
