import { Platform } from 'react-native';
import type { MapMarkerProps } from 'react-native-maps';
import { SeverityLevel } from '../../types';
import { getMarkerColor } from '../../utils/mapUtils';

/**
 * Severity pins for the Google Maps / Apple Maps views.
 *
 * Android: Google Maps' own pin, tinted with the severity colour (`pinColor`). Google Maps
 * draws it itself, so the colour shows the moment the map opens. Custom pins (an `image`, or
 * a React view the map has to photograph) often came out uncoloured on Android with the new
 * architecture.
 * iOS: CleanStream's own teardrop pin images, which Apple Maps draws reliably.
 */
const PIN_IMAGES: Record<SeverityLevel, number> = {
  low: require('../../../assets/images/pins/pin-low.png'),
  moderate: require('../../../assets/images/pins/pin-moderate.png'),
  high: require('../../../assets/images/pins/pin-high.png'),
  critical: require('../../../assets/images/pins/pin-critical.png'),
};

// The image pin's tip (the exact spot) is 46 of its 48 points down.
const PIN_ANCHOR = { x: 0.5, y: 46 / 48 };

const LEVELS: SeverityLevel[] = ['low', 'moderate', 'high', 'critical'];
const level = (s: string | undefined): SeverityLevel =>
  (LEVELS as string[]).includes(String(s)) ? (s as SeverityLevel) : 'low';

/** Props to spread on a react-native-maps <Marker> so it shows the severity colour. */
export function severityPinProps(severity: SeverityLevel | string | undefined): Partial<MapMarkerProps> {
  const s = level(severity);
  return Platform.OS === 'android'
    ? { pinColor: getMarkerColor(s), tracksViewChanges: false }
    : { image: PIN_IMAGES[s], anchor: PIN_ANCHOR, tracksViewChanges: false };
}
