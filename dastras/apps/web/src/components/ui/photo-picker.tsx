'use client';

import { useRef, useState } from 'react';
import { Camera } from 'lucide-react';
import { toast } from 'sonner';
import { compressImage } from '@/lib/image';
import { errorMessage, uploadImage } from '@/lib/api';
import { Avatar } from './avatar';
import { Spinner } from './field';

/** Single profile photo: compress → upload → returns the URL. */
export function AvatarPicker({
  value,
  name,
  onChange,
}: {
  value: string | null;
  name?: string | null;
  onChange: (url: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    try {
      const blob = await compressImage(file, 800);
      onChange(await uploadImage(blob));
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  return (
    <div className="flex items-center gap-4">
      <Avatar src={value} name={name} size={72} />
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={busy}
        className="inline-flex items-center gap-2 rounded-xl border border-navy-700 px-4 py-2 text-sm font-semibold text-navy-700 hover:bg-navy-50 disabled:opacity-60"
      >
        {busy ? <Spinner /> : <Camera className="size-4" aria-hidden />}
        {value ? 'Change photo' : 'Add photo'}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="sr-only"
        aria-label="Profile photo"
        onChange={(e) => void pick(e.target.files?.[0])}
      />
    </div>
  );
}
