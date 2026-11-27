import { describe, expect, it } from 'vitest';
import { clusterPoints, geohash } from './geohash';

describe('geohash clustering (§19.7)', () => {
  it('encodes known points', () => {
    expect(geohash(57.64911, 10.40744, 11)).toBe('u4pruydqqvj');
    expect(geohash(33.6686, 72.995, 5)).toHaveLength(5);
  });
  it('clusters nearby tasks when zoomed out and splits them when zoomed in', () => {
    const g11 = { lat: 33.6686, lng: 72.995 };
    const g11b = { lat: 33.669, lng: 72.9955 };
    const dha = { lat: 33.5296, lng: 73.1523 };
    expect(clusterPoints([g11, g11b, dha], 9)).toHaveLength(2);
    expect(clusterPoints([g11, g11b, dha], 16)).toHaveLength(3);
  });
});
