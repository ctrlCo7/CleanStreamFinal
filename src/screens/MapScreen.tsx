import React, { useState, useMemo, useCallback, useEffect, memo } from 'react';
import {
  View,
  Text,
  Image,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import MapView, { Circle, Marker } from 'react-native-maps';
import { useTheme } from '../hooks/useTheme';
import { ThemeColors } from '../constants/theme';
import { RootStackParamList, WasteReport, SeverityLevel } from '../types';
import { BackIcon } from '../components/common/TabIcons';
import { useMapReports } from '../hooks/useMapReports';
import { MapErrorBoundary } from '../components/common/MapErrorBoundary';
import { useMapEngine } from '../hooks/useMapFallback';
import { OsmArea, OsmMapView, OsmMarker } from '../components/common/OsmMapView';
import { severityPinProps } from '../components/map/severityPin';
import { DUPLICATE_RADIUS_M, findHotspots, findPossibleDuplicates, HOTSPOT_RADIUS_M, reportsNear } from '../services/reportProximity';
import { getReportById } from '../services/reportsService';

const HOTSPOT_COLOR = '#DC2626';
// The ring around the one report opened from its details (the 50 m duplicate radius).
const FOCUS_COLOR = '#0F766E';
import { formatVolume } from '../utils/units';
import { nativeMapLook } from '../components/map/mapTheme';
import { useAppSelector } from '../store/hooks';
import {
  getMarkerColor,
  SEVERITY_COLORS,
  SEVERITY_BG,
  SEVERITY_EMOJIS,
  SEVERITY_LABELS,
  ORDERED_SEVERITIES,
  SeverityCount,
  MapRegion,
  regionForPoints,
  isMappablePosition,
  reportSeverity,
} from '../utils/mapUtils';


type Props = NativeStackScreenProps<RootStackParamList, 'Map'>;

const CEBU = {
  latitude: 10.3157,
  longitude: 123.8854,
  latitudeDelta: 0.08,
  longitudeDelta: 0.08,
};

const FILTER_OPTIONS = ['All', 'Critical', 'High', 'Moderate', 'Low'] as const;

// ─── Report pins ──────────────────────────────────────────────────────────────
// Coloured by severity: see severityPin.ts for why Android uses Google Maps' own tinted pin.

// Worse reports are drawn on top of milder ones nearby.
const PIN_Z: Record<SeverityLevel, number> = { low: 1, moderate: 2, high: 3, critical: 4 };

interface SeverityMarkerProps {
  report: WasteReport;
  selected: boolean;
  onSelect: (reportId: string) => void;
}

const SeverityMarker = memo(
  ({ report, selected, onSelect }: SeverityMarkerProps) => (
    <Marker
      coordinate={{ latitude: report.location.latitude, longitude: report.location.longitude }}
      {...severityPinProps(report.severity)}
      zIndex={selected ? 50 : PIN_Z[report.severity] ?? 1}
      onPress={() => onSelect(report.id)}
      accessibilityLabel={`${SEVERITY_LABELS[report.severity] ?? 'Report'} report`}
    />
  ),
  (prev, next) =>
    prev.selected === next.selected &&
    prev.report.severity === next.report.severity &&
    prev.report.location.latitude === next.report.location.latitude &&
    prev.report.location.longitude === next.report.location.longitude,
);

// ─── The tapped report's analysis (a card over the map) ───────────────────────

const STATUS_LABELS: Record<string, string> = {
  pending: 'Waiting for review', verified: 'Verified', assigned: 'Crew assigned', in_progress: 'Cleanup in progress',
  completed: 'Cleaned up', rejected: 'Rejected', cancelled: 'Cancelled',
};

function ReportCard({ report, onOpen, onClose, styles }: {
  report: WasteReport;
  onOpen: (reportId: string) => void;
  onClose: () => void;
  styles: ReturnType<typeof createStyles>;
}) {
  const sev = report.severity;
  const color = getMarkerColor(sev);
  const ai = report.aiAnalysis;
  const hasAi = !!ai && ai.analysisSource !== 'unavailable';
  const waste = ai?.wasteTypes?.[0];
  const barangay = report.location.barangay ?? report.barangay ?? 'Unknown';
  const facts: Array<[string, string]> = hasAi ? [
    ['AI confidence', `${Number(ai.confidence ?? 0).toFixed(0)}%`],
    ['Est. volume', formatVolume(ai.estimatedVolume)],
    ['Hazardous', ai.hazardousDetected ? 'Yes ⚠️' : 'No'],
    ...(ai.cleanupPriority ? [['Priority', ai.cleanupPriority] as [string, string]] : []),
  ] : [];

  return (
    <View style={styles.sheet}>
      <View style={styles.sheetTop}>
        {report.photoURL ? (
          <Image source={{ uri: report.thumbnailURL || report.photoURL }} style={styles.sheetPhoto} resizeMode="cover" />
        ) : (
          <View style={[styles.sheetPhoto, styles.sheetNoPhoto]}><Text style={{ fontSize: 22 }}>🗑️</Text></View>
        )}
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={[styles.sheetBadge, { backgroundColor: SEVERITY_BG[sev] }]}>
            <Text style={[styles.sheetBadgeText, { color }]}>
              {SEVERITY_EMOJIS[sev]} {SEVERITY_LABELS[sev]}
              {hasAi && Number.isFinite(ai.severityScore) ? ` · ${Math.round(ai.severityScore)}/100` : ''}
            </Text>
          </View>
          <Text style={styles.sheetTitle} numberOfLines={1}>
            {hasAi ? (waste ? `${waste.label}${waste.percentage ? ` · ${Math.round(waste.percentage)}%` : ''}` : 'No waste detected') : 'Waste report'}
          </Text>
          <Text style={styles.sheetSub} numberOfLines={1}>📍 {barangay}</Text>
          <Text style={styles.sheetSub} numberOfLines={1}>
            {STATUS_LABELS[report.status] ?? report.status} · {report.reportNumber ?? report.id.slice(0, 12)}
          </Text>
        </View>
        <TouchableOpacity onPress={onClose} style={styles.sheetClose} accessibilityRole="button" accessibilityLabel="Close">
          <Text style={styles.sheetCloseText}>✕</Text>
        </TouchableOpacity>
      </View>

      {hasAi ? (
        <View style={styles.factRow}>
          {facts.map(([k, v]) => (
            <View key={k} style={styles.fact}>
              <Text style={styles.factValue} numberOfLines={1}>{v}</Text>
              <Text style={styles.factLabel} numberOfLines={1}>{k}</Text>
            </View>
          ))}
        </View>
      ) : (
        <Text style={styles.sheetNote}>AI analysis isn't available for this report yet. An official will review the photo.</Text>
      )}
      {hasAi && !!ai.environmentalImpact && (
        <Text style={styles.sheetNote} numberOfLines={2}>{ai.environmentalImpact}</Text>
      )}

      <TouchableOpacity style={styles.sheetBtn} onPress={() => onOpen(report.id)} accessibilityRole="button">
        <Text style={styles.sheetBtnText}>View full report →</Text>
      </TouchableOpacity>
    </View>
  );
}

// ─── Stats bar (4 severity counts, tappable to filter) ───────────────────────

interface StatsBarProps {
  counts: SeverityCount;
  activeFilter: string;
  onFilter: (sev: string) => void;
  styles: ReturnType<typeof createStyles>;
}

const StatsBar = memo(({ counts, activeFilter, onFilter, styles }: StatsBarProps) => (
  <View style={styles.statsBar}>
    {ORDERED_SEVERITIES.map((sev) => {
      const label = sev.charAt(0).toUpperCase() + sev.slice(1);
      const isActive = activeFilter === label;
      return (
        <TouchableOpacity
          key={sev}
          style={[styles.statItem, isActive && { borderColor: SEVERITY_COLORS[sev], borderWidth: 1.5 }]}
          onPress={() => onFilter(isActive ? 'All' : label)}
          activeOpacity={0.75}
        >
          <Text style={[styles.statCount, { color: SEVERITY_COLORS[sev] }]}>{counts[sev]}</Text>
          <View style={[styles.statBar, { backgroundColor: SEVERITY_COLORS[sev] }]} />
          <Text style={styles.statLabel}>{label}</Text>
        </TouchableOpacity>
      );
    })}
  </View>
));

// ─── Legend overlay ───────────────────────────────────────────────────────────

const MapLegend = memo(({ styles }: { styles: ReturnType<typeof createStyles> }) => (
  <View style={styles.legend}>
    <Text style={styles.legendTitle}>Legend</Text>
    {ORDERED_SEVERITIES.map((sev) => (
      <View key={sev} style={styles.legendItem}>
        <Text style={styles.legendEmoji}>{SEVERITY_EMOJIS[sev]}</Text>
        <Text style={styles.legendText}>{SEVERITY_LABELS[sev]}</Text>
      </View>
    ))}
    <View style={styles.legendItem}>
      <View style={[styles.legendRing, { borderColor: HOTSPOT_COLOR }]} />
      <Text style={styles.legendText}>Hotspot (3+ in 100 m)</Text>
    </View>
  </View>
));

// ─── Screen ───────────────────────────────────────────────────────────────────

export default function MapScreen({ navigation, route }: Props) {
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { reports, loading, counts, total, error: reportsError, hiddenCount } = useMapReports();
  const [filter, setFilter] = useState('All');

  // Opened from a report's details: show only that report, highlighted, until "Show all reports".
  const focusId = route.params?.focusReport;
  const [showAll, setShowAll] = useState(false);
  const focusing = !!focusId && !showAll;
  const [fetchedFocus, setFetchedFocus] = useState<WasteReport | null>(null);
  const focusReport = useMemo(
    () => (focusId ? reports.find((r) => r.id === focusId) ?? fetchedFocus : null),
    [focusId, reports, fetchedFocus],
  );
  useEffect(() => {
    // A cleaned-up report is not among the live pins: load it on its own.
    if (!focusId || loading || reports.some((r) => r.id === focusId)) return;
    let alive = true;
    getReportById(focusId)
      .then((r) => {
        if (alive && r && isMappablePosition(r.location?.latitude, r.location?.longitude)) {
          setFetchedFocus({ ...r, severity: reportSeverity(r) });
        }
      })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [focusId, loading, reports]);
  const viewer = useAppSelector((s) => s.auth.user);
  const mapRef = React.useRef<MapView>(null);

  // Frame the reports when the map opens: the default Cebu City view can leave a barangay's
  // pins (e.g. in the uplands) just off screen. Worked out once, so the user's panning sticks.
  const [reportsView, setReportsView] = useState<MapRegion | null>(null);
  const [framedFor, setFramedFor] = useState('');
  useEffect(() => {
    if (focusing) {
      if (!focusReport || framedFor === `focus:${focusReport.id}`) return;
      setReportsView({ latitude: focusReport.location.latitude, longitude: focusReport.location.longitude, latitudeDelta: 0.006, longitudeDelta: 0.006 });
      setFramedFor(`focus:${focusReport.id}`);
      return;
    }
    if (framedFor === 'all' || loading || reports.length === 0) return;
    setReportsView(regionForPoints(reports.map((r) => ({ latitude: r.location.latitude, longitude: r.location.longitude }))));
    setFramedFor('all');
  }, [focusing, focusReport, framedFor, loading, reports]);
  const [nativeReady, setNativeReady] = useState(false);
  // Expo Go and dev builds only (__DEV__): a one-line diagnostic of where the pins go.
  const [osmDebug, setOsmDebug] = useState('');
  useEffect(() => {
    if (nativeReady && reportsView) mapRef.current?.animateToRegion(reportsView, 500);
  }, [nativeReady, reportsView]);

  // Google Maps / Apple Maps, or OpenFreeMap on Huawei phones and when the native map can't start.
  const { engine, onReady: onMapReadyEngine, onError: onMapError } = useMapEngine();
  const useFallbackMap = engine === 'osm';

  // Filtered marker list — recomputed only when reports or filter change
  const filtered = useMemo(() => {
    if (focusing) return focusReport ? [focusReport] : [];
    if (filter === 'All') return reports;
    const lower = filter.toLowerCase() as SeverityLevel;
    return reports.filter((r) => r.severity === lower);
  }, [reports, filter, focusing, focusReport]);

  // Stable navigation callback — prevents SeverityMarker re-renders from function identity change
  const handleNavigate = useCallback(
    (reportId: string) => {
      navigation.navigate('CitizenDetail', { reportId } as never);
    },
    [navigation],
  );

  const handleFilter = useCallback((val: string) => setFilter(val), []);

  // The tapped pin's report, shown in a card over the map (looked up live, so it updates).
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = useMemo(() => filtered.find((r) => r.id === selectedId) ?? null, [filtered, selectedId]);
  const handleSelect = useCallback((reportId: string) => setSelectedId(reportId), []);

  // Dumping hotspots, live: 3+ open reports within 100 m in the last 90 days (reportProximity.ts).
  const hotspots = useMemo(() => findHotspots(reports.map((r) => ({
    id: r.id, latitude: r.location.latitude, longitude: r.location.longitude, status: r.status,
    createdAt: new Date(r.createdAt), approximate: !!r.location.address?.includes('(approximate'),
  }))), [reports]);
  const points = useMemo(() => reports.map((r) => ({
    id: r.id, latitude: r.location.latitude, longitude: r.location.longitude, status: r.status,
    createdAt: new Date(r.createdAt), approximate: !!r.location.address?.includes('(approximate'),
  })), [reports]);
  // Possibly the same pile reported more than once: open reports within 50 m, filed within 24 h.
  const duplicateIds = useMemo(() => findPossibleDuplicates(points), [points]);
  // In focus mode: the other open reports within 50 m of this one.
  const nearFocus = useMemo(() => {
    if (!focusReport) return [];
    const self = points.find((p) => p.id === focusReport.id) ?? {
      id: focusReport.id, latitude: focusReport.location.latitude, longitude: focusReport.location.longitude,
      status: focusReport.status, createdAt: new Date(focusReport.createdAt),
    };
    return reportsNear(self, points);
  }, [focusReport, points]);
  const visibleHotspots = focusing ? [] : hotspots;
  const osmAreas: OsmArea[] = useMemo(
    () => focusing && focusReport
      ? [{ id: 'focus', latitude: focusReport.location.latitude, longitude: focusReport.location.longitude, radiusM: DUPLICATE_RADIUS_M, color: FOCUS_COLOR }]
      : hotspots.map((h, i) => ({ id: `hs${i}`, latitude: h.latitude, longitude: h.longitude, radiusM: HOTSPOT_RADIUS_M, color: HOTSPOT_COLOR })),
    [hotspots, focusing, focusReport],
  );

  const osmMarkers: OsmMarker[] = useMemo(
    () =>
      filtered.map((report) => ({
        id: report.id,
        latitude: report.location.latitude,
        longitude: report.location.longitude,
        color: getMarkerColor(report.severity),
        glow: report.severity === 'critical' || report.severity === 'high',
        // No popup: tapping the pin opens the same report card as on Google/Apple maps.
      })),
    [filtered],
  );

  return (
    <SafeAreaView style={styles.container}>
      {/* ── Header ── */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <BackIcon />
        </TouchableOpacity>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Text style={styles.headerTitle}>Waste Map</Text>
          {/* Everyone only sees their own barangay's reports. */}
          <Text style={{ fontSize: 12, color: colors.textMuted }} numberOfLines={1}>
            {focusing ? `Report ${focusReport?.reportNumber ?? ''}`.trim() : viewer?.role === 'citizen' ? 'Your reports only' : viewer?.barangay ? `Brgy. ${viewer.barangay}` : 'No barangay on your account'}
          </Text>
        </View>
        <View style={{ width: 34 }} />
      </View>

      {focusing ? (
        <View style={styles.focusBar}>
          <View style={{ flex: 1 }}>
            <Text style={styles.focusTitle}>Only this report is shown</Text>
            <Text style={styles.focusSub}>
              {nearFocus.length === 0
                ? `No other open report within ${DUPLICATE_RADIUS_M} m.`
                : `${nearFocus.length} other open report${nearFocus.length === 1 ? '' : 's'} within ${DUPLICATE_RADIUS_M} m: possibly the same waste.`}
            </Text>
          </View>
          <TouchableOpacity style={styles.focusBtn} onPress={() => setShowAll(true)} accessibilityRole="button">
            <Text style={styles.focusBtnText}>Show all</Text>
          </TouchableOpacity>
        </View>
      ) : (<>
      {/* ── Severity filter chips ── */}
      <View style={styles.filterBar}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
        >
          {FILTER_OPTIONS.map((opt) => (
            <TouchableOpacity
              key={opt}
              style={[styles.filterChip, filter === opt && styles.filterChipActive]}
              onPress={() => setFilter(opt)}
            >
              <Text style={[styles.filterChipText, filter === opt && styles.filterChipTextActive]}>
                {opt}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {/* ── Severity counts (above map) ── */}
      <StatsBar counts={counts} activeFilter={filter} onFilter={handleFilter} styles={styles} />

      {/* ── Possible duplicates and hotspots (by distance) ── */}
      <View style={styles.radiusRow}>
        <Text style={styles.radiusText}>
          <Text style={styles.radiusCount}>{duplicateIds.size}</Text> possible duplicate{duplicateIds.size === 1 ? '' : 's'} (within {DUPLICATE_RADIUS_M} m, same day)
        </Text>
        <Text style={styles.radiusText}>
          <Text style={[styles.radiusCount, { color: HOTSPOT_COLOR }]}>{hotspots.length}</Text> hotspot{hotspots.length === 1 ? '' : 's'} (3+ within {HOTSPOT_RADIUS_M} m)
        </Text>
      </View>
      </>)}

      {/* ── Map ── */}
      <View style={styles.mapContainer}>
        {Platform.OS === 'web' ? (
          <View style={styles.webFallback}>
            <Text style={styles.webFallbackTitle}>Map isn't available on web</Text>
            <Text style={styles.webFallbackText}>
              Open CleanStream on iOS or Android (Expo Go or a dev build) to view the live waste map.
            </Text>
          </View>
        ) : useFallbackMap ? (
          <OsmMapView
            region={CEBU}
            markers={osmMarkers}
            areas={osmAreas}
            onMarkerPress={handleSelect}
            fitRegion={reportsView}
            onDebug={setOsmDebug}
            style={styles.map}
          />
        ) : (
          <MapErrorBoundary onError={onMapError}>
            <MapView
              ref={mapRef}
              // Google Maps with CleanStream's style on Android, matching Apple Maps on iOS.
              {...nativeMapLook(isDark)}
              style={styles.map}
              initialRegion={CEBU}
              showsUserLocation
              showsMyLocationButton={false}
              moveOnMarkerPress={false}
              onMapReady={() => { onMapReadyEngine(); setNativeReady(true); }}
              // Tapping the map (not a pin) closes the report card. iOS also reports pin taps here.
              onPress={(e) => { if (e.nativeEvent.action !== 'marker-press') setSelectedId(null); }}
            >
              {filtered.map((report) => (
                <SeverityMarker
                  key={report.id}
                  report={report}
                  selected={report.id === selectedId}
                  onSelect={handleSelect}
                />
              ))}
              {focusing && focusReport && (
                <Circle
                  center={{ latitude: focusReport.location.latitude, longitude: focusReport.location.longitude }}
                  radius={DUPLICATE_RADIUS_M}
                  strokeColor={FOCUS_COLOR}
                  strokeWidth={2}
                  fillColor="rgba(15,118,110,0.18)"
                  zIndex={0}
                />
              )}
              {visibleHotspots.map((h, i) => (
                <Circle
                  key={`hs${i}-${h.count}`}
                  center={{ latitude: h.latitude, longitude: h.longitude }}
                  radius={HOTSPOT_RADIUS_M}
                  strokeColor={HOTSPOT_COLOR}
                  strokeWidth={2}
                  fillColor="rgba(220,38,38,0.16)"
                  zIndex={0}
                />
              ))}
            </MapView>
          </MapErrorBoundary>
        )}

        {/* Loading overlay */}
        {Platform.OS !== 'web' && loading && (
          <View style={styles.loadingOverlay}>
            <ActivityIndicator size="large" color={colors.teal} />
            <Text style={styles.loadingText}>Loading map data…</Text>
          </View>
        )}

        {/* Legend, or the tapped report's analysis in its place */}
        {selected ? (
          <ReportCard report={selected} onOpen={handleNavigate} onClose={() => setSelectedId(null)} styles={styles} />
        ) : (
          <MapLegend styles={styles} />
        )}

        {/* Why the map is empty, instead of a silent "0 reports" */}
        {!loading && !focusing && (reportsError || total === 0) && !selected && (
          <View style={[styles.mapNote, reportsError ? styles.mapNoteError : null]}>
            <Text style={[styles.mapNoteText, reportsError ? styles.mapNoteErrorText : null]}>
              {reportsError
                ?? (viewer?.role === 'citizen'
                  ? `You have no open reports on the map.${hiddenCount > 0 ? ` ${hiddenCount} of yours ${hiddenCount === 1 ? 'is' : 'are'} hidden (cleaned up, or no usable location).` : ''} Reports you file appear here.`
                  : viewer?.barangayId
                  ? `No open reports in Brgy. ${viewer.barangay ?? 'your barangay'} right now.${hiddenCount > 0 ? ` ${hiddenCount} report${hiddenCount === 1 ? ' is' : 's are'} hidden (cleaned up, or no usable location).` : ''} New reports appear here as they come in.`
                  : 'Your account has no barangay, so there are no barangay reports to show. Your own reports still appear here.')}
            </Text>
          </View>
        )}

        {__DEV__ && (
          <View style={styles.debugBox} pointerEvents="none">
            <Text style={styles.debugText}>
              {`DEV · ${Platform.OS} · map: ${engine === 'osm' ? 'OpenFreeMap (backup)' : Platform.OS === 'ios' ? 'Apple Maps' : 'Google Maps'}${engine === 'native' ? (nativeReady ? ', ready' : ', not ready yet') : ''}`}
              {`\nreports ${total} · pins ${filtered.length} · hidden ${hiddenCount}${filtered[0] ? ` · first ${filtered[0].location.latitude.toFixed(4)}, ${filtered[0].location.longitude.toFixed(4)} (${filtered[0].severity})` : ''}`}
              {reportsView ? `\nframed ${reportsView.latitude.toFixed(3)}, ${reportsView.longitude.toFixed(3)} ±${reportsView.latitudeDelta.toFixed(3)}` : '\nnot framed yet'}
              {osmDebug ? `\n${osmDebug}` : ''}
            </Text>
          </View>
        )}

        {/* Live badge: the map updates as reports come in */}
        <View style={styles.liveBadge}>
          <View style={styles.liveDot} />
          <Text style={styles.liveText}>
            Live
          </Text>
        </View>

        {/* Back to the reports, or Cebu City (Google/Apple maps; the OpenStreetMap view has its own zoom buttons) */}
        {engine === 'native' && Platform.OS !== 'web' && !selected && (
          <TouchableOpacity
            style={styles.recenterBtn}
            onPress={() => mapRef.current?.animateToRegion(reportsView ?? CEBU, 600)}
            accessibilityRole="button"
            accessibilityLabel="Show all reports"
          >
            <Text style={styles.recenterIcon}>⌖</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* ── Bottom summary bar ── */}
      <View style={styles.bottomBar}>
        <Text style={styles.bottomTotal}>
          {focusing ? `1 of ${total} report${total !== 1 ? 's' : ''} shown` : `${filtered.length} of ${total} report${total !== 1 ? 's' : ''} shown`}
          {!focusing && hotspots.length > 0 ? ` · ${hotspots.length} hotspot${hotspots.length === 1 ? '' : 's'}` : ''}
        </Text>
        <Text style={styles.bottomSub}>Live · cleaned-up sites drop off</Text>
      </View>
    </SafeAreaView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const createStyles = (Colors: ThemeColors) => StyleSheet.create({
  container:  { flex: 1, backgroundColor: Colors.grayBg },

  // One report opened from its details
  focusBar: {
    backgroundColor: Colors.tealLight, flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 0.5, borderBottomColor: Colors.border,
  },
  focusTitle: { fontSize: 13, fontWeight: '600', color: Colors.tealDark },
  focusSub: { fontSize: 11, color: Colors.textMuted, marginTop: 2 },
  focusBtn: { backgroundColor: Colors.teal, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6 },
  focusBtnText: { color: '#fff', fontSize: 12, fontWeight: '600' },

  // Possible duplicates / hotspots counts
  radiusRow: {
    flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 6,
    paddingHorizontal: 14, paddingBottom: 8, backgroundColor: Colors.white,
  },
  radiusText: { fontSize: 11, color: Colors.textMuted },
  radiusCount: { fontWeight: '700', color: Colors.purpleText },

  // Header
  header: {
    backgroundColor: Colors.white,
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 0.5,
    borderBottomColor: Colors.border,
  },
  headerTitle: { fontSize: 16, fontWeight: '600', color: Colors.textPrimary },
  backBtn: {
    width: 34, height: 34, borderRadius: 17,
    backgroundColor: Colors.grayBg,
    alignItems: 'center', justifyContent: 'center',
  },

  // Filter chips
  filterBar: {
    backgroundColor: Colors.white,
    borderBottomWidth: 0.5,
    borderBottomColor: Colors.border,
  },
  filterRow:      { gap: 6, padding: 8, paddingHorizontal: 12 },
  filterChip: {
    paddingHorizontal: 12, paddingVertical: 5,
    borderRadius: 20, borderWidth: 0.5,
    borderColor: Colors.border, backgroundColor: Colors.white,
  },
  filterChipActive: { backgroundColor: Colors.teal, borderColor: Colors.teal },
  filterChipText:       { fontSize: 11, color: Colors.textMuted },
  filterChipTextActive: { color: '#fff', fontWeight: '600' },

  // Stats bar
  statsBar: {
    flexDirection: 'row',
    backgroundColor: Colors.white,
    borderBottomWidth: 0.5,
    borderBottomColor: Colors.border,
    paddingHorizontal: 8,
    paddingVertical: 8,
    gap: 6,
  },
  statItem: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: Colors.grayBg,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  statCount: { fontSize: 18, fontWeight: '700', lineHeight: 22 },
  statBar:   { height: 3, width: '60%', borderRadius: 2, marginVertical: 2 },
  statLabel: { fontSize: 9, color: Colors.textMuted, fontWeight: '500', textTransform: 'uppercase', letterSpacing: 0.3 },

  // Map
  mapContainer: { flex: 1, position: 'relative' },
  map:          { flex: 1 },
  webFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    backgroundColor: Colors.grayBg,
    gap: 8,
  },
  webFallbackTitle: { fontSize: 15, fontWeight: '700', color: Colors.textPrimary, textAlign: 'center' },
  webFallbackText:  { fontSize: 12, color: Colors.textMuted, textAlign: 'center', lineHeight: 18 },

  // Report card (tapped pin)
  sheet: {
    position: 'absolute', left: 10, right: 10, bottom: 12,
    backgroundColor: Colors.surface, borderRadius: 18, padding: 12, gap: 10,
    shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 12, elevation: 8,
  },
  sheetTop: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  sheetPhoto: { width: 76, height: 76, borderRadius: 12, backgroundColor: Colors.grayBg },
  sheetNoPhoto: { alignItems: 'center', justifyContent: 'center' },
  sheetBadge: { alignSelf: 'flex-start', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3, marginBottom: 4 },
  sheetBadgeText: { fontSize: 11, fontWeight: '800' },
  sheetTitle: { fontSize: 15, fontWeight: '700', color: Colors.textPrimary },
  sheetSub: { fontSize: 11, color: Colors.textMuted, marginTop: 2 },
  sheetClose: { width: 30, height: 30, borderRadius: 15, backgroundColor: Colors.grayBg, alignItems: 'center', justifyContent: 'center' },
  sheetCloseText: { fontSize: 13, fontWeight: '800', color: Colors.textPrimary },
  factRow: { flexDirection: 'row', gap: 6 },
  fact: { flex: 1, backgroundColor: Colors.grayBg, borderRadius: 10, paddingVertical: 7, paddingHorizontal: 6, alignItems: 'center' },
  factValue: { fontSize: 13, fontWeight: '800', color: Colors.textPrimary },
  factLabel: { fontSize: 9, color: Colors.textMuted, marginTop: 1, textTransform: 'uppercase', letterSpacing: 0.3 },
  sheetNote: { fontSize: 11, color: Colors.textSecondary, lineHeight: 16 },
  sheetBtn: { backgroundColor: Colors.teal, borderRadius: 12, paddingVertical: 11, alignItems: 'center' },
  sheetBtnText: { color: '#fff', fontWeight: '700', fontSize: 13 },

  // Empty / error note over the map
  mapNote: {
    position: 'absolute', top: 56, left: 12, right: 12, borderRadius: 12, padding: 10,
    backgroundColor: 'rgba(255,255,255,0.96)',
    shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.12, shadowRadius: 6, elevation: 3,
  },
  mapNoteError: { backgroundColor: '#FEF2F2' },
  mapNoteText: { fontSize: 12, color: '#1A1A18', lineHeight: 17 },
  mapNoteErrorText: { color: '#A32D2D', fontWeight: '600' },

  // Legend
  legend: {
    position: 'absolute', bottom: 16, left: 12,
    backgroundColor: 'rgba(255,255,255,0.96)',
    borderRadius: 16, padding: 12,
    gap: 5,
    shadowColor: '#000', shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12, shadowRadius: 8, elevation: 3,
  },
  // Legend's background is a fixed light overlay regardless of theme, so its
  // text stays a fixed dark color too (Colors.textMuted/textPrimary would go
  // near-white in dark mode and disappear against it).
  legendTitle: { fontSize: 9, fontWeight: '700', color: '#6B6A64', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 2 },
  legendItem:  { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendEmoji: { fontSize: 11 },
  legendRing:  { width: 12, height: 12, borderRadius: 6, borderWidth: 2, backgroundColor: 'rgba(220,38,38,0.16)' },
  legendText:  { fontSize: 10, color: '#1A1A18', fontWeight: '500' },

  // Live badge
  liveBadge: {
    position: 'absolute', top: 12, right: 12,
    flexDirection: 'row', alignItems: 'center', gap: 5,
    backgroundColor: 'rgba(255,255,255,0.95)',
    borderRadius: 20, paddingHorizontal: 11, paddingVertical: 6,
    shadowColor: '#000', shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1, shadowRadius: 6, elevation: 3,
  },
  liveDot:  { width: 7, height: 7, borderRadius: 3.5, backgroundColor: '#22C55E' },
  debugBox: { position: 'absolute', top: 44, left: 8, right: 8, backgroundColor: 'rgba(0,0,0,0.72)', borderRadius: 8, padding: 6, zIndex: 50 },
  debugText: { color: '#fff', fontSize: 10, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', lineHeight: 14 },
  recenterBtn: {
    position: 'absolute', right: 12, bottom: 16, width: 46, height: 46, borderRadius: 23,
    backgroundColor: 'rgba(255,255,255,0.97)', alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.18, shadowRadius: 8, elevation: 5,
  },
  recenterIcon: { fontSize: 24, color: '#0F6E56', marginTop: -2 },
  // Same fixed-light-overlay reasoning as the legend above.
  liveText: { fontSize: 11, fontWeight: '600', color: '#1A1A18' },

  // Loading overlay
  loadingOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(255,255,255,0.85)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    zIndex: 10,
  },
  loadingText: { fontSize: 13, color: Colors.textMuted },

  // Bottom bar
  bottomBar: {
    backgroundColor: Colors.white,
    paddingHorizontal: 16,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 0.5,
    borderTopColor: Colors.border,
  },
  bottomTotal: { fontSize: 12, fontWeight: '600', color: Colors.textPrimary },
  bottomSub:   { fontSize: 10, color: Colors.textMuted },
});
