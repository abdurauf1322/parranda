import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { LogOut, Egg, Sparkles } from 'lucide-react-native';
import { useAuth } from '../context/AuthContext';
import { useDialog } from '../context/DialogContext';
import { ROLE_LABELS } from '../types';
import { AiAnalystModal } from './AiAnalystModal';
import { COLORS, CONTAINER_MAX } from '../theme';

export const TopBar: React.FC = () => {
  const { user, logout } = useAuth();
  const { showConfirm } = useDialog();
  const [aiOpen, setAiOpen] = useState(false);

  const handleLogout = () => {
    showConfirm({
      title: 'Tizimdan chiqish',
      message: 'Tizimdan chiqishni xohlaysizmi?',
      confirmText: 'Chiqish',
      cancelText: 'Bekor qilish',
      destructive: true,
      onConfirm: logout,
    });
  };

  return (
    <View style={styles.outer}>
      <View style={styles.inner}>
        <View style={styles.brand}>
          <View style={styles.logoBox}>
            <Egg size={18} color="#090E1A" strokeWidth={2.5} />
          </View>
          <View>
            <Text style={styles.title} numberOfLines={1}>UYCHI PARRANDA</Text>
            <View style={styles.liveRow}>
              <View style={styles.liveDot} />
              <Text style={styles.liveText}>Jonli boshqaruv</Text>
            </View>
          </View>
        </View>

        {user && (
          <View style={styles.right}>
            <TouchableOpacity onPress={() => setAiOpen(true)} style={styles.aiBtn}>
              <Sparkles size={14} color={COLORS.amber} />
              <Text style={styles.aiBtnText}>AI</Text>
            </TouchableOpacity>
            <View style={styles.badge}>
              <Text style={styles.userName} numberOfLines={1}>
                {user.fullName.split(' ')[0]}
              </Text>
              <Text style={styles.roleText} numberOfLines={1}>
                {ROLE_LABELS[user.role] || user.role}
              </Text>
            </View>
            <TouchableOpacity onPress={handleLogout} style={styles.logoutBtn}>
              <LogOut size={17} color={COLORS.textMuted} />
            </TouchableOpacity>
          </View>
        )}
      </View>
      <AiAnalystModal visible={aiOpen} onClose={() => setAiOpen(false)} />
    </View>
  );
};

const styles = StyleSheet.create({
  outer: {
    backgroundColor: COLORS.bg,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  inner: {
    ...CONTAINER_MAX,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  brand: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  logoBox: {
    width: 30,
    height: 30,
    borderRadius: 9,
    backgroundColor: COLORS.amber,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  liveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 1,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.primary,
  },
  liveText: {
    color: COLORS.textDim,
    fontSize: 10,
    fontWeight: '600',
  },
  right: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  badge: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 9,
    alignItems: 'flex-end',
    maxWidth: 102,
  },
  userName: {
    color: COLORS.text,
    fontSize: 11.5,
    fontWeight: '700',
    maxWidth: 90,
  },
  roleText: {
    color: COLORS.primary,
    fontSize: 9.5,
    fontWeight: '600',
    maxWidth: 90,
  },
  logoutBtn: {
    padding: 8,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 9,
  },
  aiBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.amberSoft,
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.4)',
    paddingHorizontal: 8,
    paddingVertical: 7,
    borderRadius: 9,
  },
  aiBtnText: {
    color: COLORS.amber,
    fontSize: 12,
    fontWeight: '800',
  },
});
