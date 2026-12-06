import React, { useState, useCallback, useRef, useMemo, useEffect } from 'react';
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
  Modal,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';
import { Send, Megaphone, Users, Lock, ChevronDown, Check, X } from 'lucide-react-native';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { ChatMessage, User, ROLE_LABELS } from '../types';
import { COLORS, CONTAINER_MAX } from '../theme';

const DIRECTOR_ALLOWED_ROLES = ['kadrlar', 'statistikachi', 'ish_boshqaruvchi'];

export const ChatScreen: React.FC = () => {
  const { user } = useAuth();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [employees, setEmployees] = useState<User[]>([]);
  const [selectedRecipient, setSelectedRecipient] = useState<User | null>(null);
  const [lastSeenMap, setLastSeenMap] = useState<Record<string, number>>({});
  const [pickerOpen, setPickerOpen] = useState(false);
  const [text, setText] = useState('');
  const [isAnnouncement, setIsAnnouncement] = useState(false);

  const flatListRef = useRef<FlatList<ChatMessage>>(null);
  const hasAutoSelectedRef = useRef(false);

  const isDirector = user?.role === 'direktor';
  const canChatWithDirector = DIRECTOR_ALLOWED_ROLES.includes(user?.role || '');
  const seenStorageKey = user ? `@uychi_chat_last_seen_${user.id}` : null;

  // Load persisted read state
  useEffect(() => {
    if (!seenStorageKey) return;
    AsyncStorage.getItem(seenStorageKey)
      .then((raw) => {
        if (raw) setLastSeenMap(JSON.parse(raw));
      })
      .catch(() => {});
  }, [seenStorageKey]);

  const loadChat = useCallback(async () => {
    if (!user) return;
    const [chatRes, usersRes] = await Promise.allSettled([
      api.get(`/api/chat?userId=${user.id}&role=${user.role}`),
      api.get('/api/auth/users'),
    ]);

    let loadedMsgs: ChatMessage[] = [];
    let loadedEmps: User[] = [];

    if (chatRes.status === 'fulfilled' && Array.isArray(chatRes.value.data)) {
      loadedMsgs = chatRes.value.data;
      setMessages(loadedMsgs);
    }
    if (usersRes.status === 'fulfilled' && Array.isArray(usersRes.value.data)) {
      loadedEmps = usersRes.value.data.filter((u: User) => {
        if (u.id === user.id) return false;
        if (user.role === 'direktor') {
          return DIRECTOR_ALLOWED_ROLES.includes(u.role);
        }
        if (canChatWithDirector) {
          return true; // Kadrlar, Statistikachi, Ish boshqaruvchi Direktor bilan ham yoza oladi
        }
        return u.role !== 'direktor'; // Qolgan rollar Direktorga yoza olmaydi
      });
      setEmployees(loadedEmps);
    }

    // Auto-select the latest incoming sender's chat on initial entry
    if (!hasAutoSelectedRef.current) {
      const incoming = loadedMsgs.filter((m) => m.senderId !== user.id);
      const latest = incoming[incoming.length - 1] || loadedMsgs[loadedMsgs.length - 1];
      if (latest) {
        if (latest.recipientId) {
          const peerId = latest.senderId === user.id ? latest.recipientId : latest.senderId;
          const peer = loadedEmps.find((e) => e.id === peerId) || (user.role === 'direktor' ? loadedEmps[0] || null : null);
          setSelectedRecipient(peer);
        } else {
          setSelectedRecipient(user.role === 'direktor' ? loadedEmps[0] || null : null);
        }
        hasAutoSelectedRef.current = true;
      } else if (user.role === 'direktor' && loadedEmps.length > 0) {
        setSelectedRecipient(loadedEmps[0]);
        hasAutoSelectedRef.current = true;
      }
    }
  }, [user, canChatWithDirector]);

  useFocusEffect(
    useCallback(() => {
      hasAutoSelectedRef.current = false;
      loadChat();
      const timer = setInterval(() => {
        loadChat();
      }, 5000);
      return () => clearInterval(timer);
    }, [loadChat])
  );

  // Telegram-style per-thread message filtering
  const visibleMessages = useMemo(() => {
    if (!selectedRecipient) {
      return isDirector ? [] : messages.filter((m) => !m.recipientId);
    }
    return messages.filter(
      (m) =>
        (m.senderId === user?.id && m.recipientId === selectedRecipient.id) ||
        (m.senderId === selectedRecipient.id && m.recipientId === user?.id)
    );
  }, [messages, selectedRecipient, user?.id, isDirector]);

  // Mark currently open thread as read whenever messages or active thread changes
  useEffect(() => {
    if (!seenStorageKey || visibleMessages.length === 0) return;
    const activeKey = selectedRecipient ? String(selectedRecipient.id) : 'all';
    const maxId = Math.max(...visibleMessages.map((m) => Number(m.id) || 0));
    if (maxId > (lastSeenMap[activeKey] || 0)) {
      const next = { ...lastSeenMap, [activeKey]: maxId };
      setLastSeenMap(next);
      AsyncStorage.setItem(seenStorageKey, JSON.stringify(next)).catch(() => {});
    }
  }, [visibleMessages, selectedRecipient, seenStorageKey, lastSeenMap]);

  const broadcastMsgs = useMemo(
    () => messages.filter((m) => !m.recipientId),
    [messages]
  );
  const broadcastLastMsg = broadcastMsgs[broadcastMsgs.length - 1];

  const getThreadMsgs = useCallback(
    (empId: number) =>
      messages.filter(
        (m) =>
          (m.senderId === user?.id && m.recipientId === empId) ||
          (m.senderId === empId && m.recipientId === user?.id)
      ),
    [messages, user?.id]
  );

  const getUnreadCount = useCallback(
    (threadKey: string, threadMsgs: ChatMessage[]) => {
      const seenId = lastSeenMap[threadKey] || 0;
      return threadMsgs.filter(
        (m) => m.senderId !== user?.id && (Number(m.id) || 0) > seenId
      ).length;
    },
    [lastSeenMap, user?.id]
  );

  const broadcastUnread = useMemo(
    () => (!isDirector && selectedRecipient ? getUnreadCount('all', broadcastMsgs) : 0),
    [isDirector, selectedRecipient, getUnreadCount, broadcastMsgs]
  );

  // Build list of other threads with unread messages for the top unread bar
  const unreadThreads = useMemo(() => {
    const list: { key: string; emp: User | null; label: string; count: number }[] = [];
    if (broadcastUnread > 0) {
      list.push({
        key: 'all',
        emp: null,
        label: 'Hammaga',
        count: broadcastUnread,
      });
    }
    for (const emp of employees) {
      if (selectedRecipient?.id === emp.id) continue;
      const cnt = getUnreadCount(String(emp.id), getThreadMsgs(emp.id));
      if (cnt > 0) {
        list.push({
          key: String(emp.id),
          emp,
          label: emp.fullName,
          count: cnt,
        });
      }
    }
    return list;
  }, [broadcastUnread, employees, selectedRecipient?.id, getUnreadCount, getThreadMsgs]);

  const totalOtherUnread = useMemo(
    () => unreadThreads.reduce((s, t) => s + t.count, 0),
    [unreadThreads]
  );

  const sortedEmployees = useMemo(() => {
    return [...employees].sort((a, b) => {
      const aMsgs = getThreadMsgs(a.id);
      const bMsgs = getThreadMsgs(b.id);
      const aLastId = aMsgs.length > 0 ? Number(aMsgs[aMsgs.length - 1].id) || 0 : 0;
      const bLastId = bMsgs.length > 0 ? Number(bMsgs[bMsgs.length - 1].id) || 0 : 0;
      return bLastId - aLastId;
    });
  }, [employees, getThreadMsgs]);

  const handleSelectRecipient = (emp: User | null) => {
    hasAutoSelectedRef.current = true;
    setSelectedRecipient(emp);
    setPickerOpen(false);
    setTimeout(() => flatListRef.current?.scrollToEnd({ animated: false }), 80);
  };

  const handleSend = async () => {
    if (!text.trim() || !user) return;
    if (isDirector && !selectedRecipient) return;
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

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={90}
    >
      {/* Collapsible Recipient Picker Button + Unread Bar */}
      <View style={styles.selectorBarWrap}>
        <View style={[CONTAINER_MAX, styles.selectorBarInner]}>
          <TouchableOpacity
            style={styles.selectorBtn}
            onPress={() => setPickerOpen(true)}
            activeOpacity={0.8}
          >
            {selectedRecipient ? (
              <Lock size={15} color={COLORS.purple} />
            ) : (
              <Users size={15} color={COLORS.primary} />
            )}
            <View style={{ flex: 1 }}>
              <Text style={styles.selectorLabel}>Kimga yozish:</Text>
              <Text style={styles.selectorValue} numberOfLines={1}>
                {selectedRecipient
                  ? `${selectedRecipient.fullName} • ${ROLE_LABELS[selectedRecipient.role] || selectedRecipient.role}`
                  : 'Hammaga (Umumiy chat)'}
              </Text>
            </View>
            <View style={styles.selectorRight}>
              {totalOtherUnread > 0 && (
                <View style={styles.unreadHeaderBadge}>
                  <Text style={styles.unreadHeaderText}>{totalOtherUnread} yangi</Text>
                </View>
              )}
              <Text style={styles.selectorActionText}>Tanlash</Text>
              <ChevronDown size={16} color={COLORS.textMuted} />
            </View>
          </TouchableOpacity>

          {/* Unread messages pills from other coworkers right at the top */}
          {unreadThreads.length > 0 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.unreadRow}
            >
              {unreadThreads.map((t) => (
                <TouchableOpacity
                  key={t.key}
                  style={styles.unreadChip}
                  onPress={() => handleSelectRecipient(t.emp)}
                >
                  <View style={styles.unreadDot} />
                  <Text style={styles.unreadChipText} numberOfLines={1}>
                    {t.label} ({t.count})
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}
        </View>
      </View>

      {/* Active Conversation Thread */}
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

      {/* Message Input */}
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
                ? `${selectedRecipient.fullName} ga shaxsiy xabar...`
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

      {/* Collapsible Recipient List Modal */}
      <Modal visible={pickerOpen} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Chatni tanlang</Text>
              <TouchableOpacity onPress={() => setPickerOpen(false)}>
                <X size={20} color={COLORS.textMuted} />
              </TouchableOpacity>
            </View>

            <FlatList
              data={
                isDirector
                  ? sortedEmployees
                  : [{ id: -1, fullName: 'Hammaga (Umumiy chat)', role: 'all' } as unknown as User, ...sortedEmployees]
              }
              keyExtractor={(item) => String(item.id)}
              style={{ maxHeight: 420 }}
              renderItem={({ item }) => {
                const isAll = item.id === -1;
                const active = isAll ? !selectedRecipient : selectedRecipient?.id === item.id;
                const threadMsgs = isAll ? broadcastMsgs : getThreadMsgs(item.id);
                const count = threadMsgs.length;
                const unread = active ? 0 : getUnreadCount(isAll ? 'all' : String(item.id), threadMsgs);
                const lastMsg = isAll ? broadcastLastMsg : threadMsgs[threadMsgs.length - 1];
                const lastPreview = lastMsg
                  ? `${lastMsg.senderId === user?.id ? 'Siz' : lastMsg.senderName}: ${lastMsg.message}`
                  : isAll
                    ? 'Barcha xodimlar (Direktordan tashqari)'
                    : 'Hali yozishmalar yo‘q';
                const lastTime = lastMsg?.timestamp?.slice(11, 16) || lastMsg?.timestamp || '';
                return (
                  <TouchableOpacity
                    style={[styles.listRow, active && styles.listRowActive]}
                    onPress={() => handleSelectRecipient(isAll ? null : item)}
                  >
                    {isAll ? (
                      <Users size={16} color={COLORS.primary} />
                    ) : (
                      <Lock size={15} color={COLORS.purple} />
                    )}
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                        <Text style={styles.listName} numberOfLines={1}>
                          {item.fullName}
                          {!isAll ? ` • ${ROLE_LABELS[item.role] || item.role}` : ''}
                        </Text>
                        {!!lastTime && (
                          <Text style={{ color: COLORS.textDim, fontSize: 10 }}>{lastTime}</Text>
                        )}
                      </View>
                      <Text
                        style={[styles.listRole, lastMsg && { color: COLORS.textMuted }]}
                        numberOfLines={1}
                      >
                        {lastPreview}
                      </Text>
                    </View>
                    {unread > 0 ? (
                      <View style={styles.unreadModalBadge}>
                        <Text style={styles.unreadModalBadgeText}>{unread}</Text>
                      </View>
                    ) : count > 0 ? (
                      <View style={styles.countBadge}>
                        <Text style={styles.countBadgeText}>{count}</Text>
                      </View>
                    ) : null}
                    {active && <Check size={16} color={COLORS.primary} />}
                  </TouchableOpacity>
                );
              }}
            />
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  selectorBarWrap: {
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  selectorBarInner: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
  },
  selectorBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  selectorLabel: { color: COLORS.textDim, fontSize: 10, fontWeight: '700' },
  selectorValue: { color: COLORS.text, fontSize: 13, fontWeight: '800', marginTop: 1 },
  selectorRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  selectorActionText: { color: COLORS.sky, fontSize: 12, fontWeight: '700' },

  unreadHeaderBadge: {
    backgroundColor: COLORS.danger,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 10,
  },
  unreadHeaderText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },

  unreadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingTop: 2,
  },
  unreadChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(239,68,68,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(239,68,68,0.45)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
  },
  unreadDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: COLORS.danger,
  },
  unreadChipText: {
    color: COLORS.text,
    fontSize: 11,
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

  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 16,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  modalTitle: { color: COLORS.text, fontSize: 16, fontWeight: '800' },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 11,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.05)',
  },
  listRowActive: {
    backgroundColor: 'rgba(34, 197, 94, 0.12)',
  },
  listName: { color: COLORS.text, fontSize: 13, fontWeight: '700' },
  listRole: { color: COLORS.textDim, fontSize: 11, marginTop: 1 },
  countBadge: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 10,
  },
  countBadgeText: { color: COLORS.textMuted, fontSize: 11, fontWeight: '700' },
  unreadModalBadge: {
    backgroundColor: COLORS.danger,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 10,
  },
  unreadModalBadgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
});
