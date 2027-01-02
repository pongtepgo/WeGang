import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { useI18n } from '@/i18n';
import { useAuth } from '@/auth/AuthProvider';
import { ensureEmergencyChannel, onNotificationsGranted, syncReminders } from '@/lib/notifications';
import { registerPushToken } from '@/lib/push';
import { supabase } from '@/lib/supabase';
import { useSync } from '@/sync/SyncProvider';

/** Keeps scheduled reminders in step with the trips, and opens the trip when a notification is tapped. */
export function NotificationEffects() {
  const db = useSQLiteContext();
  const router = useRouter();
  const { t, lang } = useI18n();
  const { dataVersion } = useSync();
  const userId = useAuth().user?.id ?? null;
  const [grantTick, setGrantTick] = useState(0);
  // Emergency alerts: create the loud channel and register this phone for the signed-in person.
  useEffect(() => onNotificationsGranted(() => setGrantTick((n) => n + 1)), []);
  useEffect(() => {
    ensureEmergencyChannel(t).catch(() => undefined);
  }, [lang]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!supabase || !userId) return;
    registerPushToken(supabase).catch(() => undefined);
  }, [userId, grantTick]);
  // Trips change through syncs and edits; the language changes the notification text.
  useEffect(() => {
    syncReminders(db, t).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, dataVersion, lang]);
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    const data = response?.notification.request.content.data as { type?: string; tripUuid?: string; alertId?: string } | undefined;
    if (!response || !data) return;
    if (data.type === 'emergency' && data.alertId) {
      router.push({ pathname: '/emergency/[alertId]', params: { alertId: data.alertId } });
      return;
    }
    if (!data.tripUuid) return;
    let active = true;
    db.getFirstAsync<{ id: number }>('SELECT id FROM trips WHERE uuid = ?', data.tripUuid).then((row) => {
      if (active && row) router.push(`/trip/${row.id}`);
    });
    return () => {
      active = false;
    };
  }, [response, db, router]);
  return null;
}
