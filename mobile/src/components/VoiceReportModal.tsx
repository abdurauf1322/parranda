import React, { useState, useRef } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Platform,
  Alert,
} from 'react-native';
import { Audio } from 'expo-av';
import { Mic, Square, CheckCircle2, RotateCcw, X } from 'lucide-react-native';
import { api, API_BASE_URL } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { COLORS, CONTAINER_MAX } from '../theme';

interface Props {
  visible: boolean;
  onClose: () => void;
  onSaved?: () => void;
}

export const VoiceReportModal: React.FC<Props> = ({ visible, onClose, onSaved }) => {
  const { user } = useAuth();
  const [recording, setRecording] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [transcript, setTranscript] = useState<string | null>(null);
  const [extracted, setExtracted] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);

  const nativeRecRef = useRef<Audio.Recording | null>(null);
  const webRecorderRef = useRef<any>(null);
  const webChunksRef = useRef<Blob[]>([]);

  const resetState = () => {
    setTranscript(null);
    setExtracted(null);
    setError(null);
  };

  const notify = (t: string, m: string) => {
    if (Platform.OS === 'web') window.alert(`${t}\n${m}`);
    else Alert.alert(t, m);
  };

  const startRecording = async () => {
    resetState();
    try {
      if (Platform.OS === 'web') {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const mr = new (window as any).MediaRecorder(stream);
        webChunksRef.current = [];
        mr.ondataavailable = (e: any) => {
          if (e.data?.size > 0) webChunksRef.current.push(e.data);
        };
        mr.start();
        webRecorderRef.current = { mr, stream };
        setRecording(true);
        return;
      }

      const perm = await Audio.requestPermissionsAsync();
      if (!perm.granted) {
        setError('Mikrofon ruxsati berilmadi');
        return;
      }
      await Audio.setAudioModeAsync({
        allowsRecordingIOS: true,
        playsInSilentModeIOS: true,
      });
      const { recording: rec } = await Audio.Recording.createAsync(
        Audio.RecordingOptionsPresets.HIGH_QUALITY
      );
      nativeRecRef.current = rec;
      setRecording(true);
    } catch (e: any) {
      setError(e?.message || 'Mikrofonni yoqib bo‘lmadi');
    }
  };

  const stopAndAnalyze = async () => {
    setRecording(false);
    setProcessing(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('role', user?.role || 'slesar');
      form.append('userId', String(user?.id || 1));
      form.append('userName', user?.fullName || 'Xodim');

      if (Platform.OS === 'web' && webRecorderRef.current) {
        const { mr, stream } = webRecorderRef.current;
        const blob: Blob = await new Promise((resolve) => {
          mr.onstop = () => {
            stream.getTracks().forEach((t: any) => t.stop());
            resolve(new Blob(webChunksRef.current, { type: 'audio/webm' }));
          };
          mr.stop();
        });
        form.append('file', blob, 'voice.webm');
      } else if (nativeRecRef.current) {
        await nativeRecRef.current.stopAndUnloadAsync();
        const uri = nativeRecRef.current.getURI();
        nativeRecRef.current = null;
        if (!uri) throw new Error('Audio fayl topilmadi');
        form.append('file', {
          uri,
          name: 'voice.m4a',
          type: 'audio/m4a',
        } as any);
      }

      const resp = await fetch(`${API_BASE_URL}/api/ai/voice-report`, {
        method: 'POST',
        body: form,
      });
      const json = await resp.json();
      if (!resp.ok) {
        throw new Error(json?.error || 'Ovozni tahlil qilishda xatolik');
      }
      setTranscript(json.transcript);
      setExtracted(json.extracted);
    } catch (e: any) {
      setError(e?.message || 'Serverga yuborishda xatolik');
    } finally {
      setProcessing(false);
    }
  };

  const handleConfirm = async () => {
    if (!extracted || !user) return;
    setSaving(true);
    try {
      const res = await api.post('/api/ai/voice-confirm', {
        userId: user.id,
        role: user.role,
        userName: user.fullName,
        extracted,
      });
      const msg = res.data?.result?.message || 'Ovozli hisobot saqlandi!';
      resetState();
      onClose();
      onSaved?.();
      notify('Muvaffaqiyatli', msg);
    } catch (e: any) {
      setError(e?.response?.data?.error || 'Saqlashda xatolik');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.header}>
            <Text style={styles.title}>Ovozli Hisobot (O‘zbekcha AI)</Text>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <X size={18} color={COLORS.textMuted} />
            </TouchableOpacity>
          </View>

          <Text style={styles.hint}>
            Mikrofonni bosib gapiring (masalan: "1-binoda qushlarni boqdim" yoki "Slesarga suv bosimini tekshirish topshirig‘i ber")
          </Text>

          {!!error && (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          )}

          {!extracted && (
            <View style={styles.micCenter}>
              <TouchableOpacity
                style={[styles.micBtn, recording && styles.micBtnActive]}
                onPress={recording ? stopAndAnalyze : startRecording}
                disabled={processing}
              >
                {processing ? (
                  <ActivityIndicator size="large" color="#090E1A" />
                ) : recording ? (
                  <Square size={28} color="#FFF" fill="#FFF" />
                ) : (
                  <Mic size={32} color="#090E1A" />
                )}
              </TouchableOpacity>
              <Text style={styles.micLabel}>
                {processing
                  ? 'Whisper + AI tahlil qilmoqda...'
                  : recording
                  ? 'Yozilmoqda... To‘xtatish uchun bosing'
                  : 'Gapirish uchun bosing'}
              </Text>
            </View>
          )}

          {extracted && (
            <View style={styles.resultBox}>
              <Text style={styles.resLabel}>ANIQLANGAN MATN:</Text>
              <Text style={styles.transcript}>"{transcript}"</Text>

              <Text style={[styles.resLabel, { marginTop: 10 }]}>BAJARILADIGAN AMAL:</Text>
              <View style={styles.actionPill}>
                <Text style={styles.actionPillText}>{extracted.actionType}</Text>
              </View>
              <Text style={styles.summary}>{extracted.summaryUz}</Text>

              <View style={styles.btnRow}>
                <TouchableOpacity style={styles.retryBtn} onPress={resetState}>
                  <RotateCcw size={15} color={COLORS.textMuted} />
                  <Text style={styles.retryText}>Qayta yozish</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.confirmBtn}
                  onPress={handleConfirm}
                  disabled={saving}
                >
                  {saving ? (
                    <ActivityIndicator color="#090E1A" />
                  ) : (
                    <>
                      <CheckCircle2 size={16} color="#090E1A" strokeWidth={2.5} />
                      <Text style={styles.confirmText}>Tasdiqlash va Saqlash</Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', justifyContent: 'center', padding: 20 },
  card: {
    ...CONTAINER_MAX,
    maxWidth: 460,
    backgroundColor: COLORS.surface,
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  title: { color: COLORS.text, fontSize: 17, fontWeight: '800' },
  closeBtn: { padding: 6 },
  hint: { color: COLORS.textMuted, fontSize: 12, marginBottom: 16, lineHeight: 18 },
  errorBox: { backgroundColor: COLORS.dangerSoft, borderWidth: 1, borderColor: COLORS.danger, borderRadius: 10, padding: 10, marginBottom: 12 },
  errorText: { color: '#FCA5A5', fontSize: 12, fontWeight: '600' },
  micCenter: { alignItems: 'center', paddingVertical: 20, gap: 12 },
  micBtn: {
    width: 78,
    height: 78,
    borderRadius: 39,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micBtnActive: { backgroundColor: COLORS.danger },
  micLabel: { color: COLORS.textMuted, fontSize: 13, fontWeight: '600' },
  resultBox: { backgroundColor: COLORS.bg, borderRadius: 14, padding: 14, borderWidth: 1, borderColor: COLORS.border },
  resLabel: { color: COLORS.textDim, fontSize: 10, fontWeight: '800', letterSpacing: 0.7 },
  transcript: { color: COLORS.text, fontSize: 14, fontStyle: 'italic', marginTop: 4 },
  actionPill: { alignSelf: 'flex-start', backgroundColor: COLORS.skySoft, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, marginTop: 4 },
  actionPillText: { color: COLORS.sky, fontSize: 11, fontWeight: '700' },
  summary: { color: COLORS.primary, fontSize: 14, fontWeight: '700', marginTop: 6 },
  btnRow: { flexDirection: 'row', gap: 10, marginTop: 16 },
  retryBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 11, borderRadius: 10, borderWidth: 1, borderColor: COLORS.borderStrong },
  retryText: { color: COLORS.textMuted, fontSize: 12, fontWeight: '600' },
  confirmBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: COLORS.primary, borderRadius: 10, paddingVertical: 11 },
  confirmText: { color: '#090E1A', fontWeight: '800', fontSize: 13 },
});
