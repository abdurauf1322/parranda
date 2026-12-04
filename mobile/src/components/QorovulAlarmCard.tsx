import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Switch,
  Modal,
  TextInput,
} from 'react-native';
import * as Notifications from 'expo-notifications';
import { AlarmClock, Plus, BellRing, Trash2, CheckCircle2, Clock } from 'lucide-react-native';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useDialog } from '../context/DialogContext';
import {
  QorovulAlarmItem,
  loadQorovulAlarms,
  scheduleDailyQorovulAlarms,
  scheduleSnoozeAlarm,
  startLoopingAlarmSound,
  stopLoopingAlarmSound,
} from '../services/qorovulAlarm';
import { COLORS, CARD_SHADOW } from '../theme';

export const QorovulAlarmCard: React.FC = () => {
  const { user } = useAuth();
  const { showAlert } = useDialog();
  const [alarms, setAlarms] = useState<QorovulAlarmItem[]>([]);
  const [addModal, setAddModal] = useState(false);
  const [newTime, setNewTime] = useState('03:00');
  const [newLabel, setNewLabel] = useState('');

  // Active Ringing Modal state
  const [ringingAlarm, setRingingAlarm] = useState<{ time: string; label: string } | null>(null);
  const [savingCheckpoint, setSavingCheckpoint] = useState(false);

  const initAlarms = useCallback(async () => {
    const loaded = await loadQorovulAlarms();
    setAlarms(loaded);
    await scheduleDailyQorovulAlarms(loaded);
  }, []);

  useEffect(() => {
    initAlarms();

    const recvSub = Notifications.addNotificationReceivedListener((notif) => {
      const data = notif.request.content.data as Record<string, any> | undefined;
      if (data?.type === 'qorovul_alarm') {
        setRingingAlarm({
          time: String(data.time || 'Budilnik'),
          label: String(data.label || 'Tungi aylanma vaqti'),
        });
        startLoopingAlarmSound();
      }
    });

    const respSub = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data as Record<string, any> | undefined;
      if (data?.type === 'qorovul_alarm') {
        setRingingAlarm({
          time: String(data.time || 'Budilnik'),
          label: String(data.label || 'Tungi aylanma vaqti'),
        });
        startLoopingAlarmSound();
      }
    });

    return () => {
      recvSub.remove();
      respSub.remove();
      stopLoopingAlarmSound();
    };
  }, [initAlarms]);

  const toggleAlarm = async (id: string) => {
    const updated = alarms.map((a) => (a.id === id ? { ...a, enabled: !a.enabled } : a));
    setAlarms(updated);
    await scheduleDailyQorovulAlarms(updated);
  };

  const deleteAlarm = async (id: string) => {
    const updated = alarms.filter((a) => a.id !== id);
    setAlarms(updated);
    await scheduleDailyQorovulAlarms(updated);
  };

  const handleAddAlarm = async () => {
    const trimmed = newTime.trim();
    if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(trimmed)) {
      showAlert('Xatolik', 'Vaqtni HH:MM formatida kiriting (masalan: 03:30)', 'danger');
      return;
    }
    const item: QorovulAlarmItem = {
      id: `q-${Date.now()}`,
      time: trimmed,
      label: newLabel.trim() || 'Qo‘shimcha aylanma',
      enabled: true,
      isDefault: false,
    };
    const updated = [...alarms, item].sort((a, b) => a.time.localeCompare(b.time));
    setAlarms(updated);
    await scheduleDailyQorovulAlarms(updated);
    setNewLabel('');
    setAddModal(false);
  };

  const handleTestAlarm = () => {
    setRingingAlarm({
      time: new Date().toTimeString().slice(0, 5),
      label: 'Sinov budilniki — Tungi aylanma',
    });
    startLoopingAlarmSound();
  };

  const handleStartPatrol = async () => {
    stopLoopingAlarmSound();
    const current = ringingAlarm;
    setRingingAlarm(null);
    if (!user || !current) return;
    setSavingCheckpoint(true);
    try {
      await api.post('/api/notes', {
        userId: user.id,
        title: `🛡️ Postda / Aylanma (${current.time})`,
        content: `${user.fullName}: "${current.label}" budilnigini tasdiqladi va aylanmani boshladi.`,
      });
    } catch (e) {
      console.warn('Aylanma qaydi saqlanmadi:', e);
    } finally {
      setSavingCheckpoint(false);
    }
  };

  const handleSnooze = async () => {
    stopLoopingAlarmSound();
    const label = ringingAlarm?.label || 'Tungi aylanma';
    setRingingAlarm(null);
    await scheduleSnoozeAlarm(label, 5);
    showAlert('Snooze', 'Budilnik 5 daqiqadan keyin qayta chalinadi.', 'warning');
  };

  // Extra strict guard: only render for qorovul
  if (user?.role !== 'qorovul') return null;

  return (
    <View style={[styles.card, CARD_SHADOW]}>
      <View style={styles.headerRow}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <AlarmClock size={18} color={COLORS.danger} />
          <Text style={styles.title}>QOROVUL BUDILNIGI (PATRUL)</Text>
        </View>
        <View style={styles.headerActions}>
          <TouchableOpacity style={styles.testBtn} onPress={handleTestAlarm}>
            <BellRing size={13} color={COLORS.amber} />
            <Text style={styles.testBtnText}>Sinash</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.addBtn} onPress={() => setAddModal(true)}>
            <Plus size={14} color="#090E1A" />
            <Text style={styles.addBtnText}>Vaqt</Text>
          </TouchableOpacity>
        </View>
      </View>

      <Text style={styles.subHint}>
        Oflayn va qulflangan ekranda ham baland ovozda ishlaydi
      </Text>

      <View style={styles.list}>
        {alarms.map((a) => (
          <View key={a.id} style={[styles.row, !a.enabled && styles.rowDisabled]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.timeText, !a.enabled && { color: COLORS.textDim }]}>
                {a.time}
              </Text>
              <Text style={styles.labelText}>{a.label}</Text>
            </View>
            <Switch
              value={a.enabled}
              onValueChange={() => toggleAlarm(a.id)}
              trackColor={{ false: COLORS.borderStrong, true: 'rgba(34,197,94,0.45)' }}
              thumbColor={a.enabled ? COLORS.primary : COLORS.textDim}
            />
            {!a.isDefault && (
              <TouchableOpacity onPress={() => deleteAlarm(a.id)} style={{ padding: 6 }}>
                <Trash2 size={15} color={COLORS.danger} />
              </TouchableOpacity>
            )}
          </View>
        ))}
      </View>

      {/* Add Alarm Time Modal */}
      <Modal visible={addModal} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Yangi Budilnik Vaqti</Text>
            <Text style={styles.modalSub}>24-soat formatda kiriting (masalan: 03:30)</Text>
            <TextInput
              style={styles.input}
              value={newTime}
              onChangeText={setNewTime}
              placeholder="03:30"
              placeholderTextColor={COLORS.textDim}
            />
            <TextInput
              style={[styles.input, { marginTop: 10 }]}
              value={newLabel}
              onChangeText={setNewLabel}
              placeholder="Izoh (masalan: Ombor atrofi tekshiruvi)"
              placeholderTextColor={COLORS.textDim}
            />
            <View style={styles.modalBtns}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setAddModal(false)}>
                <Text style={{ color: COLORS.textMuted, fontWeight: '600' }}>Bekor</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.saveBtn} onPress={handleAddAlarm}>
                <Text style={{ color: '#090E1A', fontWeight: '800' }}>Qo‘shish</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Full-Screen Ringing / Snooze Modal */}
      <Modal visible={!!ringingAlarm} transparent={false} animationType="slide">
        <View style={styles.ringingScreen}>
          <View style={styles.ringingBadge}>
            <BellRing size={28} color="#090E1A" />
            <Text style={styles.ringingBadgeText}>DIQQAT! PATRUL VAQTI</Text>
          </View>

          <Text style={styles.ringingTime}>{ringingAlarm?.time}</Text>
          <Text style={styles.ringingLabel}>{ringingAlarm?.label}</Text>
          <Text style={styles.ringingSub}>
            Hududni aylanib chiqish va darvozani tekshirish kerak
          </Text>

          <View style={styles.ringingActions}>
            <TouchableOpacity
              style={styles.patrolBtn}
              onPress={handleStartPatrol}
              disabled={savingCheckpoint}
            >
              <CheckCircle2 size={24} color="#090E1A" />
              <Text style={styles.patrolBtnText}>POSTDAMAN / AYLANMANI BOSHLASH</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.snoozeBtn} onPress={handleSnooze}>
              <Clock size={18} color={COLORS.amber} />
              <Text style={styles.snoozeBtnText}>5 daqiqadan keyin eslatish (Snooze)</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(239,68,68,0.35)',
    padding: 14,
    marginBottom: 16,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  title: { color: COLORS.text, fontSize: 12, fontWeight: '900', letterSpacing: 0.5 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  testBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(245,158,11,0.14)',
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 8,
  },
  testBtnText: { color: COLORS.amber, fontSize: 11, fontWeight: '700' },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  addBtnText: { color: '#090E1A', fontSize: 11, fontWeight: '800' },
  subHint: { color: COLORS.textDim, fontSize: 11, marginTop: 4, marginBottom: 10 },

  list: { gap: 8 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.bg,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
  },
  rowDisabled: { opacity: 0.55 },
  timeText: { color: COLORS.text, fontSize: 22, fontWeight: '900', letterSpacing: 0.5 },
  labelText: { color: COLORS.textMuted, fontSize: 12, fontWeight: '600', marginTop: 1 },

  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 18,
  },
  modalTitle: { color: COLORS.text, fontSize: 16, fontWeight: '800', marginBottom: 4 },
  modalSub: { color: COLORS.textMuted, fontSize: 12, marginBottom: 12 },
  input: {
    backgroundColor: COLORS.bg,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '700',
  },
  modalBtns: { flexDirection: 'row', gap: 10, marginTop: 14 },
  cancelBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: COLORS.bg,
  },
  saveBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: COLORS.primary,
  },

  ringingScreen: {
    flex: 1,
    backgroundColor: '#090E1A',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  ringingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.danger,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 24,
    marginBottom: 24,
  },
  ringingBadgeText: { color: '#090E1A', fontSize: 13, fontWeight: '900', letterSpacing: 0.8 },
  ringingTime: { color: COLORS.text, fontSize: 64, fontWeight: '900', letterSpacing: 2 },
  ringingLabel: { color: COLORS.amber, fontSize: 22, fontWeight: '800', marginTop: 8, textAlign: 'center' },
  ringingSub: { color: COLORS.textMuted, fontSize: 14, textAlign: 'center', marginTop: 8, marginBottom: 40 },
  ringingActions: { width: '100%', maxWidth: 420, gap: 14 },
  patrolBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: COLORS.primary,
    paddingVertical: 18,
    paddingHorizontal: 16,
    borderRadius: 16,
  },
  patrolBtnText: { color: '#090E1A', fontSize: 15, fontWeight: '900', textAlign: 'center' },
  snoozeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: 'rgba(245,158,11,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.45)',
    paddingVertical: 15,
    borderRadius: 14,
  },
  snoozeBtnText: { color: COLORS.amber, fontSize: 14, fontWeight: '800' },
});
