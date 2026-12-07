import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import React, { useEffect, useState, useMemo } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../../hooks/useTheme';
import { ThemeColors } from '../../constants/theme';
import { subscribeToConversations, getOrCreateBarangayConversation, sendMessage, barangayInboxKey } from '../../services/messagingService';
import { BarangayPickerSheet } from '../../components/common/BarangayPickerSheet';
import { useMessageBarangay } from '../../hooks/useMessageBarangay';
import { useAppSelector } from '../../store/hooks';
import { Conversation, RootStackParamList } from '../../types';

type Nav = NativeStackNavigationProp<RootStackParamList>;

const QUICK_MESSAGES = [
  'When will cleanup happen?',
  'Waste is getting worse',
  'Is the area safe?',
  'Thank you!',
];

export default function CitizenMessagesScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const navigation = useNavigation<Nav>();
  const { user } = useAppSelector((s) => s.auth);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [contactingAdmin, setContactingAdmin] = useState(false);
  const [pickingBarangay, setPickingBarangay] = useState(false);
  const { open: messageBarangay, opening: openingBarangay } = useMessageBarangay();

  useEffect(() => {
    if (!user?.uid) return;
    const unsub = subscribeToConversations(user.uid, setConversations);
    return unsub;
  }, [user?.uid]);

  const totalUnread = conversations.reduce((sum, c) => sum + (c.unreadCounts?.[user?.uid ?? ''] || 0), 0);

  const openChat = (conv: Conversation) => {
    const otherName = Object.entries(conv.participantNames)
      .find(([id]) => id !== user?.uid)?.[1] || 'Support';
    navigation.navigate('CitizenChat', conv.barangayId
      ? { conversationId: conv.id, participantName: otherName, receiverId: barangayInboxKey(conv.barangayId) }
      : { conversationId: conv.id, participantName: otherName });
  };

  const getInitials = (name: string) => name.split(' ').map((w) => w[0]).slice(0, 2).join('');

  const messageAdmin = async (prefill?: string) => {
    if (!user?.uid || contactingAdmin) return;
    setContactingAdmin(true);
    try {
      // Goes to the shared inbox of your own barangay: every Barangay Official there sees it.
      if (!user.barangayId) {
        Alert.alert('No barangay set', 'Your account has no barangay yet. Use "Message a barangay" to choose one.');
        return;
      }
      const name = `${user.firstName} ${user.lastName}`.trim() || 'Resident';
      const barangayName = user.barangay || user.barangayId;
      const conversationId = await getOrCreateBarangayConversation(
        { uid: user.uid, name, role: user.role }, { id: user.barangayId, name: barangayName },
      );
      const inbox = barangayInboxKey(user.barangayId);
      if (prefill) await sendMessage(conversationId, user.uid, name, 'citizen', inbox, prefill);
      navigation.navigate('CitizenChat', { conversationId, participantName: `Brgy. ${barangayName}`, receiverId: inbox });
    } catch {
      Alert.alert('Couldn’t open chat', 'Please try again.');
    } finally {
      setContactingAdmin(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Messages</Text>
      </View>

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <View style={styles.sectionRow}>
          <Text style={styles.sectionTitle}>Conversations</Text>
          {totalUnread > 0 && (
            <View style={styles.unreadBadge}>
              <Text style={styles.unreadBadgeText}>{totalUnread} unread</Text>
            </View>
          )}
        </View>

        {/* Any barangay in Cebu City, e.g. where the reported waterway is. */}
        <TouchableOpacity style={styles.brgyBtn} onPress={() => setPickingBarangay(true)} disabled={openingBarangay} activeOpacity={0.85}>
          <View style={[styles.avatar, { backgroundColor: colors.tealLight }]}>
            <Text style={{ fontSize: 18 }}>🏛️</Text>
          </View>
          <View style={styles.convBody}>
            <Text style={styles.brgyBtnTitle}>{openingBarangay ? 'Opening…' : 'Message a barangay'}</Text>
            <Text style={styles.convPreview} numberOfLines={2}>Choose any barangay in Cebu City, like where you saw or reported waste in a waterway.</Text>
          </View>
          <Text style={styles.brgyChevron}>›</Text>
        </TouchableOpacity>

        {conversations.length === 0 && (
          <TouchableOpacity style={styles.convItem} onPress={() => messageAdmin()} disabled={contactingAdmin} activeOpacity={0.85}>
            <View style={[styles.avatar, { backgroundColor: colors.tealLight }]}>
              <Text style={[styles.avatarText, { color: colors.tealDark }]}>BO</Text>
            </View>
            <View style={styles.convBody}>
              <Text style={styles.convName}>Message your Barangay Officials</Text>
              <Text style={styles.convPreview} numberOfLines={1}>
                {contactingAdmin ? 'Opening…' : 'Start a conversation with your barangay'}
              </Text>
            </View>
          </TouchableOpacity>
        )}

        {conversations.map((conv) => {
          const otherName = Object.entries(conv.participantNames)
            .find(([id]) => id !== user?.uid)?.[1] || 'Unknown';
          const isUnread = (conv.unreadCounts?.[user?.uid ?? ''] || 0) > 0;
          return (
            <TouchableOpacity
              key={conv.id}
              style={[styles.convItem, isUnread && styles.convUnread]}
              onPress={() => openChat(conv)}
              activeOpacity={0.85}
            >
              <View style={[styles.avatar, { backgroundColor: colors.blueBg }]}>
                <Text style={[styles.avatarText, { color: colors.blueText }]}>{getInitials(otherName)}</Text>
              </View>
              <View style={styles.convBody}>
                <Text style={styles.convName}>{otherName}</Text>
                <Text style={[styles.convPreview, isUnread && styles.convPreviewUnread]} numberOfLines={1}>
                  {conv.lastMessage || 'No messages yet'}
                </Text>
                {conv.reportTag && (
                  <View style={styles.convTag}><Text style={styles.convTagText}>{conv.reportTag}</Text></View>
                )}
              </View>
              <View style={styles.convMeta}>
                <Text style={styles.convTime}>
                  {conv.lastMessageTime ? new Date((conv.lastMessageTime as unknown as { seconds: number }).seconds * 1000).toLocaleTimeString([], { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit' }) : ''}
                </Text>
                {isUnread && <View style={styles.unreadDot} />}
              </View>
            </TouchableOpacity>
          );
        })}

        {/* Quick messages panel */}
        <View style={styles.quickPanel}>
          <Text style={styles.quickPanelTitle}>Quick message to your Barangay Officials</Text>
          <View style={styles.quickChips}>
            {QUICK_MESSAGES.map((msg) => (
              <TouchableOpacity
                key={msg}
                style={styles.quickChip}
                onPress={() => messageAdmin(msg)}
                disabled={contactingAdmin}
              >
                <Text style={styles.quickChipText}>{msg}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </ScrollView>

      <BarangayPickerSheet
        visible={pickingBarangay}
        title="Message a barangay"
        subtitle="Officials of the barangay you choose will see your message."
        homeId={user?.barangayId}
        onClose={() => setPickingBarangay(false)}
        onPick={(b) => { setPickingBarangay(false); messageBarangay(b); }}
      />
    </SafeAreaView>
  );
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
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { fontSize: 14, fontWeight: '600', color: Colors.textPrimary },
  unreadBadge: { backgroundColor: Colors.redBg, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 20 },
  unreadBadgeText: { fontSize: 11, color: Colors.redText, fontWeight: '500' },
  convItem: {
    backgroundColor: Colors.white, borderRadius: 16, padding: 14,
    flexDirection: 'row', alignItems: 'center', gap: 11,
    shadowColor: Colors.shadow, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 8, elevation: 1,
  },
  convUnread: { borderLeftWidth: 3, borderLeftColor: Colors.teal },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 14, fontWeight: '500' },
  convBody: { flex: 1, minWidth: 0 },
  convName: { fontSize: 13, fontWeight: '500', color: Colors.textPrimary },
  convPreview: { fontSize: 11, color: Colors.textMuted, marginTop: 2, overflow: 'hidden' },
  convPreviewUnread: { color: Colors.textPrimary, fontWeight: '500' },
  convTag: { backgroundColor: Colors.grayBg, borderRadius: 8, paddingHorizontal: 6, paddingVertical: 2, alignSelf: 'flex-start', marginTop: 3 },
  convTagText: { fontSize: 9, color: Colors.textMuted },
  convMeta: { alignItems: 'flex-end', gap: 5 },
  convTime: { fontSize: 10, color: Colors.textHint },
  unreadDot: { width: 9, height: 9, borderRadius: 4.5, backgroundColor: Colors.teal },
  brgyBtn: {
    backgroundColor: Colors.white, borderRadius: 16, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 11,
    borderWidth: 1, borderColor: Colors.tealMid,
  },
  brgyBtnTitle: { fontSize: 14, fontWeight: '700', color: Colors.tealDark },
  brgyChevron: { fontSize: 22, color: Colors.tealDark },
  quickPanel: { backgroundColor: Colors.grayBg, borderRadius: 12, padding: 11 },
  quickPanelTitle: { fontSize: 11, fontWeight: '500', color: Colors.textSecondary, marginBottom: 7 },
  quickChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  quickChip: {
    paddingHorizontal: 11, paddingVertical: 5, borderRadius: 20,
    borderWidth: 0.5, borderColor: Colors.tealMid, backgroundColor: Colors.tealLight,
  },
  quickChipText: { fontSize: 11, color: Colors.tealDark },
});
