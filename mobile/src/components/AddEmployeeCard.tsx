import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Modal,
  TextInput,
  FlatList,
} from 'react-native';
import { UserPlus, Users, X, ShieldOff, ShieldCheck } from 'lucide-react-native';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useDialog } from '../context/DialogContext';
import { User, ROLE_LABELS } from '../types';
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

const BRANCH_LIST = [
  { id: 'chortoq', label: 'Chortoq' },
  { id: 'pop', label: 'Pop' },
  { id: 'yangiqorgon', label: 'Yangiqo‘rg‘on' },
  { id: 'kosonsoy', label: 'Kosonsoy' },
  { id: 'norin', label: 'Norin' },
];

interface Props {
  onAdded?: () => void;
}

export const AddEmployeeCard: React.FC<Props> = ({ onAdded }) => {
  const { user } = useAuth();
  const { showAlert, showConfirm } = useDialog();

  const isKadrlar = user?.role === 'kadrlar';
  const isManager = user?.role === 'ish_boshqaruvchi';

  const [modalOpen, setModalOpen] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [managedUsers, setManagedUsers] = useState<User[]>([]);

  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('12345');
  const [phone, setPhone] = useState('+998');
  const [selectedBranch, setSelectedBranch] = useState<string>(user?.branchId || 'chortoq');
  const [selectedRole, setSelectedRole] = useState<string>(
    isKadrlar ? 'ish_boshqaruvchi' : 'slesar'
  );
  const [saving, setSaving] = useState(false);

  const allowedRoles = isKadrlar ? ['ish_boshqaruvchi'] : MANAGER_ALLOWED_ROLES;

  const loadManagedUsers = useCallback(async () => {
    try {
      const res = await api.get('/api/auth/users?includeInactive=1');
      if (Array.isArray(res.data)) {
        setManagedUsers(res.data.filter((u: User) => allowedRoles.includes(u.role)));
      }
    } catch {}
  }, [isKadrlar]);

  if (!isKadrlar && !isManager) return null;

  const handleOpenAdd = () => {
    setSelectedRole(isKadrlar ? 'ish_boshqaruvchi' : 'slesar');
    setSelectedBranch(user?.branchId || 'chortoq');
    setModalOpen(true);
  };

  const handleOpenManage = async () => {
    await loadManagedUsers();
    setManageOpen(true);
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
        branchId: selectedBranch,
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

  const handleToggleActive = (target: User) => {
    const nextActive = !target.isActive;
    showConfirm({
      title: nextActive ? 'Xodimni faollashtirish' : 'Xodimni bloklash',
      message: nextActive
        ? `${target.fullName} ning tizimga kirishini qayta ochmoqchimisiz?`
        : `${target.fullName} ni tizimdan chiqarib (bloklab) qo‘ymoqchimisiz?`,
      confirmText: nextActive ? 'Faollashtirish' : 'Bloklash',
      destructive: !nextActive,
      onConfirm: async () => {
        try {
          await api.put(`/api/auth/users/${target.id}/status`, {
            actorRole: user?.role,
            isActive: nextActive,
          });
          await loadManagedUsers();
          onAdded?.();
        } catch (e: any) {
          showAlert('Xatolik', e?.response?.data?.error || 'Holatni o‘zgartirib bo‘lmadi', 'danger');
        }
      },
    });
  };

  return (
    <>
      <View style={styles.actionsRow}>
        <TouchableOpacity
          style={[styles.cardBtn, CARD_SHADOW, { flex: 1 }]}
          onPress={handleOpenAdd}
          activeOpacity={0.85}
        >
          <View style={styles.iconWrap}>
            <UserPlus size={18} color="#090E1A" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.btnTitle}>
              {isKadrlar ? 'Ish boshqaruvchi qo‘shish' : 'Yangi ishchi qo‘shish'}
            </Text>
            <Text style={styles.btnSub} numberOfLines={1}>
              {isKadrlar ? 'Filial tanlab tayinlash' : 'Lavozim va filial tayinlash'}
            </Text>
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.manageBtn, CARD_SHADOW]}
          onPress={handleOpenManage}
          activeOpacity={0.85}
        >
          <Users size={18} color={COLORS.sky} />
          <Text style={styles.manageBtnText}>Boshqaruv</Text>
        </TouchableOpacity>
      </View>

      {/* Add Employee Modal */}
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

            <Text style={styles.label}>Filialni tanlang:</Text>
            <View style={styles.rolesWrap}>
              {BRANCH_LIST.map((b) => {
                const active = selectedBranch === b.id;
                return (
                  <TouchableOpacity
                    key={b.id}
                    style={[styles.roleChip, active && styles.branchChipActive]}
                    onPress={() => setSelectedBranch(b.id)}
                  >
                    <Text style={[styles.roleChipText, active && { color: '#090E1A' }]}>
                      {b.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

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

      {/* Manage / Deactivate Employees Modal */}
      <Modal visible={manageOpen} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {isKadrlar ? 'Ish Boshqaruvchilar' : 'Ishchilar Boshqaruvi'}
              </Text>
              <TouchableOpacity onPress={() => setManageOpen(false)}>
                <X size={20} color={COLORS.textMuted} />
              </TouchableOpacity>
            </View>
            <FlatList
              data={managedUsers}
              keyExtractor={(item) => String(item.id)}
              style={{ maxHeight: 380 }}
              renderItem={({ item }) => (
                <View style={styles.empRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.empName, !item.isActive && { color: COLORS.textDim }]}>
                      {item.fullName}
                    </Text>
                    <Text style={styles.empSub}>
                      @{item.username} • {ROLE_LABELS[item.role] || item.role} • {item.branchId || 'chortoq'}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={[
                      styles.statusBtn,
                      item.isActive ? styles.blockBtn : styles.activateBtn,
                    ]}
                    onPress={() => handleToggleActive(item)}
                  >
                    {item.isActive ? (
                      <ShieldOff size={13} color={COLORS.danger} />
                    ) : (
                      <ShieldCheck size={13} color={COLORS.primary} />
                    )}
                    <Text
                      style={{
                        color: item.isActive ? COLORS.danger : COLORS.primary,
                        fontSize: 11,
                        fontWeight: '800',
                      }}
                    >
                      {item.isActive ? 'Bloklash' : 'Ochish'}
                    </Text>
                  </TouchableOpacity>
                </View>
              )}
              ListEmptyComponent={
                <Text style={{ color: COLORS.textDim, textAlign: 'center', paddingVertical: 20 }}>
                  Xodimlar topilmadi
                </Text>
              }
            />
          </View>
        </View>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  actionsRow: { flexDirection: 'row', gap: 10 },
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
  manageBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(56,189,248,0.4)',
    paddingHorizontal: 14,
  },
  manageBtnText: { color: COLORS.sky, fontSize: 11, fontWeight: '800' },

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
  branchChipActive: { backgroundColor: COLORS.sky, borderColor: COLORS.sky },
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

  empRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.06)',
  },
  empName: { color: COLORS.text, fontSize: 13, fontWeight: '700' },
  empSub: { color: COLORS.textDim, fontSize: 11, marginTop: 2 },
  statusBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  blockBtn: {
    backgroundColor: 'rgba(239,68,68,0.12)',
    borderColor: 'rgba(239,68,68,0.4)',
  },
  activateBtn: {
    backgroundColor: 'rgba(34,197,94,0.12)',
    borderColor: 'rgba(34,197,94,0.4)',
  },
});
