'use client';

/**
 * Leaflet maps (OpenStreetMap tiles). Loaded only in the browser through ./index.ts.
 * Uses a CSS div icon instead of Leaflet's default PNG markers (which break under bundlers).
 */
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { MapContainer, Marker, Popup, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import { clusterPoints, type TaskCard } from '@dastras/shared';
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
/** S19 map: geohash-prefix clusters (§19.7) that split as you zoom in; price pills per task. */
export function TasksMap({
  tasks,
  center,
}: {
  tasks: TaskCard[];
  center: { lat: number; lng: number };
}) {
  return (
    <MapContainer
      center={[center.lat, center.lng]}
      zoom={12}
      scrollWheelZoom
      className="h-[70vh] w-full rounded-[var(--radius-card)]"
      style={{ zIndex: 0 }}
    >
      <TileLayer url={TILE_URL} attribution={ATTRIBUTION} />
      <ClusteredPins tasks={tasks} />
    </MapContainer>
  );
}

const pricePin = (label: string) =>
  L.divIcon({
    className: '',
    html: `<span style="display:inline-block;white-space:nowrap;transform:translate(-50%,-50%);padding:3px 9px;border-radius:999px;background:#c0531a;color:#fff;font:700 12px/1.4 system-ui,sans-serif;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.3)">${label}</span>`,
    iconSize: [0, 0],
  });

const clusterPin = (n: number) => {
  const size = n < 10 ? 34 : n < 50 ? 42 : 50;
  return L.divIcon({
    className: '',
    html: `<span style="display:flex;align-items:center;justify-content:center;width:${size}px;height:${size}px;transform:translate(-50%,-50%);border-radius:50%;background:#1b365d;color:#fff;font:700 13px system-ui,sans-serif;border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.35)">${n}</span>`,
    iconSize: [0, 0],
  });
};

function ClusteredPins({ tasks }: { tasks: TaskCard[] }) {
  const map = useMap();
  const [zoom, setZoom] = useState(map.getZoom());
  useMapEvents({ zoomend: () => setZoom(map.getZoom()) });
  const points = tasks
    .filter((t) => t.approxLat !== null && t.approxLng !== null)
    .map((t) => ({ lat: t.approxLat!, lng: t.approxLng!, task: t }));
  // Several tasks can share one rounded (≈1 km) position: past max zoom they still group.
  const clusters = clusterPoints(points, zoom);
  return (
    <>
      {clusters.map((c) =>
        c.items.length === 1 ? (
          <Marker
            key={c.key}
            position={[c.lat, c.lng]}
            icon={pricePin(formatRs(c.items[0]!.task.budget))}
          >
            <Popup>
              <TaskPopup task={c.items[0]!.task} />
            </Popup>
          </Marker>
        ) : (
          <Marker
            key={c.key}
            position={[c.lat, c.lng]}
            icon={clusterPin(c.items.length)}
            eventHandlers={{
              click: () => {
                if (zoom < 15) map.setView([c.lat, c.lng], Math.min(zoom + 2, 16));
              },
            }}
          >
            {zoom >= 15 && (
              <Popup>
                <div className="max-h-60 space-y-2 overflow-y-auto">
                  {c.items.map((i) => (
                    <TaskPopup key={i.task.id} task={i.task} />
                  ))}
                </div>
              </Popup>
            )}
          </Marker>
        ),
      )}
    </>
  );
}

function TaskPopup({ task: t }: { task: TaskCard }) {
  return (
    <Link href={`/tasks/${t.id}`} className="block min-w-40">
      <strong className="block text-sm text-navy-700">{t.title}</strong>
      <span className="text-xs text-muted">
        {t.areaText} · {formatRs(t.budget)}
      </span>
    </Link>
  );
}
