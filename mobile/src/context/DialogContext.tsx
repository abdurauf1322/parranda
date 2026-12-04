import React, { createContext, useContext, useState, useCallback } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Pressable,
} from 'react-native';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react-native';
import { COLORS, CARD_SHADOW } from '../theme';

type DialogVariant = 'info' | 'success' | 'warning' | 'danger';

interface ConfirmOptions {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  destructive?: boolean;
  onConfirm: () => void | Promise<void>;
}

interface DialogState {
  visible: boolean;
  mode: 'alert' | 'confirm';
  title: string;
  message: string;
  variant: DialogVariant;
  confirmText: string;
  cancelText: string;
  onConfirm?: () => void | Promise<void>;
}

interface DialogContextValue {
  showAlert: (title: string, message: string, variant?: DialogVariant) => void;
  showConfirm: (options: ConfirmOptions) => void;
}

const DialogContext = createContext<DialogContextValue>({
  showAlert: () => {},
  showConfirm: () => {},
});

export const useDialog = () => useContext(DialogContext);

function inferVariant(title: string, fallback: DialogVariant = 'info'): DialogVariant {
  const t = title.toLowerCase();
  if (t.includes('xato') || t.includes('o‘chir') || t.includes('chiqish')) return 'danger';
  if (t.includes('diqqat') || t.includes('ruxsat') || t.includes('snooze') || t.includes('standart')) return 'warning';
  if (t.includes('saqlandi') || t.includes('tayyor') || t.includes('yuklandi') || t.includes('yuborildi') || t.includes('belgilandi')) return 'success';
  return fallback;
}

export const DialogProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<DialogState>({
    visible: false,
    mode: 'alert',
    title: '',
    message: '',
    variant: 'info',
    confirmText: 'Tushunarli',
    cancelText: 'Bekor',
  });
  const [busy, setBusy] = useState(false);

  const showAlert = useCallback((title: string, message: string, variant?: DialogVariant) => {
    setState({
      visible: true,
      mode: 'alert',
      title,
      message,
      variant: variant || inferVariant(title, 'info'),
      confirmText: 'Tushunarli',
      cancelText: 'Bekor',
    });
  }, []);

  const showConfirm = useCallback((options: ConfirmOptions) => {
    setState({
      visible: true,
      mode: 'confirm',
      title: options.title,
      message: options.message,
      variant: options.destructive ? 'danger' : 'warning',
      confirmText: options.confirmText || 'Tasdiqlash',
      cancelText: options.cancelText || 'Bekor',
      onConfirm: options.onConfirm,
    });
  }, []);

  const close = () => {
    if (busy) return;
    setState((prev) => ({ ...prev, visible: false, onConfirm: undefined }));
  };

  const handleConfirm = async () => {
    if (state.mode === 'confirm' && state.onConfirm) {
      try {
        setBusy(true);
        await state.onConfirm();
      } finally {
        setBusy(false);
        setState((prev) => ({ ...prev, visible: false, onConfirm: undefined }));
      }
    } else {
      close();
    }
  };

  const accent =
    state.variant === 'danger'
      ? COLORS.danger
      : state.variant === 'warning'
        ? COLORS.amber
        : state.variant === 'success'
          ? COLORS.primary
          : COLORS.sky;

  const iconBg =
    state.variant === 'danger'
      ? 'rgba(239,68,68,0.14)'
      : state.variant === 'warning'
        ? 'rgba(245,158,11,0.14)'
        : state.variant === 'success'
          ? 'rgba(34,197,94,0.14)'
          : 'rgba(56,189,248,0.14)';

  return (
    <DialogContext.Provider value={{ showAlert, showConfirm }}>
      {children}
      <Modal
        visible={state.visible}
        transparent
        animationType="fade"
        onRequestClose={close}
      >
        <Pressable style={styles.backdrop} onPress={close}>
          <Pressable style={[styles.card, CARD_SHADOW]} onPress={() => {}}>
            <View style={[styles.iconCircle, { backgroundColor: iconBg, borderColor: `${accent}55` }]}>
              {state.variant === 'danger' ? (
                <XCircle size={26} color={accent} />
              ) : state.variant === 'warning' ? (
                <AlertTriangle size={26} color={accent} />
              ) : state.variant === 'success' ? (
                <CheckCircle2 size={26} color={accent} />
              ) : (
                <Info size={26} color={accent} />
              )}
            </View>

            <Text style={styles.title}>{state.title}</Text>
            {!!state.message && <Text style={styles.message}>{state.message}</Text>}

            <View style={styles.btnRow}>
              {state.mode === 'confirm' && (
                <TouchableOpacity
                  style={styles.cancelBtn}
                  onPress={close}
                  disabled={busy}
                  activeOpacity={0.8}
                >
                  <Text style={styles.cancelText}>{state.cancelText}</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                style={[styles.confirmBtn, { backgroundColor: accent }]}
                onPress={handleConfirm}
                disabled={busy}
                activeOpacity={0.85}
              >
                <Text
                  style={[
                    styles.confirmText,
                    { color: state.variant === 'danger' ? '#FFFFFF' : '#090E1A' },
                  ]}
                >
                  {busy ? 'Bajarilmoqda...' : state.confirmText}
                </Text>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </DialogContext.Provider>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(3, 7, 18, 0.78)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 22,
  },
  card: {
    width: '100%',
    maxWidth: 390,
    backgroundColor: COLORS.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    padding: 22,
    alignItems: 'center',
  },
  iconCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  title: {
    color: COLORS.text,
    fontSize: 17,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: 6,
  },
  message: {
    color: COLORS.textMuted,
    fontSize: 13.5,
    lineHeight: 20,
    textAlign: 'center',
    marginBottom: 20,
  },
  btnRow: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
  },
  cancelBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
  },
  cancelText: {
    color: COLORS.textMuted,
    fontSize: 14,
    fontWeight: '700',
  },
  confirmBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 12,
  },
  confirmText: {
    fontSize: 14,
    fontWeight: '800',
  },
});
