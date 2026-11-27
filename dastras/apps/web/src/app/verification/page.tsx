'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { BadgeCheck, Camera, Check, Lock } from 'lucide-react';
import { api, errorMessage, uploadPrivate } from '@/lib/api';
import { compressImage } from '@/lib/image';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/button';
import { Card, Field, Input, PageShell, Spinner } from '@/components/ui/field';
import { RequireAuth } from '@/components/auth/require-auth';

interface V {
  id: string;
  type: 'id' | 'police' | 'skill';
  status: string;
  rejectReason: string | null;
  expiresAt: string | null;
  createdAt: string;
}

const TYPES = {
  id: {
    title: 'ID verified',
    body: 'CNIC front and back plus a selfie. Required before your first payout.',
    docs: ['CNIC front', 'CNIC back', 'Selfie holding your CNIC'],
  },
  police: {
    title: 'Police certificate',
    body: 'A police character certificate from the last 12 months.',
    docs: ['Certificate'],
  },
  skill: {
    title: 'Skill certificate',
    body: 'A NAVTTC or similar trade certificate.',
    docs: ['Certificate'],
  },
} as const;

/** S26 · Badges & verification. Documents go to private storage; only staff can open them. */
export default function VerificationPage() {
  return (
    <RequireAuth>
      <Verification />
    </RequireAuth>
  );
}

function Verification() {
  const q = useQuery({
    queryKey: ['my-verifications'],
    queryFn: () => api<V[]>('/me/verifications'),
  });
  const latest = (t: V['type']) => q.data?.find((v) => v.type === t) ?? null;
  return (
    <PageShell narrow>
      <h1 className="text-2xl font-bold text-navy-700">Badges & verification</h1>
      <p className="mt-1 flex items-center gap-2 text-sm text-muted">
        <Lock className="size-4" aria-hidden /> Your documents are stored privately and only seen by
        the Dastras verification team.
      </p>
      <div className="mt-6 space-y-4">
        {(Object.keys(TYPES) as V['type'][]).map((t) => (
          <BadgeCard key={t} type={t} current={latest(t)} />
        ))}
      </div>
    </PageShell>
  );
}

function BadgeCard({ type, current }: { type: V['type']; current: V | null }) {
  const qc = useQueryClient();
  const spec = TYPES[type];
  const [open, setOpen] = useState(false);
  const [keys, setKeys] = useState<(string | null)[]>(spec.docs.map(() => null));
  const [busy, setBusy] = useState<number | null>(null);
  const [cnic, setCnic] = useState('');
  const [certName, setCertName] = useState('');

  const submit = useMutation({
    mutationFn: () =>
      api('/verifications', {
        method: 'POST',
        body: {
          type,
          docKeys: keys.filter(Boolean),
          ...(type === 'id' ? { cnicNumber: cnic } : {}),
          ...(type === 'skill' ? { certificateName: certName } : {}),
        },
      }),
    onSuccess: async () => {
      toast.success('Sent for review. We’ll notify you.');
      setOpen(false);
      await qc.invalidateQueries({ queryKey: ['my-verifications'] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  async function pick(i: number, file: File | undefined) {
    if (!file) return;
    setBusy(i);
    try {
      const key = await uploadPrivate(await compressImage(file, 2000, 0.9));
      setKeys((k) => k.map((x, j) => (j === i ? key : x)));
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  const status = current?.status;
  const canApply = !status || status === 'REJECTED' || status === 'EXPIRED';
  return (
    <Card className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-bold text-navy-700">
            <BadgeCheck
              className={cn('size-5', status === 'APPROVED' ? 'text-success-700' : 'text-muted')}
              aria-hidden
            />{' '}
            {spec.title}
          </h2>
          <p className="text-sm text-muted">{spec.body}</p>
        </div>
        {status && (
          <span
            className={cn(
              'shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold',
              status === 'APPROVED'
                ? 'bg-success-50 text-success-700'
                : status === 'REJECTED'
                  ? 'bg-danger-50 text-danger-700'
                  : 'bg-brand-100 text-brand-800',
            )}
          >
            {status === 'SUBMITTED' ? 'In review' : status.toLowerCase()}
          </span>
        )}
      </div>
      {status === 'REJECTED' && current?.rejectReason && (
        <p className="text-sm text-danger-700">{current.rejectReason}</p>
      )}
      {status === 'APPROVED' && current?.expiresAt && (
        <p className="text-xs text-muted">
          Valid until {new Date(current.expiresAt).toLocaleDateString('en-PK')}
        </p>
      )}
      {canApply && !open && (
        <Button variant="outline" onClick={() => setOpen(true)}>
          {status === 'REJECTED' ? 'Upload again' : 'Start'}
        </Button>
      )}
      {open && (
        <div className="space-y-3 border-t border-line pt-3">
          <div className="grid gap-2 sm:grid-cols-3">
            {spec.docs.map((label, i) => (
              <label
                key={label}
                className={cn(
                  'flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed p-4 text-center text-xs',
                  keys[i]
                    ? 'border-success-700 bg-success-50 text-success-700'
                    : 'border-navy-700 text-navy-700',
                )}
              >
                {busy === i ? (
                  <Spinner />
                ) : keys[i] ? (
                  <Check className="size-5" aria-hidden />
                ) : (
                  <Camera className="size-5" aria-hidden />
                )}
                {label}
                <input
                  type="file"
                  accept="image/*"
                  capture={label.startsWith('Selfie') ? 'user' : undefined}
                  className="sr-only"
                  onChange={(e) => void pick(i, e.target.files?.[0])}
                />
              </label>
            ))}
          </div>
          {type === 'id' && (
            <Field label="CNIC number" htmlFor="cnic" hint="We keep only the last 4 digits.">
              <Input
                id="cnic"
                inputMode="numeric"
                placeholder="35202-1234567-1"
                value={cnic}
                onChange={(e) => setCnic(e.target.value)}
              />
            </Field>
          )}
          {type === 'skill' && (
            <Field label="Certificate name" htmlFor="cert">
              <Input
                id="cert"
                placeholder="e.g. NAVTTC Plumber Level 2"
                value={certName}
                onChange={(e) => setCertName(e.target.value)}
              />
            </Field>
          )}
          <Button
            onClick={() => submit.mutate()}
            disabled={submit.isPending || keys.some((k) => !k)}
          >
            {submit.isPending && <Spinner />} Submit for review
          </Button>
        </div>
      )}
    </Card>
  );
}
