'use client';

import dynamic from 'next/dynamic';

const loading = () => (
  <div className="h-64 w-full animate-pulse rounded-xl bg-line" aria-label="Loading map" />
);

/** Leaflet touches `window`, so the maps are client-only. */
export const PinPickerMap = dynamic(() => import('./leaflet-maps').then((m) => m.PinPickerMap), {
  ssr: false,
  loading,
});
export const StaticPinMap = dynamic(() => import('./leaflet-maps').then((m) => m.StaticPinMap), {
  ssr: false,
  loading,
});
export const TasksMap = dynamic(() => import('./leaflet-maps').then((m) => m.TasksMap), {
  ssr: false,
  loading,
});
