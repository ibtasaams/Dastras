import type { Metadata } from 'next';
import { Card, PageShell } from '@/components/ui/field';

export const metadata: Metadata = { title: 'Terms' };

export default function TermsPage() {
  return (
    <PageShell narrow>
      <Card className="space-y-3 text-navy-700">
        <h1 className="text-2xl font-bold">Terms of use (hackathon draft)</h1>
        <p>
          Dastras connects people who need tasks done with local Taskers. Posting and offering are
          free.
        </p>
        <p>
          When you accept an offer you pay the task price plus a connection fee. Your Protected
          Payment is held by a licensed payment partner and paid to the Tasker only when you release
          it. In this demo, payments use a mock wallet and no real money moves.
        </p>
        <p>
          Don’t share phone numbers, emails or links before a task is assigned, and keep all
          payments on Dastras. Offers must be the full price for the job.
        </p>
      </Card>
    </PageShell>
  );
}
