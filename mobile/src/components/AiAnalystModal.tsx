import React, { useState } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { Sparkles, Send, X } from 'lucide-react-native';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { COLORS, CONTAINER_MAX } from '../theme';

interface Props {
  visible: boolean;
  onClose: () => void;
}

const QUICK_PROMPTS = [
  'Bugungi umumiy holat',
  'Kechikayotgan topshiriqlar',
  'Ombor va yem qoldig‘i',
  'Davomat tahlili',
];

export const AiAnalystModal: React.FC<Props> = ({ visible, onClose }) => {
  const { user } = useAuth();
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState<{ q: string; a: string; err?: boolean }[]>([]);

  const ask = async (qText?: string) => {
    const q = (qText ?? question).trim();
    if (!q || loading) return;
    if (!qText) setQuestion('');
    setLoading(true);
    try {
      const res = await api.post(
        '/api/ai/ask',
        {
          question: q,
          role: user?.role || 'slesar',
          userId: user?.id || 1,
          userName: user?.fullName || 'Xodim',
        },
        { timeout: 25000 }
      );
      setHistory((prev) => [{ q, a: res.data?.answer || 'Javob topilmadi' }, ...prev]);
    } catch (e: any) {
      const msg = e?.response?.data?.error || 'AI Tahlilchi bilan bog‘lanib bo‘lmadi';
      setHistory((prev) => [{ q, a: msg, err: true }, ...prev]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.container}>
        <View style={styles.header}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Sparkles size={20} color={COLORS.amber} />
            <Text style={styles.title}>AI Tahlilchi (Gemini)</Text>
          </View>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <X size={20} color={COLORS.textMuted} />
          </TouchableOpacity>
        </View>

        <View style={styles.bodyWrap}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ maxHeight: 44, marginBottom: 10 }}>
            <View style={styles.chipsRow}>
              {QUICK_PROMPTS.map((p) => (
                <TouchableOpacity key={p} style={styles.chip} onPress={() => ask(p)}>
                  <Text style={styles.chipText}>{p}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </ScrollView>

          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 20 }}>
            {loading && (
              <View style={styles.loadingCard}>
                <ActivityIndicator color={COLORS.amber} />
                <Text style={{ color: COLORS.textMuted, fontSize: 13 }}>
                  Baza ma’lumotlari tahlil qilinmoqda...
                </Text>
              </View>
            )}
            {history.length === 0 && !loading && (
              <Text style={styles.emptyText}>
                Yuqoridagi tezkor savollardan birini bosing yoki fabrika holati bo‘yicha istalgan savol bering.
              </Text>
            )}
            {history.map((item, idx) => (
              <View key={idx} style={[styles.qaCard, item.err && { borderColor: COLORS.danger }]}>
                <Text style={styles.qText}>{item.q}</Text>
                <Text style={[styles.aText, item.err && { color: '#FCA5A5' }]}>{item.a}</Text>
              </View>
            ))}
          </ScrollView>

          <View style={styles.inputRow}>
            <TextInput
              style={styles.input}
              placeholder="Savol yozing (masalan: Bugun kim kelmadi?)..."
              placeholderTextColor={COLORS.textDim}
              value={question}
              onChangeText={setQuestion}
              onSubmitEditing={() => ask()}
            />
            <TouchableOpacity style={styles.sendBtn} onPress={() => ask()} disabled={loading}>
              <Send size={18} color="#090E1A" />
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  header: {
    ...CONTAINER_MAX,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  title: { color: COLORS.text, fontSize: 17, fontWeight: '800' },
  closeBtn: { padding: 8, backgroundColor: COLORS.surface, borderRadius: 10 },
  bodyWrap: { ...CONTAINER_MAX, flex: 1, padding: 16 },
  chipsRow: { flexDirection: 'row', gap: 8 },
  chip: {
    backgroundColor: COLORS.amberSoft,
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.35)',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  chipText: { color: COLORS.amber, fontSize: 12, fontWeight: '700' },
  loadingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.surface,
    padding: 14,
    borderRadius: 12,
    marginBottom: 10,
  },
  emptyText: { color: COLORS.textDim, textAlign: 'center', marginTop: 40, fontSize: 13, lineHeight: 20 },
  qaCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  qText: { color: COLORS.sky, fontSize: 13, fontWeight: '700', marginBottom: 6 },
  aText: { color: COLORS.text, fontSize: 14, lineHeight: 21 },
  inputRow: { flexDirection: 'row', gap: 8, paddingTop: 10 },
  input: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    color: COLORS.text,
  },
  sendBtn: {
    width: 46,
    height: 46,
    borderRadius: 12,
    backgroundColor: COLORS.amber,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
