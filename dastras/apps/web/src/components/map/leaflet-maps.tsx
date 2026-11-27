'use client';

/**
 * Leaflet maps (OpenStreetMap tiles). Loaded only in the browser through ./index.ts.
 * Uses a CSS div icon instead of Leaflet's default PNG markers (which break under bundlers).
 */
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import Link from 'next/link';
import { useEffect } from 'react';
import { MapContainer, Marker, Popup, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import type { TaskCard } from '@dastras/shared';
import { formatRs } from '@/lib/format';

const pin = L.divIcon({
  className: '',
  html: '<span style="display:block;width:26px;height:26px;border-radius:50% 50% 50% 0;background:#c0531a;border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.35);transform:rotate(-45deg)"></span>',
  iconSize: [26, 26],
  iconAnchor: [13, 26],
});

const TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION = '&copy; OpenStreetMap contributors';

function Recenter({ lat, lng, zoom }: { lat: number; lng: number; zoom?: number }) {
  const map = useMap();
  useEffect(() => {
    map.setView([lat, lng], zoom ?? map.getZoom(), { animate: true });
  }, [lat, lng, zoom, map]);
  return null;
}

function ClickToPlace({ onPick }: { onPick: (lat: number, lng: number) => void }) {
  useMapEvents({ click: (e) => onPick(e.latlng.lat, e.latlng.lng) });
  return null;
}

/** S10 step 2: tap the map or drag the pin to set the exact spot. */
export function PinPickerMap({
  center,
  value,
  onChange,
}: {
  center: { lat: number; lng: number };
  value: { lat: number; lng: number } | null;
  onChange: (lat: number, lng: number) => void;
}) {
  return (
    <MapContainer
      center={[center.lat, center.lng]}
      zoom={15}
      scrollWheelZoom
      className="h-64 w-full rounded-xl"
      style={{ zIndex: 0 }}
    >
      <TileLayer url={TILE_URL} attribution={ATTRIBUTION} />
      <Recenter lat={center.lat} lng={center.lng} />
      <ClickToPlace onPick={onChange} />
      {value && (
        <Marker
          position={[value.lat, value.lng]}
          icon={pin}
          draggable
          eventHandlers={{
            dragend: (e) => {
              const p = (e.target as L.Marker).getLatLng();
              onChange(p.lat, p.lng);
            },
          }}
        />
      )}
    </MapContainer>
  );
}

/** Read-only pin (task page for the owner / assigned Tasker). */
export function StaticPinMap({ lat, lng, zoom = 15 }: { lat: number; lng: number; zoom?: number }) {
  return (
    <MapContainer
      center={[lat, lng]}
      zoom={zoom}
      scrollWheelZoom={false}
      dragging={false}
      className="h-48 w-full rounded-xl"
      style={{ zIndex: 0 }}
    >
      <TileLayer url={TILE_URL} attribution={ATTRIBUTION} />
      <Marker position={[lat, lng]} icon={pin} />
    </MapContainer>
  );
}

/** S19 map view: one pin per task at its approximate (≈1 km) location. */
export function TasksMap({
  tasks,
  center,
}: {
  tasks: TaskCard[];
  center: { lat: number; lng: number };
}) {
  const located = tasks.filter((t) => t.approxLat !== null && t.approxLng !== null);
  return (
    <MapContainer
      center={[center.lat, center.lng]}
      zoom={12}
      scrollWheelZoom
      className="h-[70vh] w-full rounded-[var(--radius-card)]"
      style={{ zIndex: 0 }}
    >
      <TileLayer url={TILE_URL} attribution={ATTRIBUTION} />
      {located.map((t) => (
        <Marker key={t.id} position={[t.approxLat!, t.approxLng!]} icon={pin}>
          <Popup>
            <Link href={`/tasks/${t.id}`} className="block min-w-40">
              <strong className="block text-sm text-navy-700">{t.title}</strong>
              <span className="text-xs text-muted">
                {t.areaText} · {formatRs(t.budget)}
              </span>
            </Link>
          </Popup>
        </Marker>
      ))}
    </MapContainer>
  );
}
