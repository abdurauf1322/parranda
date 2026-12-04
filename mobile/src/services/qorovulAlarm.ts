import { Platform, Vibration } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { createAudioPlayer, setAudioModeAsync, AudioPlayer } from 'expo-audio';

export const QOROVUL_ALARM_CHANNEL_ID = 'uychi_qorovul_alarm_v1';
const STORAGE_KEY = '@uychi_qorovul_alarms_v1';

export interface QorovulAlarmItem {
  id: string;
  time: string; // "HH:MM"
  label: string;
  enabled: boolean;
  isDefault?: boolean;
}

export const DEFAULT_QOROVUL_ALARMS: QorovulAlarmItem[] = [
  { id: 'q-0000', time: '00:00', label: 'Tungi 1-aylanma', enabled: true, isDefault: true },
  { id: 'q-0200', time: '02:00', label: 'Tungi 2-aylanma', enabled: true, isDefault: true },
  { id: 'q-0400', time: '04:00', label: 'Tonggi 3-aylanma', enabled: true, isDefault: true },
  { id: 'q-0600', time: '06:00', label: 'Darvoza topshirish', enabled: true, isDefault: true },
];

let activePlayer: AudioPlayer | null = null;

export async function ensureQorovulAlarmChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    await Notifications.setNotificationChannelAsync(QOROVUL_ALARM_CHANNEL_ID, {
      name: 'Qorovul Budilnik (Patrul)',
      description: 'Tungi navbatchilik va aylanma budilnik signallari',
      importance: Notifications.AndroidImportance.MAX,
      sound: 'qorovul_alarm.wav',
      vibrationPattern: [0, 800, 400, 800, 400, 1000],
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      bypassDnd: true,
      enableVibrate: true,
      enableLights: true,
      lightColor: '#EF4444',
    });
  } catch (e) {
    console.warn('Qorovul alarm channel yaratishda xatolik:', e);
  }
}

export async function loadQorovulAlarms(): Promise<QorovulAlarmItem[]> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {}
  await saveQorovulAlarms(DEFAULT_QOROVUL_ALARMS);
  return DEFAULT_QOROVUL_ALARMS;
}

export async function saveQorovulAlarms(alarms: QorovulAlarmItem[]): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(alarms));
  } catch (e) {
    console.warn('Alarms saqlashda xatolik:', e);
  }
}

export async function cancelAllQorovulAlarms(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    for (const item of scheduled) {
      const data = item.content?.data as Record<string, any> | undefined;
      if (data?.type === 'qorovul_alarm') {
        await Notifications.cancelScheduledNotificationAsync(item.identifier);
      }
    }
  } catch (e) {
    console.warn('Alarmlarni bekor qilishda xatolik:', e);
  }
}

export async function cancelQorovulAlarm(alarmId: string): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    for (const item of scheduled) {
      const data = item.content?.data as Record<string, any> | undefined;
      if (data?.type === 'qorovul_alarm' && data?.alarmId === alarmId) {
        await Notifications.cancelScheduledNotificationAsync(item.identifier);
      }
    }
  } catch (e) {
    console.warn('Alarmni bekor qilishda xatolik:', e);
  }
}

export async function scheduleDailyQorovulAlarms(alarms: QorovulAlarmItem[]): Promise<number> {
  await saveQorovulAlarms(alarms);
  if (Platform.OS === 'web') return 0;

  await ensureQorovulAlarmChannel();
  await cancelAllQorovulAlarms();

  let count = 0;
  for (const alarm of alarms) {
    if (!alarm.enabled) continue;
    const parts = alarm.time.split(':');
    const hour = parseInt(parts[0], 10);
    const minute = parseInt(parts[1], 10);
    if (!Number.isFinite(hour) || !Number.isFinite(minute)) continue;

    try {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: `🚨 BUDILNIK (${alarm.time})`,
          body: `${alarm.label} — Postni va hududni tekshirish vaqti!`,
          sound: 'qorovul_alarm.wav',
          priority: Notifications.AndroidNotificationPriority.MAX,
          data: {
            type: 'qorovul_alarm',
            alarmId: alarm.id,
            time: alarm.time,
            label: alarm.label,
          },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DAILY,
          hour,
          minute,
          channelId: QOROVUL_ALARM_CHANNEL_ID,
        },
      });
      count += 1;
    } catch (e) {
      console.warn(`Alarm (${alarm.time}) rejalashtirishda xatolik:`, e);
    }
  }
  return count;
}

export async function scheduleSnoozeAlarm(label: string, minutes = 5): Promise<void> {
  if (Platform.OS === 'web') return;
  await ensureQorovulAlarmChannel();
  try {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: '⏰ SNOOZE BUDILNIK',
        body: `${label} — ${minutes} daqiqalik takroriy eslatma!`,
        sound: 'qorovul_alarm.wav',
        priority: Notifications.AndroidNotificationPriority.MAX,
        data: {
          type: 'qorovul_alarm',
          alarmId: `snooze-${Date.now()}`,
          time: 'Snooze',
          label,
        },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: minutes * 60,
        channelId: QOROVUL_ALARM_CHANNEL_ID,
      },
    });
  } catch (e) {
    console.warn('Snooze rejalashtirishda xatolik:', e);
  }
}

export async function startLoopingAlarmSound(): Promise<void> {
  stopLoopingAlarmSound();
  if (Platform.OS !== 'web') {
    try {
      Vibration.vibrate([0, 800, 400, 800, 400], true);
    } catch {}
  }
  try {
    await setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
      interruptionMode: 'doNotMix',
    });
    const player = createAudioPlayer(require('../../assets/sounds/qorovul_alarm.wav'));
    player.loop = true;
    player.volume = 1.0;
    player.play();
    activePlayer = player;
  } catch (e) {
    console.warn('Budilnik ovozini chalishda xatolik:', e);
  }
}

export function stopLoopingAlarmSound(): void {
  if (Platform.OS !== 'web') {
    try {
      Vibration.cancel();
    } catch {}
  }
  if (activePlayer) {
    try {
      activePlayer.pause();
      activePlayer.remove();
    } catch {}
    activePlayer = null;
  }
}
