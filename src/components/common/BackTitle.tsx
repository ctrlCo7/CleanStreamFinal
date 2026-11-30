import React from 'react';
import { StyleProp, Text, TextStyle, TouchableOpacity, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';

/** A screen title with a back arrow, for screens opened from the Dashboard. */
export function BackTitle({ title, style, color }: { title: string; style?: StyleProp<TextStyle>; color?: string }) {
  const navigation = useNavigation();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
      {navigation.canGoBack() && (
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Text style={[style, { fontSize: 24, lineHeight: 26, paddingRight: 2 }, color ? { color } : null]}>‹</Text>
        </TouchableOpacity>
      )}
      <Text style={style} numberOfLines={1}>{title}</Text>
    </View>
  );
}
