import type { Metadata } from 'next';
import { Card, PageShell } from '@/components/ui/field';

export const metadata: Metadata = { title: 'Privacy' };

export default function PrivacyPage() {
  return (
    <PageShell narrow>
      <Card className="space-y-3 text-navy-700">
        <h1 className="text-2xl font-bold">Privacy (hackathon draft)</h1>
        <p>Your mobile number is used to log you in and is never shown to other members.</p>
        <p>
          Other members see your first name, last initial, photo, area (never your exact address)
          and reviews. Your exact address is shared only with the Tasker you assign.
        </p>
        <p>
          ID documents (CNIC, selfie, certificates) are stored privately and seen only by the
          Dastras verification team.
        </p>
      </Card>
    </PageShell>
  );
}
