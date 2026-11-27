'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { RequireAuth, safeNext } from '@/components/auth/require-auth';
import { SmartOnboarding } from '@/components/onboarding/smart-onboarding';

/** S08 · Smart onboarding (about you → where → what brings you here → Trust Score). */
export default function OnboardingPage() {
  return (
    <RequireAuth>
      <Suspense>
        <Onboarding />
      </Suspense>
    </RequireAuth>
  );
}

function Onboarding() {
  const { user } = useAuth();
  const params = useSearchParams();
  const next = safeNext(params.get('next'), '/');
  const initialIntent = params.get('intent') === 'tasker' ? 'tasker' : (user?.intent ?? 'customer');
  return <SmartOnboarding next={next} initialIntent={initialIntent} />;
}
