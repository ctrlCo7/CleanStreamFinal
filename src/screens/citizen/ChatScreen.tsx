import type { ScrollViewInstance } from 'react-native';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, ScrollView,
  StyleSheet, Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTheme } from '../../hooks/useTheme';
import { useKeyboardInset } from '../../hooks/useKeyboardInset';
import { formatMessageTime } from '../../utils/dates';
import { ThemeColors } from '../../constants/theme';
import { RootStackParamList, Message } from '../../types';
import { useAppSelector } from '../../store/hooks';
import { subscribeToMessages, sendMessage, markMessagesRead } from '../../services/messagingService';
import { BackIcon, SendIcon } from '../../components/common/TabIcons';

type Props = NativeStackScreenProps<RootStackParamList, 'CitizenChat'>;

const QUICK_REPLIES = ['When will it be cleaned?', 'Is it safe nearby?', 'Thank you!', 'Waste looks worse'];

export default function CitizenChatScreen({ navigation, route }: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { conversationId, participantName, receiverId: receiverParam } = route.params;
  const { user } = useAppSelector((s) => s.auth);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const scrollRef = useRef<ScrollViewInstance>(null);
  const keyboardInset = useKeyboardInset();

  // Keep the newest message in view when the keyboard opens.
  useEffect(() => {
    if (keyboardInset > 0) setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 50);
  }, [keyboardInset]);

  // A barangay inbox passes its key; otherwise derive the other participant's ID from
  // conversationId (format: uid1_uid2).
  const receiverId = receiverParam ?? (conversationId.includes('_')
    ? conversationId.split('_').find((p) => p !== user?.uid) ?? ''
    : '');

  useEffect(() => {
    if (!conversationId) return;
    const unsub = subscribeToMessages(conversationId, (msgs) => {
      setMessages(msgs);
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: false }), 100);
    });
    return unsub;
  }, [conversationId]);

  useEffect(() => {
    if (conversationId && user?.uid) {
      markMessagesRead(conversationId, user.uid).catch(() => null);
    }
  }, [conversationId, user?.uid]);

  const doSend = async (text?: string) => {
    const content = (text || input).trim();
    if (!content || !user || !receiverId) return;
    setInput('');

    try {
      await sendMessage(conversationId, user.uid, `${user.firstName} ${user.lastName}`, user.role, receiverId, content);
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
    } catch {
      Alert.alert('Message not sent', 'Please check your connection and try again.');
    }
  };


  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <View style={styles.chatHeader}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}><BackIcon size={18} /></TouchableOpacity>
        <View style={[styles.chatAvatar, { backgroundColor: colors.tealLight }]}>
          <Text style={[styles.chatAvatarText, { color: colors.tealDark }]}>
            {participantName.slice(0, 2).toUpperCase()}
          </Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.chatName}>{participantName}</Text>
          <Text style={styles.chatStatus}>
            <View style={styles.onlineDot} />
            {' '}Online
          </Text>
        </View>
      </View>

      <View style={{ flex: 1, paddingBottom: keyboardInset }}>
        {/* Messages */}
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={styles.chatBody}
          showsVerticalScrollIndicator={false}
          onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: false })}
        >
          {messages.map((msg) => {
            const isMe = msg.senderId === user?.uid;
            return (
              <View key={msg.id}>
                <View style={[styles.bubble, isMe ? styles.bubbleOut : styles.bubbleIn]}>
                  <Text style={[styles.bubbleText, isMe && { color: '#fff' }]}>{msg.content}</Text>
                </View>
                <Text style={[styles.bubbleTime, isMe ? styles.bubbleTimeR : styles.bubbleTimeL]}>
                  {isMe ? '' : `${msg.senderName} · `}{formatMessageTime(msg.timestamp)}
                </Text>
              </View>
            );
          })}
        </ScrollView>

        {/* Quick replies */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.quickReplies} contentContainerStyle={{ gap: 6, padding: 7 }}>
          {QUICK_REPLIES.map((qr) => (
            <TouchableOpacity key={qr} style={styles.qrChip} onPress={() => doSend(qr)}>
              <Text style={styles.qrChipText}>{qr}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {/* Input bar */}
        <View style={styles.inputBar}>
          <TextInput
            style={styles.input}
            placeholder="Type a message..."
            placeholderTextColor={colors.textHint}
            value={input}
            onChangeText={setInput}
            onSubmitEditing={() => doSend()}
            returnKeyType="send"
            multiline
          />
          <TouchableOpacity style={styles.sendBtn} onPress={() => doSend()}>
            <SendIcon size={16} />
          </TouchableOpacity>
        </View>
      </View>
    </SafeAreaView>
  );
}

const createStyles = (Colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.grayBg },
  chatHeader: {
    backgroundColor: Colors.white, padding: 10, paddingHorizontal: 14,
    flexDirection: 'row', alignItems: 'center', gap: 11,
    borderBottomWidth: 0.5, borderBottomColor: Colors.border,
  },
  backBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: Colors.grayBg, alignItems: 'center', justifyContent: 'center' },
  chatAvatar: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  chatAvatarText: { fontSize: 13, fontWeight: '500' },
  chatName: { fontSize: 14, fontWeight: '500', color: Colors.textPrimary },
  chatStatus: { fontSize: 11, color: Colors.textMuted, flexDirection: 'row', alignItems: 'center' },
  onlineDot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: Colors.teal, display: 'flex' },
  chatBody: { padding: 12, gap: 0, paddingBottom: 8 },
  bubble: { maxWidth: '80%', padding: 9, paddingHorizontal: 12, borderRadius: 16, marginBottom: 0 },
  bubbleIn: {
    alignSelf: 'flex-start', backgroundColor: Colors.white,
    borderBottomLeftRadius: 3, borderWidth: 0.5, borderColor: Colors.border,
  },
  bubbleOut: { alignSelf: 'flex-end', backgroundColor: Colors.teal, borderBottomRightRadius: 3 },
  bubbleText: { fontSize: 12, lineHeight: 18, color: Colors.textPrimary },
  bubbleTime: { fontSize: 10, color: Colors.textHint, marginBottom: 6 },
  bubbleTimeL: { alignSelf: 'flex-start', marginLeft: 4 },
  bubbleTimeR: { alignSelf: 'flex-end', marginRight: 4 },
  quickReplies: {
    backgroundColor: Colors.white, borderTopWidth: 0.5,
    borderTopColor: Colors.border, maxHeight: 50,
  },
  qrChip: {
    paddingHorizontal: 11, paddingVertical: 5, borderRadius: 20,
    borderWidth: 0.5, borderColor: Colors.tealMid, backgroundColor: Colors.tealLight,
  },
  qrChipText: { fontSize: 11, color: Colors.tealDark },
  inputBar: {
    backgroundColor: Colors.white, borderTopWidth: 0.5, borderTopColor: Colors.border,
    padding: 8, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 8,
  },
  input: {
    flex: 1, backgroundColor: Colors.grayBg, borderRadius: 22,
    paddingHorizontal: 13, paddingVertical: 8, fontSize: 12, color: Colors.textPrimary,
    maxHeight: 80,
  },
  sendBtn: {
    width: 38, height: 38, borderRadius: 19, backgroundColor: Colors.teal,
    alignItems: 'center', justifyContent: 'center',
  },
});
