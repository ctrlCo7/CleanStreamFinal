import type { ScrollViewInstance } from 'react-native';
import React, { useEffect, useRef, useState } from 'react';
import {
  Image, Modal, NativeScrollEvent, NativeSyntheticEvent, Pressable, ScrollView, StatusBar, StyleProp,
  StyleSheet, Text, TouchableOpacity, useWindowDimensions, View, ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * A report's photos. One photo shows as a single image; several become a swipeable row with
 * a "2 / 3" counter. `style` sizes the frame (height, border radius, background).
 * Tapping a photo opens it full screen, uncropped, where the person can swipe between photos.
 */
export function PhotoGallery({ urls, style }: { urls: string[]; style?: StyleProp<ViewStyle> }) {
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(0);
  const [viewerAt, setViewerAt] = useState<number | null>(null);
  if (urls.length === 0) return null;

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (width > 0) setIndex(Math.round(e.nativeEvent.contentOffset.x / width));
  };

  return (
    <View style={[styles.frame, style]} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {urls.length === 1 ? (
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => setViewerAt(0)}
          accessibilityRole="imagebutton"
          accessibilityLabel="Open photo full screen"
        >
          <Image source={{ uri: urls[0] }} style={StyleSheet.absoluteFill} resizeMode="cover" />
        </Pressable>
      ) : (
        <>
          <ScrollView
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={onScroll}
            style={StyleSheet.absoluteFill}
          >
            {urls.map((u, i) => (
              <Pressable
                key={`${u}-${i}`}
                onPress={() => setViewerAt(i)}
                accessibilityRole="imagebutton"
                accessibilityLabel={`Photo ${i + 1} of ${urls.length}, open full screen`}
              >
                <Image source={{ uri: u }} style={{ width: width || 1, height: '100%' }} resizeMode="cover" />
              </Pressable>
            ))}
          </ScrollView>
          <View style={styles.counter} pointerEvents="none">
            <Text style={styles.counterText}>{index + 1} / {urls.length}</Text>
          </View>
        </>
      )}
      <View style={styles.expandHint} pointerEvents="none">
        <Text style={styles.expandHintText}>⤢ Tap to view</Text>
      </View>

      <PhotoViewer urls={urls} startAt={viewerAt} onClose={() => setViewerAt(null)} />
    </View>
  );
}

/** Full-screen photos on black, fitted whole (not cropped), swipe for the next one. */
export function PhotoViewer({ urls, startAt, onClose }: { urls: string[]; startAt: number | null; onClose: () => void }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(0);
  const pager = useRef<ScrollViewInstance>(null);

  useEffect(() => {
    if (startAt === null) return;
    setIndex(startAt);
    // Open on the photo that was tapped.
    setTimeout(() => pager.current?.scrollTo({ x: startAt * width, animated: false }), 0);
  }, [startAt, width]);

  return (
    <Modal visible={startAt !== null} transparent={false} animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <StatusBar barStyle="light-content" />
      <View style={styles.viewer}>
        <ScrollView
          ref={pager}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
        >
          {urls.map((u, i) => (
            // A zoomable page on iOS (pinch); Android shows the whole photo fitted to the screen.
            <ScrollView
              key={`${u}-${i}`}
              style={{ width, height }}
              contentContainerStyle={{ width, height, alignItems: 'center', justifyContent: 'center' }}
              maximumZoomScale={4}
              minimumZoomScale={1}
              centerContent
              showsHorizontalScrollIndicator={false}
              showsVerticalScrollIndicator={false}
            >
              <Image
                source={{ uri: u }}
                style={{ width, height }}
                resizeMode="contain"
                accessibilityLabel={`Photo ${i + 1} of ${urls.length}`}
              />
            </ScrollView>
          ))}
        </ScrollView>

        <View style={[styles.viewerBar, { top: insets.top + 8 }]}>
          <Text style={styles.viewerCount}>{urls.length > 1 ? `${index + 1} / ${urls.length}` : ''}</Text>
          <TouchableOpacity
            onPress={onClose}
            style={styles.viewerClose}
            accessibilityRole="button"
            accessibilityLabel="Close photo"
            hitSlop={12}
          >
            <Text style={styles.viewerCloseText}>✕</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  frame: { overflow: 'hidden', position: 'relative' },
  counter: {
    position: 'absolute', right: 8, bottom: 8, backgroundColor: 'rgba(0,0,0,0.55)',
    borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3,
  },
  counterText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  expandHint: {
    position: 'absolute', left: 8, bottom: 8, backgroundColor: 'rgba(0,0,0,0.55)',
    borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3,
  },
  expandHintText: { color: '#fff', fontSize: 11, fontWeight: '600' },
  viewer: { flex: 1, backgroundColor: '#000' },
  viewerBar: {
    position: 'absolute', left: 12, right: 12, flexDirection: 'row',
    alignItems: 'center', justifyContent: 'space-between',
  },
  viewerCount: { color: '#fff', fontSize: 14, fontWeight: '600' },
  viewerClose: {
    width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center', justifyContent: 'center',
  },
  viewerCloseText: { color: '#fff', fontSize: 18, fontWeight: '700' },
});
