import { describe, expect, it } from 'vitest';
import { mapInitJs, openFreeMapStyle, zoomForDelta } from '../../components/map/openFreeMap';
import { teardropPinHtml } from '../../components/map/mapIconsHtml';

describe('OpenFreeMap page script', () => {
  it('produces JavaScript that parses, for light and dark, interactive or not', () => {
    for (const dark of [false, true]) {
      for (const interactive of [false, true]) {
        // eslint-disable-next-line no-new-func
        expect(() => new Function(mapInitJs({ dark, latitude: 10.3, longitude: 123.9, zoom: 13, interactive }))).not.toThrow();
      }
    }
    expect(openFreeMapStyle(false)).toBe('https://tiles.openfreemap.org/styles/liberty');
    expect(openFreeMapStyle(true)).toBe('https://tiles.openfreemap.org/styles/dark');
    expect(zoomForDelta(0.08)).toBeCloseTo(12.1, 1);
    // The map page embeds the pin HTML inside a single-quoted JS string.
    expect(teardropPinHtml('#EF4444', true, '🗑️')).not.toContain("'");
  });
});
