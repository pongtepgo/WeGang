import { Link, Stack, useFocusEffect, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Card } from '@/components/ui';
import { listTrips } from '@/db/repo';
import type { TripSummary } from '@/db/types';
import { useI18n } from '@/i18n';
import { formatDateTime, formatDistance } from '@/lib/format';
import { getRecordingState } from '@/location/tracking';
import { colors } from '@/theme';

export default function TripListScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const { t, lang } = useI18n();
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
    }, [db])
  );

  return (
    <View style={styles.container}>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Link href="/settings" style={styles.headerLink} accessibilityLabel={t('settings.title')}>
              ⚙
            </Link>
          ),
        }}
      />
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
              </View>
              <Text style={styles.date}>{formatDateTime(item.created_at, lang)}</Text>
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
      <Pressable style={styles.fab} onPress={() => router.push('/trip/new')} accessibilityRole="button">
        <Text style={styles.fabLabel}>＋ {t('trips.new')}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  list: { padding: 16, paddingBottom: 100, gap: 12 },
  card: { gap: 4 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  name: { flex: 1, fontSize: 17, fontWeight: '800', color: colors.ink },
  badge: { fontSize: 12, fontWeight: '700', color: colors.danger },
  date: { fontSize: 12, color: colors.muted },
  summary: { fontSize: 13, color: colors.ink, marginTop: 4 },
  empty: { textAlign: 'center', color: colors.muted, marginTop: 60, fontSize: 15 },
  headerLink: { fontSize: 22, color: colors.ink, paddingHorizontal: 8 },
  fab: {
    position: 'absolute',
    right: 16,
    bottom: 24,
    backgroundColor: colors.primary,
    borderRadius: 28,
    paddingHorizontal: 20,
    paddingVertical: 14,
    elevation: 4,
  },
  fabLabel: { color: '#fff', fontWeight: '800', fontSize: 15 },
});
