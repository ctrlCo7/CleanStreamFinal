import { formatDay } from '../../utils/dates';
import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, RefreshControl, TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useTheme } from '../../hooks/useTheme';
import { ThemeColors } from '../../constants/theme';
import { RootStackParamList, WasteReport } from '../../types';
import { useAppDispatch, useAppSelector } from '../../store/hooks';
import { fetchUserReports } from '../../store/reportsSlice';
import { Badge } from '../../components/common/Badge';
import { StatCard } from '../../components/common/StatCard';
import { BarChart } from '../../components/charts/BarChart';

type Nav = NativeStackNavigationProp<RootStackParamList>;
type FilterType = 'All' | 'Pending' | 'In progress' | 'Resolved';

export default function CitizenHistoryScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const navigation = useNavigation<Nav>();
  const dispatch = useAppDispatch();
  const { user } = useAppSelector((s) => s.auth);
  const { userReports, loading } = useAppSelector((s) => s.reports);
  const [filter, setFilter] = useState<FilterType>('All');
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (user?.uid) dispatch(fetchUserReports(user.uid));
  }, [user?.uid, dispatch]);

  // Re-fetch every time the tab comes into focus so newly submitted reports appear immediately
  useFocusEffect(
    useCallback(() => {
      if (user?.uid) dispatch(fetchUserReports(user.uid));
    }, [user?.uid, dispatch]),
  );

  // Same groups as the Home screen: "In progress" is everything accepted but not yet cleaned up.
  const byChip = userReports.filter((r) => {
    if (filter === 'All') return true;
    if (filter === 'Pending') return r.status === 'pending';
    if (filter === 'In progress') return ['verified', 'assigned', 'in_progress'].includes(r.status);
    if (filter === 'Resolved') return r.status === 'completed';
    return true;
  });
  // Search: report number, barangay, waste type, severity, status or date.
  const q = search.trim().toLowerCase();
  const filtered = q
    ? byChip.filter((r) => [
      r.reportNumber, r.location?.barangay, r.barangay, r.aiAnalysis?.wasteTypes?.[0]?.label,
      r.severity, r.status.replace('_', ' '), formatDay(r.createdAt),
    ].some((v) => typeof v === 'string' && v.toLowerCase().includes(q)))
    : byChip;

  const total = userReports.length;
  const resolved = userReports.filter((r) => r.status === 'completed').length;
  const pending = userReports.filter((r) => r.status === 'pending').length;

  const wasteCounts = new Map<string, { count: number; color: string }>();
  userReports.forEach((r) => {
    const primary = r.aiAnalysis?.wasteTypes?.[0];
    if (!primary) return;
    const existing = wasteCounts.get(primary.label);
    wasteCounts.set(primary.label, { count: (existing?.count ?? 0) + 1, color: primary.color || colors.grayMuted });
  });
  const wasteChartData = Array.from(wasteCounts.entries())
    .map(([label, { count, color }]) => ({ label, value: count, color }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 5);

  const filters: FilterType[] = ['All', 'Pending', 'In progress', 'Resolved'];

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Report history</Text>
      </View>

      <ScrollView
        contentContainerStyle={styles.body}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => { if (user?.uid) dispatch(fetchUserReports(user.uid)); }} tintColor={colors.teal} />}
      >
        {/* Stats */}
        <View style={styles.statsRow}>
          <StatCard value={total} label="Total" valueColor={colors.teal} />
          <StatCard value={resolved} label="Resolved" valueColor={colors.green} />
          <StatCard value={pending} label="Pending" valueColor={colors.amber} />
        </View>

        {/* Chart */}
        {wasteChartData.length > 0 && (
          <BarChart title="Reports by waste type" data={wasteChartData} />
        )}

        {/* Filter chips */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={styles.filterRow}>
            {filters.map((f) => (
              <TouchableOpacity
                key={f}
                style={[styles.chip, filter === f && styles.chipActive]}
                onPress={() => setFilter(f)}
              >
                <Text style={[styles.chipText, filter === f && styles.chipTextActive]}>{f}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </ScrollView>

        {/* Search */}
        <TextInput
          style={styles.search}
          placeholder="Search report no., barangay, waste, status…"
          placeholderTextColor={colors.textHint}
          value={search}
          onChangeText={setSearch}
          returnKeyType="search"
          autoCorrect={false}
          clearButtonMode="while-editing"
        />

        {/* Reports table */}
        <View style={styles.table}>
          <View style={[styles.tr, styles.thead]}>
            <Text style={[styles.th, styles.colReport]}>Report</Text>
            <Text style={[styles.th, styles.colDate]}>Date</Text>
            <Text style={[styles.th, styles.colWaste]}>Waste</Text>
            <Text style={[styles.th, styles.colStatus]}>Status</Text>
          </View>
          {filtered.length === 0 && (
            <Text style={styles.emptyText}>{q ? `No reports match "${search.trim()}".` : 'No reports match this filter.'}</Text>
          )}
          {filtered.map((report, i) => (
            <TouchableOpacity
              key={report.id}
              style={[styles.tr, i % 2 === 1 && styles.trAlt]}
              onPress={() => navigation.navigate('CitizenDetail', { reportId: report.id })}
              accessibilityRole="button"
            >
              <View style={styles.colReport}>
                <Text style={styles.td} numberOfLines={1}>{report.location?.barangay || report.barangay || 'Unknown'}</Text>
                <Text style={styles.tdSub} numberOfLines={1}>{report.reportNumber || report.id.slice(0, 10)}</Text>
              </View>
              <Text style={[styles.td, styles.colDate]}>{formatDay(report.createdAt)}</Text>
              <View style={styles.colWaste}>
                <Text style={styles.td} numberOfLines={1}>{report.aiAnalysis?.wasteTypes?.[0]?.label || '—'}</Text>
                <Text style={styles.tdSub}>{report.severity}</Text>
              </View>
              <View style={styles.colStatus}>
                <Text style={[styles.status, { color: getStatusColor(report.status, colors) }]} numberOfLines={1}>
                  {report.status.replace('_', ' ')}
                </Text>
              </View>
            </TouchableOpacity>
          ))}
        </View>
        <Text style={styles.countNote}>{filtered.length} of {total} report{total === 1 ? '' : 's'}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function getStatusColor(status: WasteReport['status'], colors: ThemeColors): string {
  switch (status) {
    case 'completed': return colors.teal;
    case 'in_progress': return colors.amber;
    case 'pending': return colors.blue;
    case 'verified': return colors.green;
    case 'assigned': return colors.blue;
    case 'rejected': return colors.red;
    default: return colors.grayMuted;
  }
}

const createStyles = (Colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.grayBg },
  header: {
    backgroundColor: Colors.white, paddingHorizontal: 16, paddingVertical: 12,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderBottomWidth: 0.5, borderBottomColor: Colors.border,
  },
  headerTitle: { fontSize: 16, fontWeight: '500', color: Colors.textPrimary },
  body: { padding: 16, gap: 14, paddingBottom: 20 },
  statsRow: { flexDirection: 'row', gap: 7 },
  filterRow: { flexDirection: 'row', gap: 6, paddingVertical: 2 },
  chip: {
    paddingHorizontal: 10, paddingVertical: 5, borderRadius: 20,
    borderWidth: 0.5, borderColor: Colors.borderMid, backgroundColor: Colors.white,
  },
  chipActive: { backgroundColor: Colors.teal, borderColor: Colors.teal },
  chipText: { fontSize: 11, color: Colors.textMuted },
  chipTextActive: { color: '#fff' },
  sectionTitle: { fontSize: 14, fontWeight: '600', color: Colors.textPrimary },
  emptyCard: {
    backgroundColor: Colors.white, borderRadius: 18, padding: 16,
    alignItems: 'center',
    shadowColor: Colors.shadow, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 8, elevation: 1,
  },
  emptyText: { fontSize: 12, color: Colors.textHint, padding: 16, textAlign: 'center' },
  search: {
    backgroundColor: Colors.white, borderRadius: 12, borderWidth: 0.5, borderColor: Colors.borderMid,
    paddingHorizontal: 12, paddingVertical: 9, fontSize: 13, color: Colors.textPrimary,
  },
  table: { backgroundColor: Colors.white, borderRadius: 14, borderWidth: 0.5, borderColor: Colors.border, overflow: 'hidden' },
  tr: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 9 },
  trAlt: { backgroundColor: Colors.grayBg },
  thead: { backgroundColor: Colors.tealLight, paddingVertical: 7 },
  th: { fontSize: 11, fontWeight: '700', color: Colors.tealDark },
  td: { fontSize: 12, color: Colors.textPrimary },
  tdSub: { fontSize: 10, color: Colors.textMuted, marginTop: 1, textTransform: 'capitalize' },
  colReport: { flex: 1.4 },
  colDate: { flex: 1 },
  colWaste: { flex: 1.2 },
  colStatus: { flex: 0.9 },
  status: { fontSize: 11, fontWeight: '600', textTransform: 'capitalize' },
  countNote: { fontSize: 11, color: Colors.textHint, textAlign: 'right' },
});
