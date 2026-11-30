import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { WebView, WebViewMessageEvent } from './WebViewCompat';
import { useTheme } from '../../hooks/useTheme';
import { teardropPinHtml } from '../map/mapIconsHtml';
import { mapHead, mapInitJs, zoomForDelta } from '../map/openFreeMap';

export interface OsmMapRegion {
  latitude: number;
  longitude: number;
  latitudeDelta: number;
  longitudeDelta: number;
}

export interface OsmMarker {
  id: string;
  latitude: number;
  longitude: number;
  color: string;
  glow?: boolean;
  /** Pre-built popup HTML (already escaped). Omit for a plain, popup-less pin. */
  popupHtml?: string;
}

/** A shaded circle on the map (e.g. a dumping hotspot). */
export interface OsmArea { id: string; latitude: number; longitude: number; radiusM: number; color: string }

interface OsmMapViewProps {
  region: OsmMapRegion;
  markers: OsmMarker[];
  areas?: OsmArea[];
  onMarkerPress?: (id: string) => void;
  /** Once set, the map frames this region (the first time only, so the user's panning sticks). */
  fitRegion?: OsmMapRegion | null;
  /** Development only: progress and errors from the map page, for an on-screen diagnostic. */
  onDebug?: (text: string) => void;
  /** Pan/zoom/tap enabled. Set false for a static preview widget. */
  interactive?: boolean;
  style?: StyleProp<ViewStyle>;
}

export const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const markersPayload = (markers: OsmMarker[]) =>
  markers.map((m) => ({
    id: m.id, latitude: m.latitude, longitude: m.longitude,
    html: teardropPinHtml(m.color, !!m.glow), popupHtml: m.popupHtml ?? null,
  }));

const buildHtml = (region: OsmMapRegion, interactive: boolean, dark: boolean): string => `<!DOCTYPE html>
<html><head>${mapHead(dark)}</head>
<body><div id="map"></div>
<script>
  ${mapInitJs({ dark, latitude: region.latitude, longitude: region.longitude, zoom: zoomForDelta(region.longitudeDelta), interactive })}

  // Development diagnostics: page errors and pin counts go back to the app (shown in dev builds only).
  window.onerror = function (msg) { csPost('err:' + msg); };

  // Report pins: added, moved or removed by id, so updates never reload the map.
  var pins = {};
  window.csSetMarkers = function (list) {
    var seen = {};
    list.forEach(function (m) {
      // Each pin on its own: one impossible position must never stop the others being drawn.
      if (!(Math.abs(m.latitude) <= 90 && Math.abs(m.longitude) <= 180)) return;
      try {
        seen[m.id] = true;
        var p = pins[m.id];
        if (!p || p.html !== m.html) {
          if (p) p.marker.remove();
          var el = document.createElement('div');
          el.innerHTML = m.html;
          var marker = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([m.longitude, m.latitude]);
          if (m.popupHtml) marker.setPopup(new maplibregl.Popup({ offset: 36, maxWidth: '240px' }).setHTML(m.popupHtml));
          else if (${interactive ? 'true' : 'false'}) el.addEventListener('click', function () { csPost('pin:' + m.id); });
          marker.addTo(map);
          pins[m.id] = { marker: marker, html: m.html };
        } else {
          p.marker.setLngLat([m.longitude, m.latitude]);
        }
      } catch (e) { delete seen[m.id]; }
    });
    Object.keys(pins).forEach(function (id) { if (!seen[id]) { pins[id].marker.remove(); delete pins[id]; } });
    csPost('drawn:' + Object.keys(pins).length + '/' + list.length);
  };

  // Shaded circles (hotspots), drawn under the pins; re-added whenever a style loads.
  var areasData = { type: 'FeatureCollection', features: [] };
  function circle(a) {
    var pts = [], k = Math.cos(a.latitude * Math.PI / 180);
    for (var i = 0; i <= 48; i++) {
      var t = i / 48 * 2 * Math.PI;
      pts.push([a.longitude + (a.radiusM * Math.sin(t)) / (111320 * k), a.latitude + (a.radiusM * Math.cos(t)) / 111320]);
    }
    return { type: 'Feature', properties: { color: a.color }, geometry: { type: 'Polygon', coordinates: [pts] } };
  }
  csOnStyle(function () {
    if (!map.getSource('cs-areas')) map.addSource('cs-areas', { type: 'geojson', data: areasData });
    if (!map.getLayer('cs-areas-fill')) map.addLayer({ id: 'cs-areas-fill', type: 'fill', source: 'cs-areas', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.18 } });
    if (!map.getLayer('cs-areas-line')) map.addLayer({ id: 'cs-areas-line', type: 'line', source: 'cs-areas', paint: { 'line-color': ['get', 'color'], 'line-width': 2, 'line-dasharray': [2, 1.5] } });
  });
  window.csSetAreas = function (list) {
    areasData = { type: 'FeatureCollection', features: list.map(circle) };
    var src = map.getSource && map.getSource('cs-areas');
    if (src) src.setData(areasData);
  };

  // Frame a region (the reports) once the app asks.
  window.csFitTo = function (r) {
    try {
      map.fitBounds([[r.longitude - r.longitudeDelta / 2, r.latitude - r.latitudeDelta / 2],
        [r.longitude + r.longitudeDelta / 2, r.latitude + r.latitudeDelta / 2]], { padding: 30, maxZoom: 16, duration: 0 });
    } catch (e) { /* keep the current view */ }
  };

  window.csNavigate = function (id) { csPost('pin:' + id); };
  // Say "ready" again once the map itself has loaded, in case the first message was missed.
  map.on('load', function () { csPost('ready'); });
  // Ask the app for the pins now that the functions above exist.
  csPost('ready');
</script></body></html>`;

// JSON for injected JavaScript. Line/paragraph separators (which can come in with report
// text) are valid in JSON but break the whole script in older Android WebViews.
const toJs = (value: unknown) => JSON.stringify(value).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

/**
 * Map for phones without Google services (most Huawei phones) and the fallback when Google
 * Maps or Apple Maps can't start: MapLibre drawing OpenFreeMap's vector map in a WebView.
 * Needs no Google Play Services, API key or account.
 */
export function OsmMapView({
  region, markers, areas = [], onMarkerPress, fitRegion, onDebug, interactive = true, style,
}: OsmMapViewProps) {
  const ref = useRef<WebView>(null);
  const { isDark } = useTheme();
  const [loaded, setLoaded] = useState(false);
  // Built once per theme; pins and areas are pushed in afterwards.
  const firstRegion = useRef(region).current;
  const html = useMemo(() => buildHtml(firstRegion, interactive, isDark), [firstRegion, interactive, isDark]);
  useEffect(() => setLoaded(false), [html]);

  const sendMarkers = () =>
    ref.current?.injectJavaScript(`window.csSetMarkers && window.csSetMarkers(${toJs(markersPayload(markers))}); true;`);

  useEffect(() => {
    if (loaded) sendMarkers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markers, loaded]);

  const sendAreas = () =>
    ref.current?.injectJavaScript(`window.csSetAreas && window.csSetAreas(${toJs(areas)}); true;`);
  useEffect(() => {
    if (loaded) sendAreas();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [areas, loaded]);

  // Dev builds and Expo Go only: what the map page last reported, passed to onDebug.
  const setDebug = (text: string) => { if (__DEV__) onDebug?.(text); };
  const fitted = useRef(false);
  const sendFit = () => {
    if (!fitRegion || fitted.current) return;
    fitted.current = true;
    ref.current?.injectJavaScript(`window.csFitTo && window.csFitTo(${toJs(fitRegion)}); true;`);
  };
  useEffect(() => {
    if (loaded) sendFit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitRegion, loaded]);

  const handleMessage = (event: WebViewMessageEvent) => {
    const msg = event.nativeEvent.data;
    // The page is set up: send what it has (it may have missed earlier sends).
    if (msg === 'ready') setDebug(`page ready, app sent ${markers.length} pins`);
    else if (msg.startsWith('drawn:')) setDebug(`page drew ${msg.slice(6).replace('/', ' of ')} pins`);
    else if (msg.startsWith('err:')) setDebug(`page error: ${msg.slice(4)}`);
    if (msg === 'ready') {
      setLoaded(true);
      sendMarkers();
      sendAreas();
      sendFit();
    } else if (msg.startsWith('pin:')) onMarkerPress?.(msg.slice(4));
  };

  return (
    <View style={[styles.container, style]}>
      <WebView
        ref={ref}
        source={{ html }}
        originWhitelist={['*']}
        style={styles.webview}
        onMessage={handleMessage}
        onLoadEnd={() => setLoaded(true)}
        onError={(e) => setDebug(`webview error: ${e.nativeEvent.description}`)}
        javaScriptEnabled
        domStorageEnabled
        scrollEnabled={false}
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  webview: { flex: 1, backgroundColor: 'transparent' },
});
