import React, { useState } from 'react';
import { Image, NativeScrollEvent, NativeSyntheticEvent, ScrollView, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';

/**
 * A report's photos. One photo shows as a single image; several become a swipeable row with
 * a "2 / 3" counter. `style` sizes the frame (height, border radius, background).
 */
export function PhotoGallery({ urls, style }: { urls: string[]; style?: StyleProp<ViewStyle> }) {
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(0);
  if (urls.length === 0) return null;

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (width > 0) setIndex(Math.round(e.nativeEvent.contentOffset.x / width));
  };

  return (
    <View style={[styles.frame, style]} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {urls.length === 1 ? (
        <Image source={{ uri: urls[0] }} style={StyleSheet.absoluteFill} resizeMode="cover" />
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
              <Image
                key={`${u}-${i}`}
                source={{ uri: u }}
                style={{ width: width || 1, height: '100%' }}
                resizeMode="cover"
                accessibilityLabel={`Photo ${i + 1} of ${urls.length}`}
              />
            ))}
          </ScrollView>
          <View style={styles.counter}>
            <Text style={styles.counterText}>{index + 1} / {urls.length}</Text>
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { overflow: 'hidden', position: 'relative' },
  counter: {
    position: 'absolute', right: 8, bottom: 8, backgroundColor: 'rgba(0,0,0,0.55)',
    borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3,
  },
  counterText: { color: '#fff', fontSize: 11, fontWeight: '700' },
});
