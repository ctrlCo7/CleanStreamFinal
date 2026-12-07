import React, { useMemo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Platform } from 'react-native';
import MapView, { Marker } from 'react-native-maps';
import { useTheme } from '../../hooks/useTheme';
import { MapErrorBoundary } from './MapErrorBoundary';
import { OsmMapView, OsmMarker } from './OsmMapView';
import { useMapEngine } from '../../hooks/useMapFallback';
import { nativeMapLook } from '../map/mapTheme';
import { severityPinProps } from '../map/severityPin';
import { getMarkerColor, isMappablePosition } from '../../utils/mapUtils';



interface HotspotPin {
  id: string;
  latitude: number;
  longitude: number;
  severity: 'critical' | 'high' | 'moderate' | 'low';
}

/** Same colours as the full map and its legend; unknown severities still get a colour. */
function PreviewPin({ pin }: { pin: HotspotPin }) {
  return (
    <Marker
      coordinate={{ latitude: pin.latitude, longitude: pin.longitude }}
      {...severityPinProps(pin.severity)}
    />
  );
}

interface MapPreviewProps {
  pins?: HotspotPin[];
  onPress?: () => void;
  height?: number;
  tagText?: string;
  accentColor?: string;
  /** Where the preview opens (default: Cebu City). */
  region?: { latitude: number; longitude: number; latitudeDelta: number; longitudeDelta: number };
}

const CEBU_REGION = {
  latitude: 10.3157,
  longitude: 123.8854,
  latitudeDelta: 0.08,
  longitudeDelta: 0.06,
};

export function MapPreview({
  pins: allPins = [],
  onPress,
  height = 130,
  tagText = 'Live hotspot map · Tap to expand',
  accentColor,
  region = CEBU_REGION,
}: MapPreviewProps) {
  const { colors, isDark } = useTheme();
  // Only real positions in the Philippines: one broken position must not blank the preview.
  const pins = useMemo(() => allPins.filter((p) => isMappablePosition(p.latitude, p.longitude)), [allPins]);
  const resolvedAccent = accentColor ?? colors.tealDark;

  // Google Maps / Apple Maps, or OpenFreeMap on Huawei phones and when the native map can't start.
  const { engine, onReady, onError } = useMapEngine();
  const useFallbackMap = engine === 'osm';

  const osmMarkers: OsmMarker[] = useMemo(
    () =>
      pins.map((pin) => ({
        id: pin.id,
        latitude: pin.latitude,
        longitude: pin.longitude,
        color: getMarkerColor(pin.severity),
      })),
    [pins],
  );

  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.9}>
      <View style={[styles.container, { height, backgroundColor: isDark ? colors.grayMid : '#D4EFE4' }]}>
        {Platform.OS !== 'web' && (
          useFallbackMap ? (
            <OsmMapView
              region={region}
              markers={osmMarkers}
              interactive={false}
              style={StyleSheet.absoluteFill}
            />
          ) : (
            <MapErrorBoundary onError={onError}>
              <MapView
                style={StyleSheet.absoluteFill}
                // Google Maps with CleanStream's style on Android, matching Apple Maps on iOS.
                {...nativeMapLook(isDark)}
                initialRegion={region}
                scrollEnabled={false}
                zoomEnabled={false}
                pitchEnabled={false}
                rotateEnabled={false}
                onMapReady={onReady}
              >
                {pins.map((pin) => <PreviewPin key={pin.id} pin={pin} />)}
              </MapView>
            </MapErrorBoundary>
          )
        )}
        <View style={[styles.tag, { position: 'absolute', bottom: 8, left: 10, backgroundColor: isDark ? 'rgba(30,30,29,0.88)' : 'rgba(255,255,255,0.88)' }]}>
          <Text style={[styles.tagText, { color: resolvedAccent }]}>{tagText}</Text>
        </View>
        <View style={[styles.gpsBadge, { backgroundColor: isDark ? 'rgba(30,30,29,0.9)' : 'rgba(255,255,255,0.9)' }]}>
          <Text style={[styles.gpsText, { color: resolvedAccent }]}>📍 Mobile GPS</Text>
        </View>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: 14,
    overflow: 'hidden',
    position: 'relative',
  },
  tag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  tagText: {
    fontSize: 10,
    fontWeight: '500',
  },
  gpsBadge: {
    position: 'absolute',
    top: 8,
    right: 10,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  gpsText: {
    fontSize: 9,
    fontWeight: '500',
  },
});
