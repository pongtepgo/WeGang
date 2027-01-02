import * as Notifications from 'expo-notifications';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';
import type { StringKey } from '@/i18n/en';
import { isReminderId, offsetParts, parseOffsets, plannedReminders, reminderId } from './reminders';

export const REMINDER_CHANNEL = 'reminders';
export const EMERGENCY_CHANNEL = 'emergency';

// Show notifications that arrive while the app is open, too.
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

type T = (key: StringKey, vars?: Record<string, string | number>) => string;

export function offsetLabel(minutes: number, t: T): string {
  const { unit, n } = offsetParts(minutes);
  return t(`remind.${unit}` as 'remind.d', { n });
}

async function ensureChannel(t: T) {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(REMINDER_CHANNEL, {
    name: t('remind.channel'),
    importance: Notifications.AndroidImportance.HIGH,
  });
}

/** Loud, high-importance channel for emergency alerts (the push messages name it). */
export async function ensureEmergencyChannel(t: T) {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(EMERGENCY_CHANNEL, {
    name: t('emergency.channel'),
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 500, 250, 500, 250, 500],
    lightColor: '#d32f2f',
    sound: 'default',
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  });
}

const grantedListeners = new Set<() => void>();
/** Called when the person has just allowed notifications (so the phone can register for alerts). */
export function onNotificationsGranted(listener: () => void): () => void {
  grantedListeners.add(listener);
  return () => grantedListeners.delete(listener);
}

export async function hasNotificationPermission(): Promise<boolean> {
  return (await Notifications.getPermissionsAsync()).granted;
}

/** Asks the system (Android 13 and later show a prompt). Returns whether notifications are allowed. */
export async function requestNotificationPermission(t: T): Promise<boolean> {
  await ensureChannel(t); // the prompt only appears once a channel exists
  await ensureEmergencyChannel(t);
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  const granted = (await Notifications.requestPermissionsAsync()).granted;
  if (granted) grantedListeners.forEach((l) => l());
  return granted;
}

type TripRow = { uuid: string; name: string; depart_at: number | null; remind_offsets: string; remind_muted: number; access_lost: number };

/**
 * Makes the phone's scheduled reminders match the trips: cancels every departure reminder and schedules
 * the ones still to come. Safe to call any time (after a sync, an edit, a mute, a language change).
 * Without notification permission nothing is scheduled; asking for it is done where the person sets reminders.
 */
export async function syncReminders(db: SQLiteDatabase, t: T, now = Date.now()): Promise<number> {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  for (const n of scheduled) if (isReminderId(n.identifier)) await Notifications.cancelScheduledNotificationAsync(n.identifier);
  if (!(await hasNotificationPermission())) return 0;
  await ensureChannel(t);
  const trips = await db.getAllAsync<TripRow>(
    'SELECT uuid, name, depart_at, remind_offsets, remind_muted, access_lost FROM trips WHERE depart_at IS NOT NULL AND depart_at > ? AND remind_muted = 0 AND access_lost = 0',
    now
  );
  let count = 0;
  for (const trip of trips) {
    for (const r of plannedReminders(trip.depart_at, parseOffsets(trip.remind_offsets), now)) {
      await Notifications.scheduleNotificationAsync({
        identifier: reminderId(trip.uuid, r.offset),
        content: { title: trip.name, body: t('remind.body', { when: offsetLabel(r.offset, t) }), data: { type: 'reminder', tripUuid: trip.uuid } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(r.fireAt), channelId: REMINDER_CHANNEL },
      });
      count++;
    }
  }
  return count;
}
