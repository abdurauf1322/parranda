import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  FlatList,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  RefreshControl,
  Modal,
  TextInput,
  Alert,
  Platform,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Plus, CheckCircle2, Clock, Star, Edit2, Trash2 } from 'lucide-react-native';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useDialog } from '../context/DialogContext';
import { getRoleConfig } from '../config/roleConfig';
import { TaskItem, User, ROLE_LABELS } from '../types';
import { COLORS, CONTAINER_MAX, CARD_SHADOW } from '../theme';

export const TopshiriqlarScreen: React.FC = () => {
  const { user } = useAuth();
  const { showAlert, showConfirm } = useDialog();
  const rc = getRoleConfig(user?.role);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [filter, setFilter] = useState<'all' | 'pending' | 'done' | 'rated'>('all');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [refreshing, setRefreshing] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [building, setBuilding] = useState('1-Bino');
  const [dueTime, setDueTime] = useState('12:00');
  const [role, setRole] = useState('slesar');
  const [assigneeName, setAssigneeName] = useState('');
  const [staffList, setStaffList] = useState<User[]>([]);

  const [evalTask, setEvalTask] = useState<TaskItem | null>(null);
  const [score, setScore] = useState(5);
  const [evalNote, setEvalNote] = useState('');

  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);

  const loadTasks = useCallback(async () => {
    if (!user) return;
    try {
      const reqs: Promise<any>[] = [
        api.get(
          `/api/tasks?viewerRole=${encodeURIComponent(user.role)}&viewerName=${encodeURIComponent(user.fullName || '')}`
        ),
      ];
      if (rc.canAssignTasks) {
        reqs.push(api.get('/api/auth/users'));
      }
      const [tRes, uRes] = await Promise.all(reqs);
      if (Array.isArray(tRes.data)) setTasks(tRes.data);
      if (uRes && Array.isArray(uRes.data)) setStaffList(uRes.data);
    } catch (e) {
      console.warn('Topshiriqlar yuklashda xatolik:', e);
    }
  }, [user?.id, user?.role, user?.fullName, rc.canAssignTasks]);

  useFocusEffect(
    useCallback(() => {
      loadTasks();
    }, [loadTasks])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await loadTasks();
    setRefreshing(false);
  };

  const handleComplete = async (id: number | string) => {
    try {
      await api.put(`/api/tasks/${id}/status`, { status: 'bajarildi' });
      await loadTasks();
    } catch {
      showAlert('Xatolik', 'Topshiriqni yangilab bo‘lmadi', 'danger');
    }
  };

  const handleCreate = async () => {
    if (!title.trim()) {
      showAlert('Diqqat', 'Topshiriq sarlavhasini kiriting', 'warning');
      return;
    }
    const targetRole = rc.canAssignTasks ? role : (user?.role || 'slesar');
    const isSelf = !rc.canAssignTasks || (targetRole === user?.role && (!assigneeName || assigneeName === user?.fullName));
    const chosenStaff = staffList.find((s) => s.role === targetRole);
    const resolvedName = isSelf
      ? (user?.fullName || ROLE_LABELS[targetRole] || targetRole)
      : (assigneeName || chosenStaff?.fullName || ROLE_LABELS[targetRole] || targetRole);
    try {
      await api.post('/api/tasks', {
        title: title.trim(),
        description: desc.trim(),
        assignedToRole: targetRole,
        assignedToName: resolvedName,
        assignedByName: user?.fullName || 'Mobil ilova',
        assignedByRole: user?.role || 'ish_boshqaruvchi',
        building: building.trim() || '1-Bino',
        dueTime: dueTime.trim() || '12:00',
        priority: 'yuqori',
      });
      setTitle('');
      setDesc('');
      setModalOpen(false);
      setEditingTask(null);
      await loadTasks();
    } catch {
      showAlert('Xatolik', 'Topshiriq yaratishda xatolik', 'danger');
    }
  };

  const handleUpdateTask = async () => {
    if (!editingTask || !title.trim()) return;
    try {
      await api.put(`/api/tasks/${editingTask.id}`, {
        title: title.trim(),
        description: desc.trim(),
        assignedToRole: role,
        assignedToName: ROLE_LABELS[role] || role,
        building: building.trim() || '1-Bino',
        dueTime: dueTime.trim() || '12:00',
      });
      setEditingTask(null);
      setTitle('');
      setDesc('');
      await loadTasks();
    } catch {
      showAlert('Xatolik', 'Topshiriqni tahrirlab bo‘lmadi', 'danger');
    }
  };

  const handleDeleteTask = async (id: number | string) => {
    showConfirm({
      title: 'Topshiriqni o‘chirish',
      message: 'Ushbu topshiriqni o‘chirmoqchimisiz?',
      confirmText: 'O‘chirish',
      destructive: true,
      onConfirm: async () => {
        try {
          await api.delete(`/api/tasks/${id}`);
          await loadTasks();
        } catch {
          showAlert('Xatolik', 'Topshiriqni o‘chirib bo‘lmadi', 'danger');
        }
      },
    });
  };

  const handleEvaluate = async () => {
    if (!evalTask) return;
    try {
      await api.post(`/api/tasks/${evalTask.id}/evaluate`, {
        score,
        note: evalNote.trim(),
        evaluatedByName: user?.fullName || 'Direktor',
      });
      setEvalTask(null);
      setEvalNote('');
      await loadTasks();
    } catch {
      showAlert('Xatolik', 'Baholash saqlanmadi', 'danger');
    }
  };

  const filtered = tasks.filter((t) => {
    if (!rc.canAssignTasks) {
      if (t.assignedToRole !== user?.role) return false;
      if (t.assignedByRole === t.assignedToRole && user?.fullName && t.assignedByName !== user.fullName) {
        return false;
      }
    }
    if (roleFilter !== 'all' && t.assignedToRole !== roleFilter) return false;
    const isDone = t.status === 'bajarildi' || t.status === 'tasdiqlandi';
    if (filter === 'pending') return !isDone;
    if (filter === 'done') return t.status === 'bajarildi';
    if (filter === 'rated') return t.status === 'tasdiqlandi';
    return true;
  });

  return (
    <View style={styles.container}>
      <View style={styles.topWrap}>
        <View style={styles.header}>
          <Text style={styles.headerTitle}>Topshiriqlar ({filtered.length})</Text>
          <TouchableOpacity
            style={styles.addBtn}
            onPress={() => {
              const defaultRole = rc.canAssignTasks ? 'slesar' : (user?.role || 'slesar');
              setRole(defaultRole);
              const staff = staffList.find((s) => s.role === defaultRole);
              setAssigneeName(rc.canAssignTasks ? (staff?.fullName || '') : (user?.fullName || ''));
              setModalOpen(true);
            }}
          >
            <Plus size={16} color="#090E1A" strokeWidth={2.5} />
            <Text style={styles.addBtnText}>
              {rc.canAssignTasks ? 'Yangi' : 'O‘zimga eslatma'}
            </Text>
          </TouchableOpacity>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 6 }}>
          <View style={styles.filterRow}>
            {[
              { id: 'all', label: 'Hammasi' },
              { id: 'pending', label: 'Faol' },
              { id: 'done', label: 'Bajarilgan' },
              { id: 'rated', label: 'Tasdiqlangan' },
            ].map((f) => (
              <TouchableOpacity
                key={f.id}
                style={[styles.filterChip, filter === f.id && styles.filterChipActive]}
                onPress={() => setFilter(f.id as any)}
              >
                <Text style={[styles.filterText, filter === f.id && styles.filterTextActive]}>
                  {f.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </ScrollView>

        {rc.canAssignTasks && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 4 }}>
            <View style={styles.filterRow}>
              {['all', 'slesar', 'tuxumchi', 'elektrik', 'veterinar', 'haydovchi_tuxum', 'haydovchi_yem', 'qorovul', 'oshpaz', 'tozalik'].map((r) => (
                <TouchableOpacity
                  key={r}
                  style={[styles.roleFilterChip, roleFilter === r && styles.roleFilterActive]}
                  onPress={() => setRoleFilter(r)}
                >
                  <Text style={[styles.filterText, roleFilter === r && { color: COLORS.sky, fontWeight: '700' }]}>
                    {r === 'all' ? 'Barcha lavozimlar' : ROLE_LABELS[r] || r}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </ScrollView>
        )}
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={[CONTAINER_MAX, { padding: 16, paddingBottom: 32 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.primary} />}
        renderItem={({ item }) => {
          const done = item.status === 'bajarildi' || item.status === 'tasdiqlandi';
          const rated = item.status === 'tasdiqlandi';
          return (
            <View style={[styles.card, CARD_SHADOW, done && styles.cardDone]}>
              <View style={styles.cardTop}>
                <View style={styles.badgesRow}>
                  <View style={styles.roleTag}>
                    <Text style={styles.roleTagText}>
                      {ROLE_LABELS[item.assignedToRole] || item.assignedToRole}
                    </Text>
                  </View>
                  {!!item.building && (
                    <View style={styles.bldgTag}>
                      <Text style={styles.bldgTagText}>{item.building}</Text>
                    </View>
                  )}
                </View>

                {rated ? (
                  <View style={styles.starBadge}>
                    <Star size={13} color={COLORS.amber} fill={COLORS.amber} />
                    <Text style={styles.starText}>Tasdiqlangan ({item.evaluationScore || 5}/5)</Text>
                  </View>
                ) : done ? (
                  <View style={styles.doneBadge}>
                    <CheckCircle2 size={13} color={COLORS.primary} />
                    <Text style={styles.doneBadgeText}>Bajarildi</Text>
                  </View>
                ) : (
                  <Clock size={16} color={COLORS.amber} />
                )}
              </View>

              <Text style={[styles.cardTitle, done && { color: COLORS.textMuted }]}>{item.title}</Text>
              {!!item.description && <Text style={styles.cardDesc}>{item.description}</Text>}

              <View style={styles.metaBox}>
                <View style={styles.metaLine}>
                  <Text style={styles.metaKey}>Topshiriq berdi:</Text>
                  <Text style={styles.metaVal}>{item.assignedByName || 'Rahbar'}</Text>
                </View>
                <View style={styles.metaLine}>
                  <Text style={styles.metaKey}>Bajaruvchi:</Text>
                  <Text style={styles.metaVal}>{item.assignedToName || ROLE_LABELS[item.assignedToRole] || item.assignedToRole}</Text>
                </View>
                {!!item.dueTime && (
                  <View style={styles.metaLine}>
                    <Text style={styles.metaKey}>Muddat:</Text>
                    <Text style={[styles.metaVal, { color: COLORS.amber }]}>{item.dueTime}</Text>
                  </View>
                )}
              </View>

              {rated && (
                <View style={styles.ratedBox}>
                  <Text style={styles.ratedTitle}>⭐ Baholandi: {item.evaluationScore || 5} / 5 yulduz</Text>
                  {!!item.evaluationNote && (
                    <Text style={styles.ratedNote}>"{item.evaluationNote}"</Text>
                  )}
                </View>
              )}

              {!done && (
                <TouchableOpacity style={styles.doneBtn} onPress={() => handleComplete(item.id)}>
                  <Text style={styles.doneBtnText}>Bajarildi deb belgilash</Text>
                </TouchableOpacity>
              )}

              {done && !rated && rc.canEvaluateTasks && (
                <TouchableOpacity
                  style={styles.evalBtn}
                  onPress={() => {
                    setEvalTask(item);
                    setScore(5);
                  }}
                >
                  <Star size={14} color={COLORS.amber} />
                  <Text style={styles.evalBtnText}>Baholash (1–5 yulduz)</Text>
                </TouchableOpacity>
              )}

              {(rc.canAssignTasks || (item.assignedByName === user?.fullName && item.assignedToRole === user?.role)) && (
                <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 8 }}>
                  <TouchableOpacity
                    style={styles.smallEditBtn}
                    onPress={() => {
                      setEditingTask(item);
                      setTitle(item.title);
                      setDesc(item.description || '');
                      setBuilding(item.building || '1-Bino');
                      setDueTime(item.dueTime || '12:00');
                      setRole(item.assignedToRole || user?.role || 'slesar');
                    }}
                  >
                    <Edit2 size={12} color={COLORS.textMuted} />
                    <Text style={{ color: COLORS.textMuted, fontSize: 11, fontWeight: '600' }}>Tahrirlash</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => handleDeleteTask(item.id)} style={{ padding: 6 }}>
                    <Trash2 size={14} color={COLORS.danger} />
                  </TouchableOpacity>
                </View>
              )}
            </View>
          );
        }}
        ListEmptyComponent={<Text style={styles.empty}>Topshiriqlar topilmadi</Text>}
      />

      {/* Create / Edit Task Modal */}
      <Modal visible={modalOpen || !!editingTask} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              {editingTask
                ? 'Topshiriqni Tahrirlash'
                : rc.canAssignTasks
                  ? 'Yangi Topshiriq'
                  : 'O‘zimga Shaxsiy Eslatma'}
            </Text>
            <TextInput
              style={styles.input}
              placeholder="Topshiriq sarlavhasi"
              placeholderTextColor={COLORS.textDim}
              value={title}
              onChangeText={setTitle}
            />
            <TextInput
              style={[styles.input, { height: 70 }]}
              placeholder="Tavsif (ixtiyoriy)"
              placeholderTextColor={COLORS.textDim}
              multiline
              value={desc}
              onChangeText={setDesc}
            />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TextInput
                style={[styles.input, { flex: 1 }]}
                placeholder="Bino (1-Bino)"
                placeholderTextColor={COLORS.textDim}
                value={building}
                onChangeText={setBuilding}
              />
              <TextInput
                style={[styles.input, { width: 100 }]}
                placeholder="Muddat (12:00)"
                placeholderTextColor={COLORS.textDim}
                value={dueTime}
                onChangeText={setDueTime}
              />
            </View>
            {rc.canAssignTasks && (
              <>
                <Text style={styles.label}>Kimga biriktiriladi:</Text>
                <View style={styles.rolesWrap}>
                  {(staffList.length > 0
                    ? staffList
                    : ['slesar', 'tuxumchi', 'veterinar', 'elektrik', 'haydovchi_tuxum', 'haydovchi_yem', 'qorovul', 'oshpaz', 'tozalik', 'ish_boshqaruvchi', 'direktor'].map((r, idx) => ({
                        id: idx,
                        fullName: ROLE_LABELS[r] || r,
                        role: r,
                      }))
                  ).map((emp) => {
                    const active = role === emp.role && (!assigneeName || assigneeName === emp.fullName);
                    return (
                      <TouchableOpacity
                        key={`${emp.role}-${emp.id}`}
                        style={[styles.roleChip, active && styles.roleChipActive]}
                        onPress={() => {
                          setRole(emp.role);
                          setAssigneeName(emp.fullName);
                        }}
                      >
                        <Text style={[styles.roleChipText, active && { color: '#090E1A' }]}>
                          {emp.fullName} ({ROLE_LABELS[emp.role] || emp.role})
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            )}
            <View style={styles.modalBtns}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => {
                  setModalOpen(false);
                  setEditingTask(null);
                }}
              >
                <Text style={{ color: COLORS.textMuted, fontWeight: '600' }}>Bekor</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.saveBtn} onPress={editingTask ? handleUpdateTask : handleCreate}>
                <Text style={{ color: '#090E1A', fontWeight: '800' }}>{editingTask ? 'Saqlash' : 'Yaratish'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Evaluate Task Modal */}
      <Modal visible={!!evalTask} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Ishni Baholash</Text>
            <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 10, marginBottom: 14 }}>
              {[1, 2, 3, 4, 5].map((s) => (
                <TouchableOpacity key={s} onPress={() => setScore(s)}>
                  <Star size={30} color={COLORS.amber} fill={s <= score ? COLORS.amber : 'transparent'} />
                </TouchableOpacity>
              ))}
            </View>
            <TextInput
              style={styles.input}
              placeholder="Izoh (masalan: Sifatli va o‘z vaqtida bajarildi)"
              placeholderTextColor={COLORS.textDim}
              value={evalNote}
              onChangeText={setEvalNote}
            />
            <View style={styles.modalBtns}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setEvalTask(null)}>
                <Text style={{ color: COLORS.textMuted, fontWeight: '600' }}>Bekor</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.saveBtn} onPress={handleEvaluate}>
                <Text style={{ color: '#090E1A', fontWeight: '800' }}>Tasdiqlash</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  topWrap: { ...CONTAINER_MAX, paddingHorizontal: 16, paddingTop: 14 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  headerTitle: { color: COLORS.text, fontSize: 18, fontWeight: '800' },
  addBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: COLORS.primary, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
  addBtnText: { color: '#090E1A', fontWeight: '800', fontSize: 13 },
  filterRow: { flexDirection: 'row', gap: 6 },
  filterChip: { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, paddingHorizontal: 11, paddingVertical: 6, borderRadius: 9 },
  filterChipActive: { backgroundColor: COLORS.primarySoft, borderColor: COLORS.primary },
  roleFilterChip: { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
  roleFilterActive: { backgroundColor: COLORS.skySoft, borderColor: COLORS.sky },
  filterText: { color: COLORS.textMuted, fontSize: 12, fontWeight: '600' },
  filterTextActive: { color: COLORS.primary, fontWeight: '700' },
  card: { backgroundColor: COLORS.surface, borderRadius: 15, padding: 15, marginBottom: 10, borderWidth: 1, borderColor: COLORS.border },
  cardDone: { opacity: 0.84 },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  badgesRow: { flexDirection: 'row', gap: 6 },
  roleTag: { backgroundColor: COLORS.skySoft, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  roleTagText: { color: COLORS.sky, fontSize: 11, fontWeight: '700' },
  bldgTag: { backgroundColor: COLORS.surfaceAlt, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  bldgTagText: { color: COLORS.textMuted, fontSize: 11, fontWeight: '600' },
  starBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: COLORS.amberSoft, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  starText: { color: COLORS.amber, fontWeight: '700', fontSize: 11 },
  doneBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: COLORS.primarySoft, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  doneBadgeText: { color: COLORS.primary, fontWeight: '700', fontSize: 11 },
  cardTitle: { color: COLORS.text, fontSize: 15, fontWeight: '700', marginBottom: 4 },
  cardDesc: { color: COLORS.textMuted, fontSize: 13, marginBottom: 8 },
  metaBox: { backgroundColor: COLORS.bg, borderRadius: 10, padding: 10, gap: 4, marginBottom: 8, borderWidth: 1, borderColor: COLORS.border },
  metaLine: { flexDirection: 'row', justifyContent: 'space-between' },
  metaKey: { color: COLORS.textDim, fontSize: 11 },
  metaVal: { color: COLORS.text, fontSize: 11, fontWeight: '600' },
  ratedBox: { backgroundColor: COLORS.amberSoft, borderWidth: 1, borderColor: 'rgba(245,158,11,0.3)', borderRadius: 9, padding: 9, marginTop: 2 },
  ratedTitle: { color: COLORS.amber, fontSize: 12, fontWeight: '700' },
  ratedNote: { color: COLORS.textMuted, fontSize: 11, fontStyle: 'italic', marginTop: 2 },
  doneBtn: { backgroundColor: COLORS.primarySoft, borderWidth: 1, borderColor: COLORS.primary, borderRadius: 10, paddingVertical: 10, alignItems: 'center', marginTop: 4 },
  doneBtnText: { color: COLORS.primary, fontWeight: '700', fontSize: 13 },
  evalBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: COLORS.amberSoft, borderWidth: 1, borderColor: COLORS.amber, borderRadius: 10, paddingVertical: 9, marginTop: 4 },
  evalBtnText: { color: COLORS.amber, fontWeight: '700', fontSize: 12 },
  smallEditBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: COLORS.bg, borderWidth: 1, borderColor: COLORS.borderStrong, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 8 },
  empty: { color: COLORS.textDim, textAlign: 'center', marginTop: 40 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.72)', justifyContent: 'center', padding: 20 },
  modalCard: { ...CONTAINER_MAX, maxWidth: 460, backgroundColor: COLORS.surface, borderRadius: 18, padding: 20, borderWidth: 1, borderColor: COLORS.borderStrong },
  modalTitle: { color: COLORS.text, fontSize: 18, fontWeight: '700', marginBottom: 14 },
  input: { backgroundColor: COLORS.bg, borderWidth: 1, borderColor: COLORS.borderStrong, borderRadius: 10, padding: 12, color: COLORS.text, marginBottom: 10 },
  label: { color: COLORS.textMuted, fontSize: 12, marginBottom: 8 },
  rolesWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  roleChip: { backgroundColor: COLORS.bg, borderWidth: 1, borderColor: COLORS.borderStrong, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  roleChipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  roleChipText: { color: COLORS.textMuted, fontSize: 12, fontWeight: '600' },
  modalBtns: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  cancelBtn: { paddingHorizontal: 16, paddingVertical: 10 },
  saveBtn: { backgroundColor: COLORS.primary, paddingHorizontal: 18, paddingVertical: 10, borderRadius: 10 },
});
