import { SeverityLevel } from '../types';

// ─── Spec-exact severity colours ─────────────────────────────────────────────
// AI Score 0–24 → low | 25–49 → moderate | 50–74 → high | 75–100 → critical
// (the same thresholds as the on-device AI, wasteAnalysis.ts, and the Cloud Functions)

export const SEVERITY_COLORS: Record<SeverityLevel, string> = {
  low:      '#22C55E',
  moderate: '#EAB308',
  high:     '#F97316',
  critical: '#EF4444',
};

export const SEVERITY_BG: Record<SeverityLevel, string> = {
  low:      '#F0FDF4',
  moderate: '#FEFCE8',
  high:     '#FFF7ED',
  critical: '#FEF2F2',
};

export const SEVERITY_EMOJIS: Record<SeverityLevel, string> = {
  low:      '🟢',
  moderate: '🟡',
  high:     '🟠',
  critical: '🔴',
};

export const SEVERITY_LABELS: Record<SeverityLevel, string> = {
  low:      'Low Risk',
  moderate: 'Moderate Risk',
  high:     'High Risk',
  critical: 'Critical Risk',
};

const SEVERITY_RANK: Record<SeverityLevel, number> = {
  low: 0, moderate: 1, high: 2, critical: 3,
};

/**
 * Returns the hex marker colour for a severity level.
 * Falls back to low (green) for unknown/missing values.
 */
export function getMarkerColor(severity: SeverityLevel | string | undefined): string {
  if (!severity) return SEVERITY_COLORS.low;
  return SEVERITY_COLORS[severity as SeverityLevel] ?? SEVERITY_COLORS.low;
}

/**
 * Derives the AI severity level from a numeric score (0–100).
 * The SAME thresholds as the on-device AI (wasteAnalysis.ts) and the Cloud Functions
 * computeSeverity: 75+ critical, 50+ high, 25+ moderate. (This used to say 76/51/26, so a
 * score of exactly 75, 50 or 25 got a different level here than from the AI.)
 */
export function severityFromScore(score: number): SeverityLevel {
  if (score >= 75) return 'critical';
  if (score >= 50) return 'high';
  if (score >= 25) return 'moderate';
  return 'low';
}

const LEVELS: SeverityLevel[] = ['low', 'moderate', 'high', 'critical'];

/**
 * A report's severity, read defensively so every pin gets a colour: the saved `severity`
 * (any letter case, e.g. "High"), else the AI's own level, else its 0–100 score, else 'low'.
 */
export function reportSeverity(r: {
  severity?: unknown;
  aiAnalysis?: { severityLevel?: unknown; severityScore?: unknown } | null;
}): SeverityLevel {
  for (const v of [r.severity, r.aiAnalysis?.severityLevel]) {
    const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
    if ((LEVELS as string[]).includes(s)) return s as SeverityLevel;
  }
  const score = Number(r.aiAnalysis?.severityScore);
  return Number.isFinite(score) ? severityFromScore(score) : 'low';
}

/**
 * For a cluster of reports, returns the colour of the highest-severity member.
 * Ensures a cluster containing any critical report is always red.
 */
export function getClusterColor(severities: Array<SeverityLevel | string | undefined>): string {
  if (severities.length === 0) return SEVERITY_COLORS.low;
  const highest = severities.reduce<SeverityLevel>((acc, sev) => {
    const s = (sev as SeverityLevel) || 'low';
    return (SEVERITY_RANK[s] ?? 0) > (SEVERITY_RANK[acc] ?? 0) ? s : acc;
  }, 'low');
  return SEVERITY_COLORS[highest];
}

// ─── Analytics helpers ────────────────────────────────────────────────────────

export interface SeverityCount {
  low:      number;
  moderate: number;
  high:     number;
  critical: number;
}

export const ZERO_COUNTS: SeverityCount = { low: 0, moderate: 0, high: 0, critical: 0 };

export function countBySeverity(
  severities: Array<SeverityLevel | string | undefined>,
): SeverityCount {
  const counts: SeverityCount = { ...ZERO_COUNTS };
  severities.forEach((s) => {
    const level = (s || 'low') as SeverityLevel;
    if (level in counts) counts[level]++;
  });
  return counts;
}

export const ORDERED_SEVERITIES: SeverityLevel[] = ['critical', 'high', 'moderate', 'low'];

// ─── Where pins can go ─────────────────────────────────────────────────────────

/** The Philippines, with a margin. A report outside it has a broken or test position. */
const PH_BOUNDS = { minLat: 4, maxLat: 22, minLng: 116, maxLng: 128 };

/**
 * Whether a report's position can be shown on the map: real numbers, a possible place on Earth
 * and inside the Philippines. One impossible position (e.g. latitude and longitude swapped)
 * makes the OpenStreetMap map stop drawing every pin, and Apple Maps refuses it too.
 */
export function isMappablePosition(latitude: unknown, longitude: unknown): boolean {
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return false;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return false;
  return latitude >= PH_BOUNDS.minLat && latitude <= PH_BOUNDS.maxLat
    && longitude >= PH_BOUNDS.minLng && longitude <= PH_BOUNDS.maxLng;
}

export interface MapRegion { latitude: number; longitude: number; latitudeDelta: number; longitudeDelta: number }

/**
 * The view that shows every pin, with some room around them. One pin (or pins on one spot)
 * gets a street-level view instead of an extreme zoom. Null when there are no points.
 */
export function regionForPoints(points: Array<{ latitude: number; longitude: number }>, minDelta = 0.02): MapRegion | null {
  if (points.length === 0) return null;
  const lats = points.map((p) => p.latitude);
  const lngs = points.map((p) => p.longitude);
  const minLat = Math.min(...lats), maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs), maxLng = Math.max(...lngs);
  return {
    latitude: (minLat + maxLat) / 2,
    longitude: (minLng + maxLng) / 2,
    latitudeDelta: Math.max(minDelta, (maxLat - minLat) * 1.4),
    longitudeDelta: Math.max(minDelta, (maxLng - minLng) * 1.4),
  };
}
