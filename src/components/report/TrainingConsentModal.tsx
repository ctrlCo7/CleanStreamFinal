import React, { useMemo } from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import { ThemeColors } from '../../constants/theme';

/**
 * Asks the reporter whether their photos may be used to train CleanStream's waste-detection AI.
 * The report is sent either way: saying no only keeps the photo out of training.
 */
export function TrainingConsentModal({ visible, onAnswer, onClose }: {
  visible: boolean;
  onAnswer: (allowed: boolean) => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.backdrop}>
        <View style={styles.card} accessibilityViewIsModal>
          <Text style={styles.icon}>🤖</Text>
          <Text style={styles.title}>Help train CleanStream&apos;s AI?</Text>
          <Text style={styles.body}>
            May we use the photos you send with your reports to teach our AI to recognise waste in
            Cebu City&apos;s waterways more accurately?
          </Text>
          <View style={styles.points}>
            <Text style={styles.point}>• Only the photos are used, not your name or account.</Text>
            <Text style={styles.point}>• They are used only to improve waste detection in this app.</Text>
            <Text style={styles.point}>• Your report is sent either way. You can change this anytime on the report screen.</Text>
          </View>
          <TouchableOpacity style={styles.allow} onPress={() => onAnswer(true)} accessibilityRole="button">
            <Text style={styles.allowText}>Allow</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.deny} onPress={() => onAnswer(false)} accessibilityRole="button">
            <Text style={styles.denyText}>Don&apos;t allow</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const createStyles = (Colors: ThemeColors) => StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 420, backgroundColor: Colors.white, borderRadius: 18, padding: 20 },
  icon: { fontSize: 30, textAlign: 'center' },
  title: { fontSize: 17, fontWeight: '700', color: Colors.textPrimary, textAlign: 'center', marginTop: 6 },
  body: { fontSize: 13, color: Colors.textSecondary, lineHeight: 19, marginTop: 10, textAlign: 'center' },
  points: { marginTop: 12, gap: 5 },
  point: { fontSize: 12, color: Colors.textMuted, lineHeight: 17 },
  allow: { backgroundColor: Colors.teal, borderRadius: 12, paddingVertical: 12, alignItems: 'center', marginTop: 18 },
  allowText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  deny: { borderRadius: 12, paddingVertical: 12, alignItems: 'center', marginTop: 6 },
  denyText: { color: Colors.textMuted, fontSize: 14, fontWeight: '500' },
});
