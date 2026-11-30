import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTheme } from '../../hooks/useTheme';
import { useT } from '../../hooks/useT';
import { ThemeColors } from '../../constants/theme';
import { AIWasteType, RootStackParamList, SeverityLevel } from '../../types';
import { WASTE_TYPE_LABELS } from '../../services/wasteAnalysis';
import { useAppSettings } from '../../services/appSettings';
import { HOTSPOT_MIN_REPORTS } from '../../services/reportProximity';
import { reportPhotos, setCitizenWasteType } from '../../services/reportsService';
import { PhotoGallery } from '../../components/common/PhotoGallery';
import { withTimeout } from '../../utils/async';
import { CheckIcon } from '../../components/common/TabIcons';

type Props = NativeStackScreenProps<RootStackParamList, 'CitizenAIResult'>;

const WASTE_TYPE_OPTIONS = Object.keys(WASTE_TYPE_LABELS) as AIWasteType[];

/**
 * What the resident sees right after sending a report: the photo, what the AI found (waste
 * type, severity, hazard), and what happens next. The full analysis (waterway risks, crew
 * size, equipment) stays on the report for the officials.
 */
export default function CitizenAIResultScreen({ navigation, route }: Props) {
  const { colors } = useTheme();
  const { t } = useT();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { report } = route.params;
  const ai = report.aiAnalysis;

  const levelBg = (l: SeverityLevel) =>
    l === 'critical' ? colors.criticalBg : l === 'high' ? colors.redBg : l === 'moderate' ? colors.amberBg : colors.tealLight;
  const levelText = (l: SeverityLevel) =>
    l === 'critical' ? colors.criticalText : l === 'high' ? colors.redText : l === 'moderate' ? colors.amberText : colors.tealDark;

  const unavailable = !ai || ai.analysisSource === 'unavailable';
  // Below the Super Admin's review threshold (or with a poor photo), the reporter is asked
  // what the waste is; otherwise just to confirm the AI's answer.
  const { aiReviewThreshold } = useAppSettings();
  const lowConf = unavailable || !ai || ai.confidence < aiReviewThreshold || !ai.detectedObjects?.length
    || ai.photoQuality?.level === 'poor';
  const aiTopType = (ai?.wasteTypes?.[0]?.type as AIWasteType | undefined) ?? 'mixed_waste';
  const [choice, setChoice] = useState<AIWasteType | null>(report.citizenWasteType ?? null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);

  // The reporter's own answer is saved apart from the AI's, so the two can be compared.
  const saveChoice = async (type: AIWasteType) => {
    setSaving(true);
    setSaveError(false);
    try {
      await withTimeout(setCitizenWasteType(report.id, type), 10000, 'Saving waste type');
      setChoice(type);
      setPickerOpen(false);
    } catch {
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  };

  const sev: SeverityLevel = ai?.severityLevel ?? report.severity ?? 'moderate';
  const wasteLabel = unavailable ? t('result.notIdentified') : ai?.wasteTypes[0]?.label ?? t('result.noWaste');
  const barangay = report.location?.barangay;

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {/* Sent */}
        <View style={styles.sentRow}>
          <View style={styles.sentIcon}><CheckIcon color="#fff" size={18} /></View>
          <View style={{ flex: 1 }}>
            <Text style={styles.sentTitle}>{t('result.title')}</Text>
            <Text style={styles.sentSub}>{report.reportNumber}</Text>
          </View>
        </View>

        {/* Photo */}
        <PhotoGallery urls={reportPhotos(report)} style={styles.photo} />

        {/* What the AI found */}
        <View style={styles.card}>
          <Text style={styles.eyebrow}>{t('result.aiFound')}</Text>
          <View style={styles.factRow}>
            <Text style={styles.factLabel}>{t('result.wasteLabel')}</Text>
            <Text style={styles.factValue}>{wasteLabel}</Text>
          </View>
          <View style={styles.factRow}>
            <Text style={styles.factLabel}>{t('result.severityLabel')}</Text>
            <View style={[styles.pill, { backgroundColor: levelBg(sev) }]}>
              <Text style={[styles.pillText, { color: levelText(sev) }]}>{t(`level.${sev}`)}</Text>
            </View>
          </View>
          {!!ai?.hazardousDetected && (
            <View style={[styles.note, { backgroundColor: colors.redBg }]}>
              <Text style={[styles.noteText, { color: colors.redText }]}>⚠ {t('result.hazard')}</Text>
            </View>
          )}
          {unavailable && <Text style={styles.muted}>{t('result.unavailableShort')}</Text>}
          {!!report.duplicateOfNumber && (
            <Text style={styles.muted}>{t('result.duplicateShort', { number: report.duplicateOfNumber })}</Text>
          )}
          {(report.nearbyReportCount ?? 0) >= HOTSPOT_MIN_REPORTS && (
            <Text style={styles.muted}>{t('result.hotspotShort', { n: report.nearbyReportCount ?? 0 })}</Text>
          )}
        </View>

        {/* Confirm or correct the waste type */}
        <View style={[styles.card, lowConf && !choice && { borderColor: colors.amber, borderWidth: 1.5 }]}>
          {choice ? (
            <View style={styles.factRow}>
              <Text style={styles.body2}>{t('result.youIdentified', { type: WASTE_TYPE_LABELS[choice] })}</Text>
              {!pickerOpen && (
                <TouchableOpacity onPress={() => setPickerOpen(true)}>
                  <Text style={styles.link}>{t('result.change')}</Text>
                </TouchableOpacity>
              )}
            </View>
          ) : (
            <>
              <Text style={styles.body2}>
                {lowConf ? t('result.whatKind') : t('result.isRight', { type: WASTE_TYPE_LABELS[aiTopType] })}
              </Text>
              {!lowConf && !pickerOpen && (
                <View style={styles.btnRow}>
                  <TouchableOpacity style={styles.btnPrimary} disabled={saving} onPress={() => saveChoice(aiTopType)}>
                    <Text style={styles.btnPrimaryText}>{t('result.looksRight')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.btnSecondary} onPress={() => setPickerOpen(true)}>
                    <Text style={styles.btnSecondaryText}>{t('result.change')}</Text>
                  </TouchableOpacity>
                </View>
              )}
            </>
          )}
          {(pickerOpen || (lowConf && !choice)) && (
            <View style={styles.chips}>
              {WASTE_TYPE_OPTIONS.map((wt) => (
                <TouchableOpacity
                  key={wt}
                  style={[styles.chip, choice === wt && styles.chipOn]}
                  disabled={saving}
                  onPress={() => saveChoice(wt)}
                >
                  <Text style={[styles.chipText, choice === wt && styles.chipTextOn]}>{WASTE_TYPE_LABELS[wt]}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
          {saveError && <Text style={styles.error}>{t('result.saveError')}</Text>}
        </View>

        {/* What happens next */}
        <View style={styles.card}>
          <Text style={styles.eyebrow}>{t('result.nextTitle')}</Text>
          <Text style={styles.body2}>
            {barangay ? t('result.nextBody', { barangay }) : t('result.nextBodyNoBrgy')}
          </Text>
        </View>

        <TouchableOpacity
          style={styles.doneBtn}
          onPress={() => navigation.navigate('CitizenTabs', { screen: 'CitizenHome' } as never)}
        >
          <Text style={styles.doneBtnText}>{t('result.done')}</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => navigation.navigate('CitizenTabs', { screen: 'CitizenHistory' } as never)}>
          <Text style={styles.historyLink}>{t('result.history')}</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (Colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.grayBg },
  body: { padding: 16, gap: 12, paddingBottom: 32 },
  sentRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 },
  sentIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: Colors.teal, alignItems: 'center', justifyContent: 'center' },
  sentTitle: { fontSize: 18, fontWeight: '700', color: Colors.textPrimary },
  sentSub: { fontSize: 12, color: Colors.textMuted, marginTop: 1 },
  photo: { width: '100%', height: 200, borderRadius: 16, backgroundColor: Colors.border },
  card: {
    backgroundColor: Colors.surface, borderRadius: 16, padding: 16, gap: 10,
    borderWidth: StyleSheet.hairlineWidth, borderColor: Colors.border,
  },
  eyebrow: { fontSize: 11, fontWeight: '700', letterSpacing: 0.6, color: Colors.textMuted, textTransform: 'uppercase' },
  factRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  factLabel: { fontSize: 13, color: Colors.textMuted },
  factValue: { fontSize: 15, fontWeight: '700', color: Colors.textPrimary, flexShrink: 1, textAlign: 'right' },
  pill: { borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4 },
  pillText: { fontSize: 12, fontWeight: '700' },
  note: { borderRadius: 10, padding: 10 },
  noteText: { fontSize: 13, fontWeight: '600', lineHeight: 18 },
  muted: { fontSize: 12, color: Colors.textMuted, lineHeight: 17 },
  body2: { fontSize: 14, color: Colors.textPrimary, lineHeight: 20, flexShrink: 1 },
  link: { fontSize: 13, fontWeight: '700', color: Colors.tealDark },
  btnRow: { flexDirection: 'row', gap: 8 },
  btnPrimary: { flex: 1, backgroundColor: Colors.teal, borderRadius: 12, paddingVertical: 11, alignItems: 'center' },
  btnPrimaryText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  btnSecondary: { flex: 1, backgroundColor: Colors.grayBg, borderRadius: 12, paddingVertical: 11, alignItems: 'center' },
  btnSecondaryText: { color: Colors.textPrimary, fontSize: 13, fontWeight: '700' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { borderRadius: 14, borderWidth: 1, borderColor: Colors.border, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: Colors.surface },
  chipOn: { backgroundColor: Colors.teal, borderColor: Colors.teal },
  chipText: { fontSize: 12, color: Colors.textPrimary },
  chipTextOn: { color: '#fff', fontWeight: '700' },
  error: { fontSize: 12, color: Colors.redText },
  doneBtn: { backgroundColor: Colors.teal, borderRadius: 14, paddingVertical: 14, alignItems: 'center', marginTop: 4 },
  doneBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  historyLink: { textAlign: 'center', fontSize: 13, fontWeight: '600', color: Colors.tealDark, paddingVertical: 6 },
});
