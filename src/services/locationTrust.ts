/**
 * Guards against false reports when the reporter types a place instead of using GPS.
 *
 * A searched place is only a stand-in for the phone's GPS, so:
 *  - search results are limited to the Cebu City area;
 *  - when the phone has a GPS position, a searched place must be close to it (the reporter
 *    must be where the waste is);
 *  - without GPS, a searched place must be in or near the reporter's own registered barangay;
 *  - only a few reports a day may be sent without GPS;
 *  - a report sent without GPS is marked so officials check the place before approving it.
 */
import { GeoLocation, WasteReport } from '../types';
import { distanceM } from './reportProximity';
import { phDateKey } from '../utils/phTime';

/** The area place search covers (Cebu City and its edges). */
export const SEARCH_AREA = { south: 10.15, north: 10.5, west: 123.7, east: 124.05 };

/** How far (metres) a searched place may be from the phone's own GPS position. */
export const MAX_SEARCH_FROM_GPS_M = 300;

/** How far (metres) from the phone a barangay's centre may be to send the report there. */
export const NEARBY_BARANGAY_M = 2500;

/** Without GPS: how far (metres) from the reporter's own barangay centre a searched place may be. */
export const HOME_AREA_M = 2000;

/** Reports a citizen may send per day without a GPS position. */
export const MAX_UNCONFIRMED_PER_DAY = 2;

/** The reporter's registered barangay, with its centre point. */
export interface HomeBarangay { name: string; lat: number; lng: number }

export const inSearchArea = (lat: number, lng: number): boolean =>
  Number.isFinite(lat) && Number.isFinite(lng)
  && lat >= SEARCH_AREA.south && lat <= SEARCH_AREA.north
  && lng >= SEARCH_AREA.west && lng <= SEARCH_AREA.east;

const formatDistance = (m: number): string => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 10) * 10} m`);

/**
 * Why a searched place can't be used, or null when it can. With a GPS position, the place
 * must be within MAX_SEARCH_FROM_GPS_M of it: you can only report waste where you are.
 */
export function searchedPlaceProblem(
  place: Pick<GeoLocation, 'latitude' | 'longitude'>,
  gps: (Pick<GeoLocation, 'latitude' | 'longitude'> & { accuracy?: number | null }) | null | undefined,
  home?: HomeBarangay | null,
): string | null {
  if (!inSearchArea(place.latitude, place.longitude)) {
    return 'That place is outside Cebu City. CleanStream only takes reports for Cebu City waterways.';
  }
  if (!gps) {
    // No way to check where the phone is: keep it to the reporter's own neighbourhood.
    if (!home) return null;
    const fromHome = distanceM(place.latitude, place.longitude, home.lat, home.lng);
    if (fromHome <= HOME_AREA_M) return null;
    return `Without GPS you can only report places in or near Brgy. ${home.name}, where you registered. `
      + 'To report somewhere else, turn on location (and Wi-Fi) or step outside so your phone can find where you are.';
  }
  const d = distanceM(place.latitude, place.longitude, gps.latitude, gps.longitude);
  // Indoors the phone's fix can be off by hundreds of metres (Wi-Fi/cell positioning): allow
  // for its own stated accuracy, up to 1 km, so a correct place isn't refused.
  const slack = typeof gps.accuracy === 'number' && gps.accuracy > 0 ? Math.min(gps.accuracy, 1000) : 0;
  if (d <= MAX_SEARCH_FROM_GPS_M + slack) return null;
  return `That place is about ${formatDistance(d)} from where your phone is. You can only report waste where you are now. `
    + 'Go to the spot and take the photo there, or use your GPS location.';
}

/** True when the report's location wasn't confirmed by the phone's GPS. */
export const locationUnconfirmed = (loc?: Pick<GeoLocation, 'source' | 'address'> | null): boolean =>
  !!loc && (loc.source === 'search' || loc.source === 'approximate'
    || (!loc.source && !!loc.address?.includes('(approximate')));

/** Barangays whose centre is near the phone's GPS position, nearest first. */
export function barangaysNear<T extends { id: string; name: string; lat: number; lng: number }>(
  gps: Pick<GeoLocation, 'latitude' | 'longitude'>,
  all: T[],
  radiusM = NEARBY_BARANGAY_M,
): T[] {
  return all
    .map((b) => ({ b, d: distanceM(gps.latitude, gps.longitude, b.lat, b.lng) }))
    .filter((x) => x.d <= radiusM)
    .sort((x, y) => x.d - y.d)
    .map((x) => x.b);
}

/** How many of these reports were sent today (Philippine time) without a GPS position. */
export function unconfirmedReportsToday(reports: Pick<WasteReport, 'createdAt' | 'location'>[], now = new Date()): number {
  const today = phDateKey(now);
  return reports.filter((r) => {
    const created = r.createdAt ? new Date(r.createdAt) : null;
    return !!created && !Number.isNaN(created.getTime()) && phDateKey(created) === today && locationUnconfirmed(r.location);
  }).length;
}
