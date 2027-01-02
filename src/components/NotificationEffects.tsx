import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect } from 'react';
import { useI18n } from '@/i18n';
import { syncReminders } from '@/lib/notifications';
import { useSync } from '@/sync/SyncProvider';

/** Keeps scheduled reminders in step with the trips, and opens the trip when a notification is tapped. */
export function NotificationEffects() {
  const db = useSQLiteContext();
  const router = useRouter();
  const { t, lang } = useI18n();
  const { dataVersion } = useSync();
  // Trips change through syncs and edits; the language changes the notification text.
  useEffect(() => {
    syncReminders(db, t).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, dataVersion, lang]);
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    const data = response?.notification.request.content.data as { tripUuid?: string } | undefined;
    if (!response || !data?.tripUuid) return;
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
