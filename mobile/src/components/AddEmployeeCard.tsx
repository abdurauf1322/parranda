import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Modal,
  TextInput,
} from 'react-native';
import { UserPlus, X } from 'lucide-react-native';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useDialog } from '../context/DialogContext';
import { ROLE_LABELS } from '../types';
import { COLORS, CARD_SHADOW } from '../theme';

const MANAGER_ALLOWED_ROLES = [
  'slesar',
  'tuxumchi',
  'veterinar',
  'elektrik',
  'haydovchi_tuxum',
  'haydovchi_yem',
  'qorovul',
  'oshpaz',
  'tozalik',
];

interface Props {
  onAdded?: () => void;
}

export const AddEmployeeCard: React.FC<Props> = ({ onAdded }) => {
  const { user } = useAuth();
  const { showAlert } = useDialog();

  const isKadrlar = user?.role === 'kadrlar';
  const isManager = user?.role === 'ish_boshqaruvchi';

  const [modalOpen, setModalOpen] = useState(false);
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('12345');
  const [phone, setPhone] = useState('+998');
  const [selectedRole, setSelectedRole] = useState<string>(
    isKadrlar ? 'ish_boshqaruvchi' : 'slesar'
  );
  const [saving, setSaving] = useState(false);

  if (!isKadrlar && !isManager) return null;

  const allowedRoles = isKadrlar ? ['ish_boshqaruvchi'] : MANAGER_ALLOWED_ROLES;

  const handleOpen = () => {
    setSelectedRole(isKadrlar ? 'ish_boshqaruvchi' : 'slesar');
    setModalOpen(true);
  };

  const handleCreate = async () => {
    if (!fullName.trim() || !username.trim()) {
      showAlert('Diqqat', 'Xodimning F.I.Sh va loginini kiriting', 'warning');
      return;
    }
    setSaving(true);
    try {
      await api.post('/api/auth/users', {
        creatorRole: user?.role,
        branchId: user?.branchId || 'chortoq',
        fullName: fullName.trim(),
        username: username.trim().toLowerCase(),
        password: password.trim() || '12345',
        phone: phone.trim(),
        role: isKadrlar ? 'ish_boshqaruvchi' : selectedRole,
      });
      setFullName('');
      setUsername('');
      setPassword('12345');
      setPhone('+998');
      setModalOpen(false);
      onAdded?.();
      showAlert(
        'Qo‘shildi',
        `${fullName.trim()} (${ROLE_LABELS[isKadrlar ? 'ish_boshqaruvchi' : selectedRole] || selectedRole}) tizimga qo‘shildi!`,
        'success'
      );
    } catch (e: any) {
      showAlert(
        'Xatolik',
        e?.response?.data?.error || 'Xodimni qo‘shib bo‘lmadi',
        'danger'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <TouchableOpacity
        style={[styles.cardBtn, CARD_SHADOW]}
        onPress={handleOpen}
        activeOpacity={0.85}
      >
        <View style={styles.iconWrap}>
          <UserPlus size={18} color="#090E1A" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.btnTitle}>
            {isKadrlar ? 'Ish boshqaruvchi qo‘shish' : 'Yangi ishchi qo‘shish'}
          </Text>
          <Text style={styles.btnSub}>
            {isKadrlar
              ? 'Faqat Ish Boshqaruvchi (@ish_boshqaruvchi) lavozimi uchun'
              : 'Ish boshqaruvchidan past lavozimlarga xodim qo‘shish va tayinlash'}
          </Text>
        </View>
      </TouchableOpacity>

      <Modal visible={modalOpen} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {isKadrlar ? 'Ish Boshqaruvchi Qo‘shish' : 'Yangi Ishchi Qo‘shish'}
              </Text>
              <TouchableOpacity onPress={() => setModalOpen(false)}>
                <X size={20} color={COLORS.textMuted} />
              </TouchableOpacity>
            </View>

            <Text style={styles.label}>To‘liq ism (F.I.Sh)</Text>
            <TextInput
              style={styles.input}
              placeholder="Masalan: Karimov Dilshod"
              placeholderTextColor={COLORS.textDim}
              value={fullName}
              onChangeText={setFullName}
            />

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Login</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Masalan: slesar2"
                  placeholderTextColor={COLORS.textDim}
                  autoCapitalize="none"
                  value={username}
                  onChangeText={setUsername}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Parol</Text>
                <TextInput
                  style={styles.input}
                  placeholder="12345"
                  placeholderTextColor={COLORS.textDim}
                  value={password}
                  onChangeText={setPassword}
                />
              </View>
            </View>

            <Text style={styles.label}>Telefon raqami</Text>
            <TextInput
              style={styles.input}
              placeholder="+998901234567"
              placeholderTextColor={COLORS.textDim}
              value={phone}
              onChangeText={setPhone}
            />

            <Text style={styles.label}>Lavozim tayinlash:</Text>
            <View style={styles.rolesWrap}>
              {allowedRoles.map((r) => {
                const active = (isKadrlar ? 'ish_boshqaruvchi' : selectedRole) === r;
                return (
                  <TouchableOpacity
                    key={r}
                    style={[styles.roleChip, active && styles.roleChipActive]}
                    onPress={() => setSelectedRole(r)}
                    disabled={isKadrlar}
                  >
                    <Text style={[styles.roleChipText, active && { color: '#090E1A' }]}>
                      {ROLE_LABELS[r] || r}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.modalBtns}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setModalOpen(false)}>
                <Text style={{ color: COLORS.textMuted, fontWeight: '600' }}>Bekor</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.saveBtn} onPress={handleCreate} disabled={saving}>
                <Text style={{ color: '#090E1A', fontWeight: '800' }}>
                  {saving ? 'Qo‘shilmoqda...' : 'Qo‘shish'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  cardBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(34,197,94,0.4)',
    padding: 13,
  },
  iconWrap: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnTitle: { color: COLORS.text, fontSize: 14, fontWeight: '800' },
  btnSub: { color: COLORS.textMuted, fontSize: 11, marginTop: 2 },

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
    padding: 18,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  modalTitle: { color: COLORS.text, fontSize: 16, fontWeight: '800' },
  label: { color: COLORS.textMuted, fontSize: 11, fontWeight: '700', marginTop: 8, marginBottom: 4 },
  input: {
    backgroundColor: COLORS.bg,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: COLORS.text,
    fontSize: 14,
  },
  rolesWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  roleChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
  },
  roleChipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  roleChipText: { color: COLORS.textMuted, fontSize: 11, fontWeight: '700' },
  modalBtns: { flexDirection: 'row', gap: 10, marginTop: 16 },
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
});
