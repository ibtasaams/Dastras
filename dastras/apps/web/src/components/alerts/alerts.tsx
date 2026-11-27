'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { BellPlus, BellRing, Trash2 } from 'lucide-react';
import { AREAS, type TaskAlertDTO, type TaskAlertInput } from '@dastras/shared';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useCategories } from '@/lib/queries';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/button';
import { Card, Field, Input, Spinner, inputClass } from '@/components/ui/field';

const MODE_LABEL = { both: 'In person & online', in_person: 'In person', online: 'Online' };

function useAlerts(enabled = true) {
  return useQuery({
    queryKey: ['task-alerts'],
    queryFn: () => api<TaskAlertDTO[]>('/me/task-alerts'),
    enabled,
  });
}

function useCreateAlert(onDone?: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: TaskAlertInput) =>
      api<TaskAlertDTO>('/me/task-alerts', { method: 'POST', body }),
    onSuccess: async () => {
      toast.success('Task alert saved. We’ll let you know when a matching task is posted.');
      await qc.invalidateQueries({ queryKey: ['task-alerts'] });
      onDone?.();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

/** S19: "Set up a task alert for this search". */
export function SaveSearchAlert({
  q,
  categoryId,
  areaName,
  radiusKm,
  mode,
}: {
  q: string;
  categoryId: string | null;
  areaName: string | null;
  radiusKm: number | null;
  mode: string | null;
}) {
  const { status } = useAuth();
  const create = useCreateAlert();
  if (status !== 'authed') return null;
  const disabled = !q.trim() && !categoryId;
  return (
    <Button
      variant="outline"
      size="sm"
      className="h-11"
      disabled={disabled || create.isPending || create.isSuccess}
      title={disabled ? 'Search for something or pick a category first' : undefined}
      onClick={() =>
        create.mutate({
          keywords: q,
          categoryId,
          areaName: areaName && AREAS.some((a) => a.name === areaName) ? areaName : null,
          radiusKm: radiusKm ?? 10,
          mode: mode === 'in_person' || mode === 'online' ? mode : 'both',
        })
      }
    >
      {create.isSuccess ? (
        <BellRing className="size-4" aria-hidden />
      ) : (
        <BellPlus className="size-4" aria-hidden />
      )}
      {create.isSuccess ? 'Alert saved' : 'Alert me'}
    </Button>
  );
}

/** S09 · Task alerts tab. */
export function AlertsTab() {
  const qc = useQueryClient();
  const alerts = useAlerts();
  const { data: cats } = useCategories();
  const [keywords, setKeywords] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [areaName, setAreaName] = useState('');
  const [radius, setRadius] = useState('10');
  const [mode, setMode] = useState<'both' | 'in_person' | 'online'>('both');
  const create = useCreateAlert(() => {
    setKeywords('');
    setCategoryId('');
  });
  const toggle = useMutation({
    mutationFn: (a: TaskAlertDTO) =>
      api(`/me/task-alerts/${a.id}`, { method: 'PATCH', body: { active: !a.active } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['task-alerts'] }),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/me/task-alerts/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['task-alerts'] }),
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <div className="space-y-5">
      <Card className="space-y-4">
        <div>
          <h2 className="text-lg font-bold text-navy-700">New task alert</h2>
          <p className="text-sm text-muted">
            Get notified when someone posts a task that matches. Up to 20 alerts a day.
          </p>
        </div>
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate({
              keywords,
              categoryId: categoryId || null,
              areaName: areaName || null,
              radiusKm: Number(radius),
              mode,
            });
          }}
        >
          <Field label="Keywords" htmlFor="al-kw" hint="e.g. tap, AC service, nalka">
            <Input id="al-kw" value={keywords} onChange={(e) => setKeywords(e.target.value)} />
          </Field>
          <Field label="Category (optional)" htmlFor="al-cat">
            <select
              id="al-cat"
              className={inputClass}
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
            >
              <option value="">Any category</option>
              {cats?.map((c) => (
                <optgroup key={c.id} label={c.nameEn}>
                  <option value={c.id}>All {c.nameEn}</option>
                  {c.children.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      {ch.nameEn}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </Field>
          <Field label="Near" htmlFor="al-area">
            <select
              id="al-area"
              className={inputClass}
              value={areaName}
              onChange={(e) => setAreaName(e.target.value)}
            >
              <option value="">Anywhere</option>
              {AREAS.map((a) => (
                <option key={`${a.city}-${a.name}`} value={a.name}>
                  {a.name}, {a.city}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Within" htmlFor="al-radius">
              <select
                id="al-radius"
                className={inputClass}
                value={radius}
                disabled={!areaName}
                onChange={(e) => setRadius(e.target.value)}
              >
                {[3, 5, 10, 20, 50].map((r) => (
                  <option key={r} value={r}>
                    {r} km
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Type" htmlFor="al-mode">
              <select
                id="al-mode"
                className={inputClass}
                value={mode}
                onChange={(e) => setMode(e.target.value as typeof mode)}
              >
                {Object.entries(MODE_LABEL).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="sm:col-span-2">
            <Button disabled={(!keywords.trim() && !categoryId) || create.isPending}>
              {create.isPending && <Spinner />} <BellPlus className="size-4" aria-hidden /> Save
              alert
            </Button>
          </div>
        </form>
      </Card>

      <Card className="p-0">
        <h2 className="border-b border-line px-6 py-4 text-lg font-bold text-navy-700">
          Your alerts
        </h2>
        {alerts.isLoading && <Spinner className="m-6" />}
        {alerts.data?.length === 0 && (
          <p className="px-6 py-5 text-sm text-muted">
            No alerts yet. Save one above, or tap “Alert me” on Browse tasks.
          </p>
        )}
        <ul className="divide-y divide-line">
          {alerts.data?.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-3 px-6 py-4">
              <div className={cn('flex-1', !a.active && 'opacity-50')}>
                <p className="font-semibold text-navy-700">{a.label}</p>
                <p className="text-xs text-muted">
                  {[
                    a.keywords.length ? `Words: ${a.keywords.join(', ')}` : null,
                    a.category?.nameEn,
                    a.areaText ? `${a.radiusKm} km of ${a.areaText}` : 'Anywhere',
                    MODE_LABEL[a.mode],
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              <label className="flex items-center gap-2 text-sm text-navy-700">
                <input
                  type="checkbox"
                  className="size-4 accent-brand-600"
                  checked={a.active}
                  onChange={() => toggle.mutate(a)}
                />
                On
              </label>
              <button
                type="button"
                aria-label={`Delete alert ${a.label}`}
                onClick={() => remove.mutate(a.id)}
                className="rounded-lg p-2 text-muted hover:bg-danger-50 hover:text-danger-700"
              >
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
