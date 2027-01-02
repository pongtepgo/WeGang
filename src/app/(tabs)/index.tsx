import { useFocusEffect, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/components/Text';
import { Icon } from '@/components/Icon';
import { Card } from '@/components/ui';
import { listTrips } from '@/db/repo';
import type { TripSummary } from '@/db/types';
import { useI18n } from '@/i18n';
import { formatDateTime, formatDistance } from '@/lib/format';
import { getRecordingState } from '@/location/tracking';
import { useSync } from '@/sync/SyncProvider';
import { colors } from '@/theme';

export default function TripListScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const { t, lang } = useI18n();
  const { dataVersion } = useSync();
  const [trips, setTrips] = useState<TripSummary[]>([]);
  const [recordingTripId, setRecordingTripId] = useState<number | null>(null);
  const [loaded, setLoaded] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        const [list, rec] = await Promise.all([listTrips(db), getRecordingState()]);
        if (!active) return;
        setTrips(list);
        setRecordingTripId(rec?.tripId ?? null);
        setLoaded(true);
      })();
      return () => {
        active = false;
      };
    }, [db, dataVersion])
  );

  return (
    <View style={styles.container}>
      <FlatList
        data={trips}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={styles.list}
        ListEmptyComponent={loaded ? <Text style={styles.empty}>{t('trips.empty')}</Text> : undefined}
        renderItem={({ item }) => (
          <Pressable onPress={() => router.push(`/trip/${item.id}`)}>
            <Card style={styles.card}>
              <View style={styles.row}>
                <Text style={styles.name} numberOfLines={1}>
                  {item.name}
                </Text>
                {recordingTripId === item.id && <Text style={styles.badge}>● {t('trips.recording')}</Text>}
                {(item.member_count > 1 || item.owner_id !== null) && (
                  <View style={styles.groupRow}>
                    <Icon name="users" size={14} color={colors.primary} />
                    <Text style={styles.group}>{t('group.people', { n: item.member_count })}</Text>
                  </View>
                )}
              </View>
              <Text style={styles.date}>{formatDateTime(item.created_at, lang)}</Text>
              {item.owner_id !== null && (
                <Text style={styles.shared}>{t('group.sharedBy', { name: item.owner_name || t('group.unknownMember') })}</Text>
              )}
              {item.access_lost === 1 && <Text style={styles.lost}>{t('group.accessLost')}</Text>}
              <Text style={styles.summary}>
                {t('trips.summary', {
                  distance: formatDistance(item.distance_m),
                  pois: item.poi_count,
                  media: item.media_count,
                })}
              </Text>
            </Card>
          </Pressable>
        )}
      />
      <View style={styles.fabRow}>
        <Pressable style={[styles.fab, styles.fabSecondary]} onPress={() => router.push('/join')} accessibilityRole="button">
          <Icon name="user-plus" size={18} color={colors.primary} />
          <Text style={[styles.fabLabel, styles.fabSecondaryLabel]}>{t('group.join')}</Text>
        </Pressable>
        <Pressable style={styles.fab} onPress={() => router.push('/trip/new')} accessibilityRole="button">
          <Icon name="plus" size={18} color={colors.onAccent} />
          <Text style={styles.fabLabel}>{t('trips.new')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  list: { padding: 16, paddingBottom: 100, gap: 12 },
  card: { gap: 4 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  name: { flex: 1, fontSize: 17, fontWeight: '700', color: colors.primary },
  badge: { fontSize: 12, fontWeight: '700', color: colors.danger },
  date: { fontSize: 12, color: colors.muted },
  summary: { fontSize: 13, color: colors.ink, marginTop: 4 },
  empty: { textAlign: 'center', color: colors.muted, marginTop: 60, fontSize: 15 },
  groupRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  group: { fontSize: 12, fontWeight: '600', color: colors.primary },
  shared: { fontSize: 12, color: colors.muted },
  lost: { fontSize: 12, color: colors.danger },
  fabRow: { position: 'absolute', right: 16, bottom: 24, flexDirection: 'row', gap: 10 },
  fabSecondary: { backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.primary },
  fabSecondaryLabel: { color: colors.primary },
  fab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.accent,
    borderRadius: 28,
    paddingHorizontal: 20,
    paddingVertical: 14,
    elevation: 4,
  },
  fabLabel: { color: colors.onAccent, fontWeight: '700', fontSize: 15 },
});
