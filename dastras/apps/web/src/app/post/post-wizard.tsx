'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, ArrowLeft, Camera, Laptop, MapPin, ShieldCheck, X } from 'lucide-react';
import {
  AREAS,
  MAX_TASK_PHOTOS,
  TIMES_OF_DAY,
  findArea,
  formatRs,
  suggestCategory,
  type PriceSuggestion,
  type TaskDetail,
} from '@dastras/shared';
import { api, errorMessage, uploadImage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useCategories } from '@/lib/queries';
import { compressImage } from '@/lib/image';
import { cn } from '@/lib/cn';
import { whenLabel } from '@/lib/format';
import { Button } from '@/components/ui/button';
import {
  Card,
  Field,
  Input,
  PageShell,
  Spinner,
  Textarea,
  inputClass,
} from '@/components/ui/field';
import { PinPickerMap } from '@/components/map';
import { VoiceTask } from '@/components/tasks/voice-task';

const DRAFT_KEY = 'dastras:post-draft';
const STEPS = ['Title & date', 'Location', 'Details', 'Budget', 'Review'] as const;
const CITIES = [...new Set(AREAS.map((a) => a.city))];
const TIME_LABEL = {
  morning: 'Morning',
  midday: 'Midday',
  afternoon: 'Afternoon',
  evening: 'Evening',
};

interface Draft {
  title: string;
  categoryId: string | null;
  categoryPicked: boolean;
  dateType: 'on' | 'before' | 'flexible';
  dueDate: string;
  timeOfDay: (typeof TIMES_OF_DAY)[number] | null;
  isOnline: boolean;
  city: string;
  area: string;
  addressText: string;
  lat: number | null;
  lng: number | null;
  details: string;
  photos: string[]; // uploaded URLs
  pendingPhotos: string[]; // data URLs kept while logged out
  budget: string;
  inviteTaskerId: string | null;
}

const EMPTY: Draft = {
  title: '',
  categoryId: null,
  categoryPicked: false,
  dateType: 'on',
  dueDate: '',
  timeOfDay: null,
  isOnline: false,
  city: 'Islamabad',
  area: '',
  addressText: '',
  lat: null,
  lng: null,
  details: '',
  photos: [],
  pendingPhotos: [],
  budget: '',
  inviteTaskerId: null,
};

/** Rough client-side check, just for the live warning; the server does the real masking. */
const CONTACT_HINT = /(\d[\s.\-]?){7,}|@\w|https?:|www\.|whats\s?app|insta|facebook/i;

const isoToday = () => new Date().toISOString().slice(0, 10);

function loadSaved(): Draft | null {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    return raw ? { ...EMPTY, ...(JSON.parse(raw) as Partial<Draft>) } : null;
  } catch {
    return null;
  }
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [head, b64] = dataUrl.split(',');
  const mime = /data:(.*?);/.exec(head ?? '')?.[1] ?? 'image/jpeg';
  const bin = atob(b64 ?? '');
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

const blobToDataUrl = (b: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('Could not read the photo'));
    r.readAsDataURL(b);
  });

type EditData = {
  id: string;
  status: string;
  title: string;
  details: string;
  categoryId: string | null;
  dateType: Draft['dateType'];
  dueDate: string | null;
  timeOfDay: Draft['timeOfDay'];
  isOnline: boolean;
  addressText: string | null;
  areaText: string | null;
  city: string | null;
  lat: number | null;
  lng: number | null;
  budget: number;
  photos: string[];
};

export function PostWizard() {
  const params = useSearchParams();
  const router = useRouter();
  const { status, user } = useAuth();
  const { data: categories } = useCategories();
  const editId = params.get('edit');

  const [d, setD] = useState<Draft>(() => {
    const resume = params.get('resume') === '1' ? loadSaved() : null;
    if (resume) return resume;
    return {
      ...EMPTY,
      title: params.get('title')?.slice(0, 80) ?? '',
      inviteTaskerId: params.get('invite'),
    };
  });
  const [step, setStep] = useState(() => (params.get('resume') === '1' && loadSaved() ? 4 : 0));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const set = (patch: Partial<Draft>) => setD((prev) => ({ ...prev, ...patch }));

  // ?category=slug from the home tiles
  const categorySlug = params.get('category');
  const [categoryApplied, setCategoryApplied] = useState(false);
  if (!categoryApplied && categorySlug && categories) {
    const c = categories.find((x) => x.slug === categorySlug);
    setCategoryApplied(true);
    if (c) setD((prev) => ({ ...prev, categoryId: c.id, categoryPicked: true }));
  }

  // Edit mode: load the task once.
  const edit = useQuery({
    queryKey: ['task-edit', editId],
    queryFn: () => api<EditData>(`/tasks/${editId}/edit`),
    enabled: !!editId && status === 'authed',
  });
  const [editLoaded, setEditLoaded] = useState<string | null>(null);
  if (edit.data && editLoaded !== edit.data.id) {
    const e = edit.data;
    const areaName = e.areaText?.split(',')[0] ?? '';
    setEditLoaded(e.id);
    setD({
      ...EMPTY,
      title: e.title,
      details: e.details,
      categoryId: e.categoryId,
      categoryPicked: true,
      dateType: e.dateType,
      dueDate: e.dueDate ?? '',
      timeOfDay: e.timeOfDay,
      isOnline: e.isOnline,
      city: e.city ?? 'Islamabad',
      area: findArea(areaName) ? areaName : '',
      addressText: e.addressText ?? '',
      lat: e.lat,
      lng: e.lng,
      budget: String(e.budget),
      photos: e.photos,
    });
  }

  // Keep the draft on this device (S10: "Draft kept on the device").
  useEffect(() => {
    if (editId) return;
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify(d));
    } catch {
      // Storage full (large photos): the text still survives in memory.
    }
  }, [d, editId]);

  // Category suggestion from the title, until the user picks one.
  const suggested = useMemo(
    () => (categories && d.title.length >= 4 ? suggestCategory(d.title, categories) : null),
    [categories, d.title],
  );
  const categoryId = d.categoryPicked ? d.categoryId : (suggested?.id ?? d.categoryId);
  const category = categories?.find(
    (c) => c.id === categoryId || c.children.some((s) => s.id === categoryId),
  );

  const suggestion = useQuery({
    queryKey: ['price-suggestion', categoryId, d.isOnline ? null : d.city],
    queryFn: () =>
      api<PriceSuggestion>(
        `/categories/${categoryId}/price-suggestion${d.isOnline ? '' : `?city=${encodeURIComponent(d.city)}`}`,
      ),
    enabled: !!categoryId,
  });

  const area = findArea(d.area);
  const mapCenter = area ? { lat: area.lat, lng: area.lng } : { lat: 33.6844, lng: 73.0479 };

  // ───────────── validation per step ─────────────
  function validate(s: number): boolean {
    const e: Record<string, string> = {};
    if (s === 0) {
      if (d.title.trim().length < 10)
        e.title = 'Use at least 10 characters, e.g. “Fix leaking kitchen tap”.';
      if (d.title.trim().length > 80) e.title = 'Keep it under 80 characters.';
      if (d.dateType !== 'flexible' && !d.dueDate) e.dueDate = 'Pick a date.';
      if (d.dueDate && d.dueDate < isoToday() && d.dateType !== 'flexible')
        e.dueDate = 'Pick today or a later date.';
    }
    if (s === 1 && !d.isOnline) {
      if (!d.area) e.area = 'Pick the area.';
      if (d.lat === null || d.lng === null) e.pin = 'Tap the map to drop a pin where the task is.';
    }
    if (s === 2) {
      if (d.details.trim().length < 25) e.details = 'Describe the job in at least 25 characters.';
      if (d.details.trim().length > 5000) e.details = 'Keep it under 5,000 characters.';
    }
    if (s === 3) {
      const n = Number(d.budget);
      if (!Number.isInteger(n) || n < 100)
        e.budget = 'Enter a whole number of rupees (at least Rs 100).';
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  const next = () => {
    if (validate(step)) setStep((s) => Math.min(s + 1, STEPS.length - 1));
  };
  const back = () => setStep((s) => Math.max(0, s - 1));

  // ───────────── photos ─────────────
  async function addPhotos(files: FileList | null) {
    if (!files?.length) return;
    const room = MAX_TASK_PHOTOS - d.photos.length - d.pendingPhotos.length;
    const list = [...files].slice(0, Math.max(0, room));
    if (!list.length) {
      toast.error(`Up to ${MAX_TASK_PHOTOS} photos.`);
      return;
    }
    setPhotoBusy(true);
    try {
      for (const f of list) {
        if (status === 'authed') {
          const url = await uploadImage(await compressImage(f));
          setD((prev) => ({ ...prev, photos: [...prev.photos, url] }));
        } else {
          const small = await blobToDataUrl(await compressImage(f, 1024, 0.7));
          setD((prev) => ({ ...prev, pendingPhotos: [...prev.pendingPhotos, small] }));
        }
      }
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setPhotoBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  // ───────────── submit ─────────────
  async function submit() {
    for (let s = 0; s < 4; s++) {
      if (!validate(s)) {
        setStep(s);
        return;
      }
    }
    if (status !== 'authed') {
      // S10: log in only at the end, then come back to this review step.
      router.push(`/login?next=${encodeURIComponent('/post?resume=1')}`);
      return;
    }
    setBusy(true);
    try {
      const uploaded = [...d.photos];
      for (const p of d.pendingPhotos) uploaded.push(await uploadImage(dataUrlToBlob(p)));
      const sel = area;
      const body = {
        title: d.title.trim(),
        details: d.details.trim(),
        categoryId: categoryId ?? null,
        dateType: d.dateType,
        dueDate: d.dateType === 'flexible' ? null : d.dueDate,
        timeOfDay: d.timeOfDay,
        isOnline: d.isOnline,
        addressText: d.isOnline ? null : d.addressText.trim() || null,
        areaText: d.isOnline || !sel ? null : `${sel.name}, ${sel.city}`,
        city: d.isOnline || !sel ? null : sel.city,
        lat: d.isOnline ? null : d.lat,
        lng: d.isOnline ? null : d.lng,
        budget: Number(d.budget),
        photos: uploaded,
        inviteTaskerId: d.inviteTaskerId,
      };
      let task: TaskDetail;
      if (editId) {
        const { inviteTaskerId: _omit, ...patch } = body;
        void _omit;
        task = await api<TaskDetail>(`/tasks/${editId}`, { method: 'PATCH', body: patch });
        if (task.status === 'DRAFT')
          task = await api<TaskDetail>(`/tasks/${editId}/post`, { method: 'POST' });
      } else {
        const draft = await api<TaskDetail>('/tasks', { method: 'POST', body });
        task = await api<TaskDetail>(`/tasks/${draft.id}/post`, { method: 'POST' });
      }
      sessionStorage.removeItem(DRAFT_KEY);
      toast.success(editId ? 'Task updated' : 'Your task is live');
      router.push(`/tasks/${task.id}`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (editId && status === 'authed' && edit.isLoading) {
    return (
      <PageShell narrow>
        <Spinner className="size-6" />
      </PageShell>
    );
  }

  const contactWarning = CONTACT_HINT.test(d.details) || CONTACT_HINT.test(d.title);

  return (
    <PageShell narrow>
      <div className="mb-6">
        <p className="text-sm font-semibold text-brand-600">
          Step {Math.min(step + 1, 4)} of 4{step === 4 && ' · Review'}
        </p>
        <h1 className="mt-1 text-2xl font-bold text-navy-700">
          {editId ? 'Edit your task' : 'Post a task'}
        </h1>
        <div className="mt-3 flex gap-1.5" aria-hidden>
          {STEPS.map((s, i) => (
            <span
              key={s}
              className={cn('h-1.5 flex-1 rounded-full', i <= step ? 'bg-brand-600' : 'bg-line')}
            />
          ))}
        </div>
      </div>

      {d.inviteTaskerId && !editId && (
        <p className="mb-4 rounded-xl bg-success-50 px-4 py-3 text-sm text-success-700">
          We’ll ask the Tasker you chose to make an offer once your task is posted. Others can still
          offer too.
        </p>
      )}

      <Card className="space-y-5">
        {step === 0 && (
          <>
            {categories && !editId && (
              <VoiceTask
                categories={categories}
                onFill={(t) =>
                  setD((prev) => ({
                    ...prev,
                    title: t.title || prev.title,
                    details: prev.details || t.details,
                    ...(t.categoryId ? { categoryId: t.categoryId, categoryPicked: true } : {}),
                    ...(t.area
                      ? {
                          city: t.area.city,
                          area: t.area.name,
                          lat: t.area.lat,
                          lng: t.area.lng,
                          isOnline: false,
                        }
                      : t.isOnline
                        ? { isOnline: true }
                        : {}),
                    ...(t.dueDate ? { dateType: 'on' as const, dueDate: t.dueDate } : {}),
                    ...(t.timeOfDay ? { timeOfDay: t.timeOfDay } : {}),
                    ...(t.budget ? { budget: String(t.budget) } : {}),
                  }))
                }
              />
            )}
            <Field
              label="In a few words, what do you need done?"
              htmlFor="title"
              error={errors.title}
              hint={`${d.title.length}/80`}
            >
              <Input
                id="title"
                autoFocus
                value={d.title}
                maxLength={80}
                placeholder="e.g. Fix leaking kitchen tap"
                onChange={(e) => set({ title: e.target.value })}
              />
            </Field>
            <Field
              label="Category"
              htmlFor="category"
              hint={
                !d.categoryPicked && suggested
                  ? `Suggested from your title: ${suggested.nameEn}`
                  : undefined
              }
            >
              <select
                id="category"
                className={inputClass}
                value={categoryId ?? ''}
                onChange={(e) => set({ categoryId: e.target.value || null, categoryPicked: true })}
              >
                <option value="">Not sure / other</option>
                {categories?.map((c) => (
                  <optgroup key={c.id} label={c.nameEn}>
                    <option value={c.id}>{c.nameEn} (any)</option>
                    {c.children.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.nameEn}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </Field>
            <fieldset>
              <legend className="text-sm font-semibold text-navy-700">
                When do you need this done?
              </legend>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {(['on', 'before', 'flexible'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => set({ dateType: t })}
                    aria-pressed={d.dateType === t}
                    className={cn(
                      'rounded-xl border px-3 py-2.5 text-sm font-semibold',
                      d.dateType === t
                        ? 'border-brand-600 bg-brand-50 text-brand-800'
                        : 'border-line text-navy-700 hover:bg-cream',
                    )}
                  >
                    {t === 'on' ? 'On date' : t === 'before' ? 'Before date' : 'I’m flexible'}
                  </button>
                ))}
              </div>
            </fieldset>
            {d.dateType !== 'flexible' && (
              <Field label="Date" htmlFor="due" error={errors.dueDate}>
                <Input
                  id="due"
                  type="date"
                  min={isoToday()}
                  value={d.dueDate}
                  onChange={(e) => set({ dueDate: e.target.value })}
                />
              </Field>
            )}
            <fieldset>
              <legend className="text-sm font-semibold text-navy-700">
                Time of day (optional)
              </legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {TIMES_OF_DAY.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => set({ timeOfDay: d.timeOfDay === t ? null : t })}
                    aria-pressed={d.timeOfDay === t}
                    className={cn(
                      'rounded-full border px-3 py-1.5 text-sm',
                      d.timeOfDay === t
                        ? 'border-brand-600 bg-brand-600 text-white'
                        : 'border-line text-navy-700 hover:bg-cream',
                    )}
                  >
                    {TIME_LABEL[t]}
                  </button>
                ))}
              </div>
            </fieldset>
          </>
        )}

        {step === 1 && (
          <>
            <div className="grid grid-cols-2 gap-2">
              {[
                { online: false, label: 'In person', body: 'Tasker comes to you', icon: MapPin },
                { online: true, label: 'Online', body: 'Can be done remotely', icon: Laptop },
              ].map(({ online, label, body, icon: Icon }) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={d.isOnline === online}
                  onClick={() => set({ isOnline: online })}
                  className={cn(
                    'rounded-xl border p-3 text-start',
                    d.isOnline === online
                      ? 'border-brand-600 bg-brand-50 ring-2 ring-brand-100'
                      : 'border-line hover:bg-cream',
                  )}
                >
                  <Icon className="size-5 text-brand-600" aria-hidden />
                  <span className="mt-1 block font-semibold text-navy-700">{label}</span>
                  <span className="text-xs text-muted">{body}</span>
                </button>
              ))}
            </div>
            {!d.isOnline && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="City" htmlFor="city">
                    <select
                      id="city"
                      className={inputClass}
                      value={d.city}
                      onChange={(e) => set({ city: e.target.value, area: '' })}
                    >
                      {CITIES.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Area / sector" htmlFor="area" error={errors.area}>
                    <select
                      id="area"
                      className={inputClass}
                      value={d.area}
                      onChange={(e) => {
                        const a = findArea(e.target.value);
                        set({ area: e.target.value, ...(a ? { lat: a.lat, lng: a.lng } : {}) });
                      }}
                    >
                      <option value="">Choose…</option>
                      {AREAS.filter((a) => a.city === d.city).map((a) => (
                        <option key={a.name}>{a.name}</option>
                      ))}
                    </select>
                  </Field>
                </div>
                <Field
                  label="Exact address"
                  htmlFor="addr"
                  hint="Only the Tasker you assign will see this. Everyone else sees the area."
                >
                  <Input
                    id="addr"
                    value={d.addressText}
                    maxLength={200}
                    placeholder="House 12, Street 4, G-11/3"
                    onChange={(e) => set({ addressText: e.target.value })}
                  />
                </Field>
                <Field
                  label="Pin the location"
                  error={errors.pin}
                  hint="Tap the map or drag the pin."
                >
                  <PinPickerMap
                    center={
                      d.lat !== null && d.lng !== null ? { lat: d.lat, lng: d.lng } : mapCenter
                    }
                    value={d.lat !== null && d.lng !== null ? { lat: d.lat, lng: d.lng } : null}
                    onChange={(lat, lng) => set({ lat, lng })}
                  />
                </Field>
              </>
            )}
          </>
        )}

        {step === 2 && (
          <>
            <Field
              label="What are the details?"
              htmlFor="details"
              error={errors.details}
              hint={`${d.details.length}/5000 · Say what needs doing, sizes, materials, access and anything the Tasker should bring.`}
            >
              <Textarea
                id="details"
                rows={7}
                value={d.details}
                maxLength={5000}
                onChange={(e) => set({ details: e.target.value })}
              />
            </Field>
            {contactWarning && (
              <p
                className="flex gap-2 rounded-xl bg-brand-50 px-3 py-2 text-sm text-brand-800"
                role="status"
              >
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                Phone numbers, emails and links will be hidden. You can share contact details in
                private messages after you assign a Tasker.
              </p>
            )}
            <Field label={`Photos (optional, up to ${MAX_TASK_PHOTOS})`}>
              <div className="flex flex-wrap gap-2">
                {[...d.photos, ...d.pendingPhotos].map((src, i) => (
                  <div
                    key={src.slice(-40) + i}
                    className="relative size-20 overflow-hidden rounded-lg border border-line"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={src} alt={`Photo ${i + 1}`} className="size-full object-cover" />
                    <button
                      type="button"
                      aria-label={`Remove photo ${i + 1}`}
                      onClick={() =>
                        i < d.photos.length
                          ? set({ photos: d.photos.filter((_, j) => j !== i) })
                          : set({
                              pendingPhotos: d.pendingPhotos.filter(
                                (_, j) => j !== i - d.photos.length,
                              ),
                            })
                      }
                      className="absolute end-1 top-1 rounded-full bg-black/60 p-0.5 text-white"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                ))}
                {d.photos.length + d.pendingPhotos.length < MAX_TASK_PHOTOS && (
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    disabled={photoBusy}
                    className="flex size-20 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-navy-700 text-xs font-medium text-navy-700 hover:bg-cream"
                  >
                    {photoBusy ? <Spinner /> : <Camera className="size-5" aria-hidden />}
                    Add
                  </button>
                )}
              </div>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                multiple
                className="sr-only"
                aria-label="Add photos"
                onChange={(e) => void addPhotos(e.target.files)}
              />
            </Field>
          </>
        )}

        {step === 3 && (
          <>
            <Field
              label="What is your budget?"
              htmlFor="budget"
              error={errors.budget}
              hint="Taskers send their own price in their offer. You choose."
            >
              <div className="flex overflow-hidden rounded-xl border border-line bg-white focus-within:border-brand-600 focus-within:ring-2 focus-within:ring-brand-100">
                <span className="flex items-center border-e border-line bg-cream px-3 font-semibold text-navy-700">
                  Rs
                </span>
                <input
                  id="budget"
                  inputMode="numeric"
                  value={d.budget}
                  onChange={(e) => set({ budget: e.target.value.replace(/\D/g, '').slice(0, 8) })}
                  className="w-full px-3 py-3 text-lg font-semibold text-navy-700 outline-none"
                  placeholder="2500"
                />
              </div>
            </Field>
            {suggestion.data && (
              <div className="rounded-xl bg-cream p-4 text-sm text-navy-700">
                <p className="font-semibold">
                  Similar tasks
                  {suggestion.data.source === 'market' && !d.isOnline ? ` in ${d.city}` : ''}{' '}
                  usually cost {formatRs(suggestion.data.low)} – {formatRs(suggestion.data.high)}
                </p>
                <p className="mt-1 text-muted">
                  {suggestion.data.source === 'market'
                    ? `Based on ${suggestion.data.sampleSize} recent accepted offers.`
                    : `Typical range for ${category?.nameEn ?? 'this category'}.`}{' '}
                  <button
                    type="button"
                    className="font-semibold text-brand-600"
                    onClick={() => set({ budget: String(suggestion.data!.median / 100) })}
                  >
                    Use {formatRs(suggestion.data.median)}
                  </button>
                </p>
                {d.budget && Number(d.budget) * 100 < suggestion.data.low && (
                  <p className="mt-2 text-brand-800">
                    This is below the usual range, so you may get fewer offers. Very low budgets are
                    reviewed by our team.
                  </p>
                )}
              </div>
            )}
          </>
        )}

        {step === 4 && (
          <div className="space-y-3 text-sm">
            <h2 className="text-lg font-bold text-navy-700">{d.title}</h2>
            <p className="text-muted">
              {category?.nameEn ?? 'No category'} ·{' '}
              {whenLabel(d.dateType, d.dateType === 'flexible' ? null : d.dueDate, d.timeOfDay)}
            </p>
            <p className="text-navy-700">
              {d.isOnline
                ? 'Online'
                : `${d.area}, ${d.city}${d.addressText ? ` · ${d.addressText}` : ''}`}
            </p>
            <p className="whitespace-pre-line text-navy-700">{d.details}</p>
            {d.photos.length + d.pendingPhotos.length > 0 && (
              <p className="text-muted">{d.photos.length + d.pendingPhotos.length} photo(s)</p>
            )}
            <p className="text-xl font-bold text-navy-700">
              Budget {formatRs(Number(d.budget || 0) * 100)}
            </p>
            <p className="flex items-center gap-2 text-xs text-muted">
              <ShieldCheck className="size-4 text-success-700" aria-hidden />
              Posting is free. You pay only when you accept an offer, into a Protected Payment.
            </p>
            {status !== 'authed' && (
              <p className="text-brand-800">
                You’ll log in with your phone number next, then your task is posted.
              </p>
            )}
            {status === 'authed' && user && !user.onboarded && (
              <p className="text-brand-800">Finish your profile first.</p>
            )}
          </div>
        )}
      </Card>

      <div className="mt-5 flex items-center justify-between gap-3">
        {step > 0 ? (
          <Button variant="ghost" onClick={back} disabled={busy}>
            <ArrowLeft className="size-4" aria-hidden /> Back
          </Button>
        ) : (
          <span />
        )}
        {step < 4 ? (
          <Button size="lg" onClick={next}>
            Continue
          </Button>
        ) : (
          <Button size="lg" onClick={() => void submit()} disabled={busy}>
            {busy && <Spinner />}{' '}
            {editId ? 'Save changes' : status === 'authed' ? 'Post task' : 'Log in and post'}
          </Button>
        )}
      </div>
    </PageShell>
  );
}
