/** Geohash (base32) for map clustering (§19.7): tasks sharing a prefix share a cluster. */
const BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz';

export function geohash(lat: number, lng: number, precision = 7): string {
  let latLo = -90;
  let latHi = 90;
  let lngLo = -180;
  let lngHi = 180;
  let hash = '';
  let bit = 0;
  let ch = 0;
  let even = true;
  while (hash.length < precision) {
    if (even) {
      const mid = (lngLo + lngHi) / 2;
      if (lng >= mid) {
        ch = (ch << 1) | 1;
        lngLo = mid;
      } else {
        ch <<= 1;
        lngHi = mid;
      }
    } else {
      const mid = (latLo + latHi) / 2;
      if (lat >= mid) {
        ch = (ch << 1) | 1;
        latLo = mid;
      } else {
        ch <<= 1;
        latHi = mid;
      }
    }
    even = !even;
    if (++bit === 5) {
      hash += BASE32[ch];
      bit = 0;
      ch = 0;
    }
  }
  return hash;
}

/** Prefix length for a Leaflet zoom level; null = no clustering (show every pin). */
export function clusterPrecision(zoom: number): number | null {
  if (zoom >= 15) return null;
  if (zoom >= 13) return 6;
  if (zoom >= 11) return 5;
  if (zoom >= 8) return 4;
  return 3;
}

export interface Cluster<T> {
  key: string;
  lat: number;
  lng: number;
  items: T[];
}

/** Group points by geohash prefix; each cluster sits at the mean of its points. */
export function clusterPoints<T extends { lat: number; lng: number }>(
  points: T[],
  zoom: number,
): Cluster<T>[] {
  const p = clusterPrecision(zoom);
  const groups = new Map<string, T[]>();
  points.forEach((pt, i) => {
    const key = p === null ? `pt${i}` : geohash(pt.lat, pt.lng, p);
    const g = groups.get(key);
    if (g) g.push(pt);
    else groups.set(key, [pt]);
  });
  return [...groups].map(([key, items]) => ({
    key,
    items,
    lat: items.reduce((a, b) => a + b.lat, 0) / items.length,
    lng: items.reduce((a, b) => a + b.lng, 0) / items.length,
  }));
}
