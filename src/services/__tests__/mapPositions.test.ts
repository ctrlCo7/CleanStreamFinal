import { describe, expect, it } from 'vitest';
import { isMappablePosition, regionForPoints } from '../../utils/mapUtils';

describe('which report positions can go on the map', () => {
  it('accepts real positions in the Philippines', () => {
    expect(isMappablePosition(10.3157, 123.8854)).toBe(true); // Cebu City
    expect(isMappablePosition(10.41, 123.86)).toBe(true);     // the uplands
  });

  it('rejects broken or test positions that would blank the map', () => {
    expect(isMappablePosition(123.89, 10.32)).toBe(false);     // latitude and longitude swapped
    expect(isMappablePosition(0, 0)).toBe(false);
    expect(isMappablePosition(37.42, -122.08)).toBe(false);    // the Android emulator's default spot
    expect(isMappablePosition(NaN, 123.9)).toBe(false);
    expect(isMappablePosition('10.3', 123.9)).toBe(false);
    expect(isMappablePosition(undefined, undefined)).toBe(false);
  });
});

describe('framing the reports', () => {
  it('frames every pin with some room around them', () => {
    const r = regionForPoints([{ latitude: 10.30, longitude: 123.88 }, { latitude: 10.40, longitude: 123.90 }])!;
    expect(r.latitude).toBeCloseTo(10.35, 5);
    expect(r.longitude).toBeCloseTo(123.89, 5);
    expect(r.latitudeDelta).toBeGreaterThan(0.1);
    expect(r.longitudeDelta).toBeGreaterThanOrEqual(0.02);
  });

  it('gives one pin a street-level view, and nothing for no pins', () => {
    const r = regionForPoints([{ latitude: 10.3, longitude: 123.9 }])!;
    expect(r.latitudeDelta).toBe(0.02);
    expect(regionForPoints([])).toBeNull();
  });
});
