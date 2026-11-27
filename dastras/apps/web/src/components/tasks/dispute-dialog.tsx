'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Camera, Lightbulb } from 'lucide-react';
import { formatRs } from '@dastras/shared';
import { api, errorMessage, uploadPrivate } from '@/lib/api';
import { compressImage } from '@/lib/image';
import { Button } from '@/components/ui/button';
import { Field, Input, Spinner, Textarea } from '@/components/ui/field';
import { Dialog } from '@/components/ui/dialog';

export interface DisputeFormValue {
  agreed: string;
  statement: string;
  proposedToTasker: number;
  evidenceKeys: string[];
}

/** The S32 form (also used by the other side on the case page). */
export function DisputeFormFields({
  held,
  onSubmit,
  busy,
  submitLabel,
}: {
  held: number;
  onSubmit: (v: DisputeFormValue) => void;
  busy: boolean;
  submitLabel: string;
}) {
  const [agreed, setAgreed] = useState('');
  const [statement, setStatement] = useState('');
  const [toTasker, setToTasker] = useState('');
  const [keys, setKeys] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const t = Number(toTasker || 0);
  const ok =
    agreed.trim().length >= 10 &&
    statement.trim().length >= 10 &&
    toTasker !== '' &&
    t * 100 <= held;

  async function add(files: FileList | null) {
    if (!files?.length) return;
    setUploading(true);
    try {
      for (const f of [...files].slice(0, 10 - keys.length)) {
        const k = await uploadPrivate(await compressImage(f));
        setKeys((x) => [...x, k]);
      }
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setUploading(false);
    }
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) onSubmit({ agreed, statement, proposedToTasker: t, evidenceKeys: keys });
      }}
    >
      <Field label="What was agreed?" htmlFor="agreed">
        <Textarea id="agreed" rows={2} value={agreed} onChange={(e) => setAgreed(e.target.value)} />
      </Field>
      <Field label="What went wrong?" htmlFor="statement">
        <Textarea
          id="statement"
          rows={3}
          value={statement}
          onChange={(e) => setStatement(e.target.value)}
        />
      </Field>
      <Field
        label="Fair split: Rs to the Tasker"
        htmlFor="split"
        hint={`The rest (${formatRs(Math.max(0, held - t * 100))}) goes back to the Customer as credit. Held: ${formatRs(held)}.`}
      >
        <Input
          id="split"
          inputMode="numeric"
          value={toTasker}
          onChange={(e) => setToTasker(e.target.value.replace(/\D/g, ''))}
        />
      </Field>
      <div>
        <p className="text-sm font-semibold text-navy-700">Photos of the work (private)</p>
        <div className="mt-1 flex items-center gap-2 text-sm text-muted">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-navy-700 px-3 py-2 text-navy-700">
            {uploading ? <Spinner /> : <Camera className="size-4" aria-hidden />} Add photos
            <input
              type="file"
              accept="image/*"
              multiple
              className="sr-only"
              onChange={(e) => void add(e.target.files)}
            />
          </label>
          {keys.length > 0 && `${keys.length} added`}
        </div>
      </div>
      <Button type="submit" size="lg" className="w-full" disabled={!ok || busy}>
        {busy && <Spinner />} {submitLabel}
      </Button>
    </form>
  );
}

/** S32 entry from S15/S23: tips first, eligibility ticks, then the form. */
export function DisputeDialog({
  taskId,
  held,
  onClose,
}: {
  taskId: string;
  held: number;
  onClose: () => void;
}) {
  const router = useRouter();
  const [step, setStep] = useState<'tips' | 'form'>('tips');
  const [ticks, setTicks] = useState([false, false]);
  const open = useMutation({
    mutationFn: (v: DisputeFormValue) =>
      api<{ id: string }>(`/tasks/${taskId}/disputes`, {
        method: 'POST',
        body: { ...v, workStarted: ticks[0], triedToResolve: ticks[1] },
      }),
    onSuccess: (r) => {
      toast.success('Dispute opened. The payment stays held until our team decides.');
      router.push(`/disputes/${r.id}`);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <Dialog open onClose={onClose} title="Report a problem">
      {step === 'tips' ? (
        <div className="space-y-4 text-sm">
          <ul className="space-y-2 text-navy-700">
            {[
              'Message each other first. Most problems are sorted in chat.',
              'Agree a new date with Reschedule, or adjust the price.',
              'If the job can’t go ahead, send a cancellation request instead.',
            ].map((t) => (
              <li key={t} className="flex gap-2">
                <Lightbulb className="mt-0.5 size-4 shrink-0 text-brand-600" aria-hidden /> {t}
              </li>
            ))}
          </ul>
          <p className="font-semibold text-navy-700">Raise a dispute only if:</p>
          {['The work has started', 'We tried to sort it out for about 48 hours'].map(
            (label, i) => (
              <label key={label} className="flex items-center gap-3 text-navy-700">
                <input
                  type="checkbox"
                  className="size-5 accent-brand-600"
                  checked={ticks[i]}
                  onChange={(e) =>
                    setTicks((t) => t.map((v, j) => (j === i ? e.target.checked : v)))
                  }
                />
                {label}
              </label>
            ),
          )}
          <Button
            className="w-full"
            disabled={!ticks.every(Boolean)}
            onClick={() => setStep('form')}
          >
            Continue to the dispute form
          </Button>
        </div>
      ) : (
        <DisputeFormFields
          held={held}
          busy={open.isPending}
          submitLabel="Open dispute"
          onSubmit={(v) => open.mutate(v)}
        />
      )}
    </Dialog>
  );
}
