import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Modal,
  TextInput,
} from 'react-native';
import { Egg, Edit2 } from 'lucide-react-native';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useDialog } from '../context/DialogContext';
import { TuxumSummary } from '../types';
import { COLORS, CARD_SHADOW } from '../theme';

export const TuxumManagerPlanCard: React.FC = () => {
  const { user } = useAuth();
  const { showAlert } = useDialog();
  const [summary, setSummary] = useState<TuxumSummary | null>(null);
  const [planModal, setPlanModal] = useState(false);
  const [planTargetInput, setPlanTargetInput] = useState('');
  const [planNotesInput, setPlanNotesInput] = useState('');
  const [saving, setSaving] = useState(false);

  const loadSummary = useCallback(async () => {
    try {
      const res = await api.get<TuxumSummary>('/api/tuxum/summary');
      setSummary(res.data);
    } catch {}
  }, []);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  if (user?.role !== 'ish_boshqaruvchi') return null;

  const plan = summary?.plan;
  const totals = summary?.totals;

  const handleSavePlan = async () => {
    const val = parseFloat(planTargetInput.replace(',', '.').trim());
    if (!Number.isFinite(val) || val <= 0) {
      showAlert('Diqqat', 'Bugungi fleyka rejasini kiriting', 'warning');
      return;
    }
    setSaving(true);
    try {
      await api.post('/api/tuxum/plan', {
        targetFleyka: val,
        assignedByName: user?.fullName || 'Ish boshqaruvchi',
        notes: planNotesInput.trim() || undefined,
      });
      setPlanModal(false);
      await loadSummary();
      showAlert('Saqlandi', 'Bugungi fleyka rejasi saqlandi va @tuxumchi ga xabar yuborildi.', 'success');
    } catch {
      showAlert('Xatolik', 'Rejani saqlab bo‘lmadi', 'danger');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={[styles.card, CARD_SHADOW]}>
      <View style={styles.header}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, minWidth: 0 }}>
          <Egg size={15} color={COLORS.amber} />
          <Text style={styles.title} numberOfLines={1}>TUXUM REJASI (@tuxumchi)</Text>
        </View>
        <TouchableOpacity
          style={styles.editBtn}
          onPress={() => {
            setPlanTargetInput(plan ? String(plan.targetFleyka) : '');
            setPlanNotesInput(plan?.notes || '');
            setPlanModal(true);
          }}
        >
          <Edit2 size={13} color={COLORS.amber} />
          <Text style={styles.editText}>{plan ? 'Tahrirlash' : 'Reja qo‘yish'}</Text>
        </TouchableOpacity>
      </View>

      {plan ? (
        <Text style={styles.mainText}>
          Bugungi reja: <Text style={{ color: COLORS.amber }}>{plan.targetFleyka} fleyka</Text> ({plan.targetDona.toLocaleString()} dona)
        </Text>
      ) : (
        <Text style={styles.subText}>Bugungi jo‘natish rejasi hali belgilanmagan</Text>
      )}

      {totals && (
        <Text style={styles.statsLine}>
          Yig‘ilgan: {totals.womenCountedFleyka} fl • Ketgan: {totals.dispatchedFleyka} fl • Qoldiq: {totals.remainingFleyka} fl
        </Text>
      )}

      <Modal visible={planModal} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Bugungi Tuxum Rejasi (Fleyka)</Text>
            <Text style={styles.modalSub}>1 fleyka = 30 dona tuxum</Text>
            <TextInput
              style={styles.input}
              keyboardType="decimal-pad"
              placeholder="Nechta fleyka jo‘natiladi? (masalan: 120)"
              placeholderTextColor={COLORS.textDim}
              value={planTargetInput}
              onChangeText={setPlanTargetInput}
            />
            <TextInput
              style={[styles.input, { marginTop: 8 }]}
              placeholder="Izoh (ixtiyoriy)"
              placeholderTextColor={COLORS.textDim}
              value={planNotesInput}
              onChangeText={setPlanNotesInput}
            />
            <View style={styles.modalBtns}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setPlanModal(false)}>
                <Text style={{ color: COLORS.textMuted, fontWeight: '600' }}>Bekor</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.saveBtn} onPress={handleSavePlan} disabled={saving}>
                <Text style={{ color: '#090E1A', fontWeight: '800' }}>
                  {saving ? 'Saqlanmoqda...' : 'Saqlash'}
                </Text>
              </TouchableOpacity>
            </View>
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
    borderColor: 'rgba(245,158,11,0.35)',
    padding: 14,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  title: { color: COLORS.textMuted, fontSize: 11, fontWeight: '800' },
  editBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(245,158,11,0.14)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  editText: { color: COLORS.amber, fontSize: 12, fontWeight: '700' },
  mainText: { color: COLORS.text, fontSize: 15, fontWeight: '800' },
  subText: { color: COLORS.textDim, fontSize: 13 },
  statsLine: { color: COLORS.textMuted, fontSize: 12, marginTop: 6 },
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
    backgroundColor: COLORS.amber,
  },
});
