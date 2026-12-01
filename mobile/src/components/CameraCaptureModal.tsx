import React, { useRef, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { CameraView, CameraType, useCameraPermissions } from 'expo-camera';
import { Camera, RefreshCw, X } from 'lucide-react-native';
import { COLORS } from '../theme';

interface Props {
  visible: boolean;
  onClose: () => void;
  onCapture: (base64: string) => Promise<void> | void;
}

export const CameraCaptureModal: React.FC<Props> = ({ visible, onClose, onCapture }) => {
  const [permission, requestPermission] = useCameraPermissions();
  const [facing, setFacing] = useState<CameraType>('back');
  const [capturing, setCapturing] = useState(false);
  const cameraRef = useRef<CameraView | null>(null);

  const handleSnap = async () => {
    if (!cameraRef.current || capturing) return;
    setCapturing(true);
    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.55,
        base64: true,
      });
      let raw: string | null =
        photo?.base64 || (photo?.uri?.startsWith('data:image') ? photo.uri : null);
      if (!raw && photo?.uri) {
        const resp = await fetch(photo.uri);
        const blob = await resp.blob();
        raw = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(String(reader.result || ''));
          reader.readAsDataURL(blob);
        });
      }
      if (raw) {
        const cleanBase64 = raw.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
        await onCapture(cleanBase64);
        onClose();
      }
    } catch (e) {
      console.warn('Suratga olishda xatolik:', e);
    } finally {
      setCapturing(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.container}>
        <View style={styles.topBar}>
          <Text style={styles.title}>Kamera (Foto-Hisobot)</Text>
          <TouchableOpacity onPress={onClose} style={styles.iconBtn}>
            <X size={20} color={COLORS.text} />
          </TouchableOpacity>
        </View>

        {!permission ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={COLORS.primary} />
          </View>
        ) : !permission.granted ? (
          <View style={styles.center}>
            <Camera size={44} color={COLORS.amber} />
            <Text style={styles.permText}>
              Suratga olish uchun kameraga ruxsat bering
            </Text>
            <TouchableOpacity style={styles.permBtn} onPress={requestPermission}>
              <Text style={styles.permBtnText}>Kameraga Ruxsat Berish</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.camWrap}>
            <CameraView ref={cameraRef} style={styles.camera} facing={facing} />
            <View style={styles.controls}>
              <TouchableOpacity
                style={styles.flipBtn}
                onPress={() => setFacing((f) => (f === 'back' ? 'front' : 'back'))}
              >
                <RefreshCw size={20} color={COLORS.text} />
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.shutterBtn, capturing && { opacity: 0.6 }]}
                onPress={handleSnap}
                disabled={capturing}
              >
                {capturing ? (
                  <ActivityIndicator color="#090E1A" />
                ) : (
                  <View style={styles.shutterInner} />
                )}
              </TouchableOpacity>

              <View style={{ width: 46 }} />
            </View>
          </View>
        )}
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: COLORS.bg,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  title: { color: COLORS.text, fontSize: 16, fontWeight: '700' },
  iconBtn: {
    padding: 8,
    backgroundColor: COLORS.surface,
    borderRadius: 10,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    gap: 16,
    backgroundColor: COLORS.bg,
  },
  permText: { color: COLORS.textMuted, fontSize: 15, textAlign: 'center' },
  permBtn: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: 20,
    paddingVertical: 13,
    borderRadius: 12,
  },
  permBtnText: { color: '#090E1A', fontWeight: '800', fontSize: 14 },
  camWrap: { flex: 1, position: 'relative' },
  camera: { flex: 1 },
  controls: {
    position: 'absolute',
    bottom: 28,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 24,
  },
  flipBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: 'rgba(15,23,42,0.75)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
  },
  shutterBtn: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 4,
    borderColor: '#FFF',
  },
  shutterInner: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: COLORS.primary,
  },
});
