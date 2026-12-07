import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import { ThemeColors } from '../../constants/theme';

interface BarData {
  label: string;
  value: number;
  color?: string;
}

interface BarChartProps {
  data: BarData[];
  maxValue?: number;
  height?: number;
  title?: string;
  /** Print each bar's number above it (default on). */
  showValues?: boolean;
}

export function BarChart({ data, maxValue, height = 70, title, showValues = true }: BarChartProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const max = maxValue || Math.max(...data.map((d) => d.value), 1);

  return (
    <View style={styles.card}>
      {title && <Text style={styles.title}>{title}</Text>}
      <View style={[styles.chart, { minHeight: height + (showValues ? 18 : 0) }]}>
        {data.map((d, i) => {
          const barH = Math.max(3, (d.value / max) * height * 0.9);
          return (
            <View key={i} style={styles.col}>
              {showValues && <Text style={styles.value}>{d.value}</Text>}
              <View
                style={[
                  styles.bar,
                  { height: barH, backgroundColor: d.color || colors.teal },
                ]}
              />
              <Text style={styles.label} numberOfLines={2}>{d.label}</Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const createStyles = (Colors: ThemeColors) => StyleSheet.create({
  card: {
    backgroundColor: Colors.white,
    borderRadius: 14,
    padding: 12,
    borderWidth: 0.5,
    borderColor: Colors.border,
  },
  title: {
    fontSize: 12,
    fontWeight: '500',
    color: Colors.textPrimary,
    marginBottom: 10,
  },
  chart: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 6,
  },
  col: {
    flex: 1,
    alignItems: 'center',
    gap: 3,
  },
  bar: {
    width: '100%',
    borderRadius: 4,
    minHeight: 3,
  },
  label: {
    fontSize: 9,
    color: Colors.textMuted,
    textAlign: 'center',
  },
  value: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
});
