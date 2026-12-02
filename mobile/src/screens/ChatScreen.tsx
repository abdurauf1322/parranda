import React, { useState, useCallback, useRef, useMemo } from 'react';
import {
  View,
  Text,
  FlatList,
  ScrollView,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Send, Megaphone, Users, Lock } from 'lucide-react-native';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { ChatMessage, User, ROLE_LABELS } from '../types';
import { COLORS, CONTAINER_MAX } from '../theme';

export const ChatScreen: React.FC = () => {
  const { user } = useAuth();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [employees, setEmployees] = useState<User[]>([]);
  const [selectedRecipient, setSelectedRecipient] = useState<User | null>(null);
  const [text, setText] = useState('');
  const [isAnnouncement, setIsAnnouncement] = useState(false);
  const flatListRef = useRef<FlatList<ChatMessage>>(null);

  const isDirector = user?.role === 'direktor';

  const loadChat = useCallback(async () => {
    if (!user || user.role === 'direktor') return;
    try {
      const [chatRes, usersRes] = await Promise.all([
        api.get(`/api/chat?userId=${user.id}&role=${user.role}`),
        api.get('/api/users'),
      ]);
      if (Array.isArray(chatRes.data)) setMessages(chatRes.data);
      if (Array.isArray(usersRes.data)) {
        setEmployees(
          usersRes.data.filter(
            (u: User) => u.role !== 'direktor' && u.id !== user.id
          )
        );
      }
    } catch (e) {
      console.warn('Chat yuklashda xatolik:', e);
    }
  }, [user]);

  useFocusEffect(
    useCallback(() => {
      loadChat();
      const timer = setInterval(() => {
        loadChat();
      }, 5000);
      return () => clearInterval(timer);
    }, [loadChat])
  );

  // Telegram-style per-thread message filtering:
  // - Hammaga (selectedRecipient === null): only broadcast messages (recipientId == null)
  // - 1-on-1 (selectedRecipient !== null): only messages between user.id and selectedRecipient.id
  const visibleMessages = useMemo(() => {
    if (!selectedRecipient) {
      return messages.filter((m) => !m.recipientId);
    }
    return messages.filter(
      (m) =>
        (m.senderId === user?.id && m.recipientId === selectedRecipient.id) ||
        (m.senderId === selectedRecipient.id && m.recipientId === user?.id)
    );
  }, [messages, selectedRecipient, user?.id]);

  // Count messages per thread for pills
  const broadcastCount = useMemo(
    () => messages.filter((m) => !m.recipientId).length,
    [messages]
  );

  const getThreadCount = (empId: number) =>
    messages.filter(
      (m) =>
        (m.senderId === user?.id && m.recipientId === empId) ||
        (m.senderId === empId && m.recipientId === user?.id)
    ).length;

  const handleSend = async () => {
    if (!text.trim() || !user || isDirector) return;
    const msgText = text.trim();
    setText('');
    try {
      await api.post('/api/chat', {
        senderId: user.id,
        senderName: user.fullName,
        senderRole: user.role,
        recipientId: selectedRecipient ? selectedRecipient.id : null,
        recipientName: selectedRecipient ? selectedRecipient.fullName : null,
        recipientRole: selectedRecipient ? selectedRecipient.role : null,
        message: msgText,
        isAnnouncement,
      });
      setIsAnnouncement(false);
      await loadChat();
      setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 120);
    } catch (e) {
      console.warn('Xabar yuborishda xatolik:', e);
    }
  };

  if (isDirector) {
    return (
      <View style={[styles.container, { justifyContent: 'center', alignItems: 'center', padding: 24 }]}>
        <Text style={{ color: COLORS.textMuted, fontSize: 15, fontWeight: '700' }}>
          Direktor uchun Chat bo‘limi o‘chirilgan.
        </Text>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={90}
    >
      {/* Telegram-style Chat Thread Switcher */}
      <View style={styles.recipientBarWrap}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[CONTAINER_MAX, styles.recipientBar]}
        >
          <TouchableOpacity
            style={[styles.recPill, !selectedRecipient && styles.recPillAllActive]}
            onPress={() => setSelectedRecipient(null)}
          >
            <Users size={13} color={!selectedRecipient ? '#090E1A' : COLORS.primary} />
            <Text style={[styles.recPillText, !selectedRecipient && styles.recPillTextActive]}>
              Hammaga ({broadcastCount})
            </Text>
          </TouchableOpacity>

          {employees.map((emp) => {
            const active = selectedRecipient?.id === emp.id;
            const count = getThreadCount(emp.id);
            return (
              <TouchableOpacity
                key={emp.id}
                style={[styles.recPill, active && styles.recPillPrivActive]}
                onPress={() => setSelectedRecipient(emp)}
              >
                <Lock size={12} color={active ? '#090E1A' : COLORS.purple} />
                <Text style={[styles.recPillText, active && styles.recPillTextActive]}>
                  {emp.fullName} • {ROLE_LABELS[emp.role] || emp.role}
                  {count > 0 ? ` (${count})` : ''}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* Active Thread Header */}
      <View style={styles.threadHeader}>
        <Text style={styles.threadHeaderText}>
          {selectedRecipient
            ? `🔒 ${selectedRecipient.fullName} (${ROLE_LABELS[selectedRecipient.role] || selectedRecipient.role}) bilan shaxsiy chat`
            : '👥 Hammaga — Umumiy guruh chati'}
        </Text>
      </View>

      <FlatList
        ref={flatListRef}
        data={visibleMessages}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={[CONTAINER_MAX, { padding: 16, paddingBottom: 24 }]}
        onContentSizeChange={() => flatListRef.current?.scrollToEnd({ animated: false })}
        renderItem={({ item }) => {
          const mine = item.senderId ? item.senderId === user?.id : item.senderName === user?.fullName;
          return (
            <View
              style={[
                styles.msgBox,
                mine ? styles.msgMine : styles.msgOther,
                selectedRecipient && styles.msgPrivateBorder,
                item.isAnnouncement && styles.msgAlert,
              ]}
            >
              <View style={styles.msgHeader}>
                <Text style={styles.sender}>
                  {item.senderName} • {ROLE_LABELS[item.senderRole] || item.senderRole}
                </Text>
                {item.isAnnouncement && (
                  <View style={styles.alertTag}>
                    <Megaphone size={10} color={COLORS.amber} />
                    <Text style={styles.alertTagText}>E’LON</Text>
                  </View>
                )}
              </View>
              <Text style={styles.msgText}>{item.message}</Text>
              <Text style={styles.time}>{item.timestamp?.slice(11, 16) || item.timestamp}</Text>
            </View>
          );
        }}
        ListEmptyComponent={
          <Text style={styles.empty}>
            {selectedRecipient
              ? `${selectedRecipient.fullName} bilan hali yozishmalar yo‘q`
              : 'Hozircha umumiy chatda xabarlar yo‘q'}
          </Text>
        }
      />

      <View style={styles.inputOuter}>
        <View style={styles.inputBar}>
          <TouchableOpacity
            style={[styles.alertBtn, isAnnouncement && styles.alertBtnActive]}
            onPress={() => setIsAnnouncement(!isAnnouncement)}
          >
            <Megaphone size={18} color={isAnnouncement ? '#090E1A' : COLORS.amber} />
          </TouchableOpacity>
          <TextInput
            style={styles.input}
            placeholder={
              selectedRecipient
                ? `${selectedRecipient.fullName} ga yozing...`
                : isAnnouncement
                  ? 'Hammaga muhim e’lon yozing...'
                  : 'Hammaga xabar yozing...'
            }
            placeholderTextColor={COLORS.textDim}
            value={text}
            onChangeText={setText}
            onSubmitEditing={handleSend}
          />
          <TouchableOpacity style={styles.sendBtn} onPress={handleSend}>
            <Send size={18} color="#090E1A" />
          </TouchableOpacity>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  recipientBarWrap: {
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  recipientBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  recPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
  },
  recPillAllActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  recPillPrivActive: {
    backgroundColor: COLORS.purple,
    borderColor: COLORS.purple,
  },
  recPillText: { color: COLORS.textMuted, fontSize: 12, fontWeight: '700' },
  recPillTextActive: { color: '#090E1A', fontWeight: '800' },

  threadHeader: {
    backgroundColor: 'rgba(15, 23, 42, 0.9)',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingVertical: 7,
    paddingHorizontal: 16,
  },
  threadHeaderText: {
    ...CONTAINER_MAX,
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: '700',
  },

  msgBox: {
    maxWidth: '86%',
    padding: 13,
    borderRadius: 15,
    marginBottom: 10,
    borderWidth: 1,
  },
  msgMine: {
    alignSelf: 'flex-end',
    backgroundColor: 'rgba(34, 197, 94, 0.14)',
    borderColor: 'rgba(34, 197, 94, 0.45)',
    borderBottomRightRadius: 4,
  },
  msgOther: {
    alignSelf: 'flex-start',
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderBottomLeftRadius: 4,
  },
  msgPrivateBorder: {
    borderColor: 'rgba(167, 139, 250, 0.55)',
  },
  msgAlert: {
    borderColor: COLORS.amber,
    backgroundColor: COLORS.amberSoft,
  },
  msgHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginBottom: 5 },
  sender: { color: COLORS.sky, fontSize: 11, fontWeight: '700' },
  alertTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: COLORS.amberSoft,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  alertTagText: { color: COLORS.amber, fontSize: 9, fontWeight: '800' },
  msgText: { color: COLORS.text, fontSize: 14, lineHeight: 20 },
  time: { color: COLORS.textDim, fontSize: 10, marginTop: 5, textAlign: 'right' },
  empty: { color: COLORS.textDim, textAlign: 'center', marginTop: 40 },
  inputOuter: {
    backgroundColor: COLORS.surface,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  inputBar: {
    ...CONTAINER_MAX,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
  },
  alertBtn: {
    width: 40,
    height: 40,
    borderRadius: 11,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  alertBtnActive: { backgroundColor: COLORS.amber, borderColor: COLORS.amber },
  input: {
    flex: 1,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: 11,
    paddingHorizontal: 14,
    paddingVertical: 10,
    color: COLORS.text,
  },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 11,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
