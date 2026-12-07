import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../types';
import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Alert, Switch, TextInput, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { collection, query, where, orderBy, onSnapshot, limit } from 'firebase/firestore';
import { db } from '../../services/firebase';
import { useTheme } from '../../hooks/useTheme';
import { ThemeColors } from '../../constants/theme';
import { useAppSelector, useAppDispatch } from '../../store/hooks';
import { logout, setUser } from '../../store/authSlice';
import { updateUserProfile } from '../../services/authService';
import { formatPhone, normalizePhone } from '../../utils/phone';
import { AppSettingsSheet, EditProfileSheet, NotificationSettingsSheet, PrivacySheet } from '../../components/profile/AccountSheets';

interface FieldCheckpoint {
  id: string;
  type: string;
  status: 'verified' | 'pending' | 'flagged';
  createdAt: Date;
}

export default function BarangayProfileScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const dispatch = useAppDispatch();
  const { colors, isDark, setMode } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [sheet, setSheet] = useState<'edit' | 'notifications' | 'privacy' | 'app' | null>(null);
  const { user } = useAppSelector((s) => s.auth);
  const [checkpoints, setCheckpoints] = useState<FieldCheckpoint[]>([]);
  const [editingPhone, setEditingPhone] = useState(false);
  const [phoneText, setPhoneText] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const [savingPhone, setSavingPhone] = useState(false);

  const displayName = user ? `${user.firstName} ${user.lastName}` : 'Barangay Official';
  const initials = displayName.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase();
  const barangay = user?.barangay || '—';
  const employeeId = user?.employeeId || '—';

  useEffect(() => {
    if (!user?.uid) return;
    const q = query(
      collection(db, 'fieldCheckpoints'),
      where('userId', '==', user.uid),
      orderBy('createdAt', 'desc'),
      limit(50),
    );
    const unsub = onSnapshot(q, (snap) => {
      setCheckpoints(
        snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            type: data.type || '—',
            status: (data.status || 'pending') as 'verified' | 'pending' | 'flagged',
            createdAt: data.createdAt?.toDate?.() ?? new Date(data.createdAt ?? Date.now()),
          };
        }),
      );
    });
    return unsub;
  }, [user?.uid]);

  const verifiedCount = checkpoints.filter((c) => c.status === 'verified').length;
  const pendingCount = checkpoints.filter((c) => c.status === 'pending').length;
  const flaggedCount = checkpoints.filter((c) => c.status === 'flagged').length;
  const alertsIssued = checkpoints.filter((c) => c.type === 'Community alert').length;
  const lastCheckpoint = checkpoints[0]
    ? checkpoints[0].createdAt.toLocaleString('en-US', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : 'No checkpoints yet';
  const activeSince = user?.createdAt
    ? new Date(user.createdAt).toLocaleDateString('en-US', { timeZone: 'Asia/Manila', month: 'long', year: 'numeric' })
    : '—';

  const startEditPhone = () => {
    setPhoneText(user?.phone ? formatPhone(user.phone) : '');
    setPhoneError('');
    setEditingPhone(true);
  };

  const savePhone = async () => {
    if (!user || savingPhone) return;
    const normalized = normalizePhone(phoneText);
    if (!normalized) {
      setPhoneError('Enter a Philippine mobile or landline number, e.g. 0917 123 4567');
      return;
    }
    setSavingPhone(true);
    try {
      await updateUserProfile(user.uid, { phone: normalized });
      dispatch(setUser({ ...user, phone: normalized }));
      setEditingPhone(false);
    } catch (err) {
      Alert.alert('Could not save your number', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setSavingPhone(false);
    }
  };

  const handleSignOut = () => {
    Alert.alert('Sign out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => dispatch(logout()) },
    ]);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Profile</Text>
      </View>

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {/* Avatar card */}
        <View style={styles.avatarCard}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{initials}</Text>
          </View>
          <Text style={styles.displayName}>{displayName}</Text>
          <View style={styles.rolePill}>
            <Text style={styles.rolePillText}>BARANGAY OFFICIALS · {barangay.toUpperCase()}</Text>
          </View>
          <Text style={styles.empId}>{employeeId}</Text>
        </View>

        {/* Stats */}
        <View style={styles.statsRow}>
          {[
            { val: checkpoints.length, label: 'Checkpoints', color: colors.brgy },
            { val: verifiedCount, label: 'Verified', color: colors.green },
            { val: pendingCount, label: 'Pending', color: colors.teal },
            { val: flaggedCount, label: 'Flagged', color: colors.red },
          ].map((s) => (
            <View key={s.label} style={styles.statCard}>
              <Text style={[styles.statVal, { color: s.color }]}>{s.val}</Text>
              <Text style={styles.statLabel}>{s.label}</Text>
            </View>
          ))}
        </View>

        {/* Account info */}
        <View style={styles.infoCard}>
          <Text style={styles.cardTitle}>Account Information</Text>
          {[
            { k: 'Full name', v: displayName },
            { k: 'Email', v: user?.email || '—' },
            { k: 'Barangay', v: barangay },
            { k: 'Employee ID', v: employeeId },
            { k: 'Role', v: 'Barangay Officials' },
          ].map((row) => (
            <View key={row.k} style={styles.infoRow}>
              <Text style={styles.infoKey}>{row.k}</Text>
              <Text style={styles.infoVal}>{row.v}</Text>
            </View>
          ))}
        </View>

        {/* Field activity */}
        <View style={styles.infoCard}>
          <Text style={styles.cardTitle}>Field Activity</Text>
          {[
            { k: 'Last checkpoint', v: lastCheckpoint },
            { k: 'Community alerts', v: `${alertsIssued} issued` },
            { k: 'Active since', v: activeSince },
          ].map((row) => (
            <View key={row.k} style={styles.infoRow}>
              <Text style={styles.infoKey}>{row.k}</Text>
              <Text style={styles.infoVal}>{row.v}</Text>
            </View>
          ))}
        </View>

        {/* Contact number */}
        <View style={styles.infoCard}>
          <Text style={styles.cardTitle}>Contact number</Text>
          {editingPhone ? (
            <View style={{ gap: 8 }}>
              <TextInput
                style={styles.phoneInput}
                value={phoneText}
                onChangeText={(t) => { setPhoneText(t); setPhoneError(''); }}
                placeholder="0917 123 4567"
                placeholderTextColor={colors.textHint}
                keyboardType="phone-pad"
                editable={!savingPhone}
              />
              {!!phoneError && <Text style={styles.phoneError}>{phoneError}</Text>}
              <View style={styles.phoneActions}>
                <TouchableOpacity style={styles.phoneCancel} onPress={() => setEditingPhone(false)} disabled={savingPhone}>
                  <Text style={styles.phoneCancelText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.phoneSave, savingPhone && { opacity: 0.6 }]} onPress={savePhone} disabled={savingPhone}>
                  {savingPhone ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.phoneSaveText}>Save</Text>}
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <View style={styles.phoneRow}>
              <Text style={styles.phoneValue}>{user?.phone ? formatPhone(user.phone) : 'Not set'}</Text>
              <TouchableOpacity style={styles.phoneEdit} onPress={startEditPhone} accessibilityLabel="Edit contact number">
                <Text style={styles.phoneEditText}>Edit</Text>
              </TouchableOpacity>
            </View>
          )}
          <Text style={styles.phoneHelp}>Crews and your fellow officials use this number to reach you.</Text>
        </View>

        {/* Settings */}
        <View style={styles.settingsCard}>
          <View style={styles.settingsRow}>
            <Text style={styles.settingsLabel}>Dark mode</Text>
            <Switch
              value={isDark}
              onValueChange={(v) => setMode(v ? 'dark' : 'light')}
              trackColor={{ false: colors.grayMid, true: colors.brgy }}
              thumbColor="#fff"
            />
          </View>
          {[
            { label: 'Edit profile', onPress: () => setSheet('edit') },
            { label: 'Notification settings', onPress: () => setSheet('notifications') },
            { label: 'Request a cleanup team account', onPress: () => navigation.navigate('RequestCrew') },
            { label: 'Privacy & security', onPress: () => setSheet('privacy') },
            { label: 'Report a problem', onPress: () => Alert.alert('Support', 'Contact CENRO admin') },
          ].map((item, i, arr) => (
            <TouchableOpacity
              key={item.label}
              style={[styles.settingsRow, i === arr.length - 1 && { borderBottomWidth: 0 }]}
              onPress={item.onPress}
              activeOpacity={0.75}
            >
              <Text style={styles.settingsLabel}>{item.label}</Text>
              <Text style={styles.settingsArrow}>›</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Sign out */}
        <TouchableOpacity style={styles.signOutBtn} onPress={handleSignOut} activeOpacity={0.8}>
          <Text style={styles.signOutText}>Sign out</Text>
        </TouchableOpacity>
      </ScrollView>
      <EditProfileSheet visible={sheet === 'edit'} onClose={() => setSheet(null)} />
      <NotificationSettingsSheet visible={sheet === 'notifications'} onClose={() => setSheet(null)} />
      <PrivacySheet visible={sheet === 'privacy'} onClose={() => setSheet(null)} />
      <AppSettingsSheet visible={sheet === 'app'} onClose={() => setSheet(null)} />
    </SafeAreaView>
  );
}

const createStyles = (Colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.grayBg },
  header: {
    backgroundColor: Colors.white, paddingHorizontal: 16, paddingVertical: 12,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: Colors.border,
  },
  headerTitle: { fontSize: 17, fontWeight: '700', color: Colors.textPrimary },
  body: { padding: 16, gap: 14, paddingBottom: 28 },
  avatarCard: {
    backgroundColor: Colors.white, borderRadius: 18, padding: 20, alignItems: 'center', gap: 5,
    shadowColor: Colors.shadow, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 8, elevation: 2,
  },
  avatar: { width: 68, height: 68, borderRadius: 34, backgroundColor: Colors.brgyLight, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  avatarText: { fontSize: 22, fontWeight: '500', color: Colors.brgyDark },
  displayName: { fontSize: 16, fontWeight: '500', color: Colors.textPrimary },
  rolePill: { backgroundColor: Colors.brgyLight, paddingHorizontal: 10, paddingVertical: 3, borderRadius: 20 },
  rolePillText: { fontSize: 12, color: Colors.brgyDark, fontWeight: '500' },
  empId: { fontSize: 12, color: Colors.textMuted },
  statsRow: { flexDirection: 'row', gap: 10 },
  statCard: {
    flex: 1, backgroundColor: Colors.white, borderRadius: 16, padding: 13, alignItems: 'center',
    shadowColor: Colors.shadow, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 8, elevation: 1,
  },
  statVal: { fontSize: 16, fontWeight: '500' },
  statLabel: { fontSize: 11, color: Colors.textMuted, marginTop: 2 },
  infoCard: {
    backgroundColor: Colors.white, borderRadius: 17, padding: 15,
    shadowColor: Colors.shadow, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 8, elevation: 1,
  },
  cardTitle: { fontSize: 12, fontWeight: '500', color: Colors.textPrimary, marginBottom: 8 },
  infoRow: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: Colors.border,
  },
  infoKey: { fontSize: 12, color: Colors.textMuted },
  infoVal: { fontSize: 12, fontWeight: '500', color: Colors.textPrimary, maxWidth: '55%', textAlign: 'right' },
  phoneRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  phoneValue: { fontSize: 14, fontWeight: '500', color: Colors.textPrimary },
  phoneEdit: { minHeight: 44, minWidth: 64, paddingHorizontal: 16, borderRadius: 12, backgroundColor: Colors.brgyLight, alignItems: 'center', justifyContent: 'center' },
  phoneEditText: { fontSize: 13, fontWeight: '600', color: Colors.brgy },
  phoneInput: { backgroundColor: Colors.grayBg, borderRadius: 12, paddingHorizontal: 12, minHeight: 44, fontSize: 14, color: Colors.textPrimary },
  phoneError: { fontSize: 12, color: Colors.redText },
  phoneActions: { flexDirection: 'row', gap: 8 },
  phoneCancel: { flex: 1, minHeight: 44, borderRadius: 12, backgroundColor: Colors.grayBg, alignItems: 'center', justifyContent: 'center' },
  phoneCancelText: { fontSize: 13, fontWeight: '600', color: Colors.textPrimary },
  phoneSave: { flex: 1, minHeight: 44, borderRadius: 12, backgroundColor: Colors.brgy, alignItems: 'center', justifyContent: 'center' },
  phoneSaveText: { fontSize: 13, fontWeight: '600', color: '#fff' },
  phoneHelp: { fontSize: 12, color: Colors.textMuted, marginTop: 8 },
  settingsCard: {
    backgroundColor: Colors.white, borderRadius: 17, overflow: 'hidden',
    shadowColor: Colors.shadow, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 8, elevation: 1,
  },
  settingsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 13, paddingVertical: 13, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: Colors.border },
  settingsLabel: { fontSize: 12, color: Colors.textPrimary },
  settingsArrow: { fontSize: 18, color: Colors.grayHint },
  signOutBtn: { backgroundColor: Colors.redBg, borderRadius: 13, paddingVertical: 12, alignItems: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(226,75,74,0.2)' },
  signOutText: { fontSize: 13, fontWeight: '500', color: Colors.red },
});
