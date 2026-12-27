import { Image } from 'expo-image';
import * as Sharing from 'expo-sharing';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, FlatList, Linking, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import { Button, Stat } from '@/components/ui';
import { deleteTrip, getKv, getTrackPoints, getTrip, listMedia, listPois } from '@/db/repo';
import type { Media, MediaKind, Poi, TrackPoint, Trip } from '@/db/types';
import { useI18n } from '@/i18n';
import { addMediaToTrip } from '@/lib/add-media';
import { formatDateTime, formatDistance, formatDuration, formatTime } from '@/lib/format';
import { distanceOfSessions, durationOfSessions, groupBySession } from '@/lib/geo';
import { buildGpx, writeGpxFile } from '@/lib/gpx';
import { resolveMediaUri } from '@/lib/media-files';
import { DEFAULT_QUALITY, KV_QUALITY, type QualityPreset } from '@/location/presets';
import type { ActiveRecording } from '@/location/store';
import { getRecordingState, startRecording, stopRecording } from '@/location/tracking';
import { useSync } from '@/sync/SyncProvider';
import { colors, radius } from '@/theme';

type TimelineItem = {
  key: string;
  kind: 'poi' | MediaKind;
  ts: number;
  title: string;
  subtitle: string;
  imageUri?: string;
  open: () => void;
};

export default function TripScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const tripId = Number(id);
  const db = useSQLiteContext();
  const router = useRouter();
  const { t, lang } = useI18n();
  const { height } = useWindowDimensions();
  const { requestSync } = useSync();
  const mapRef = useRef<MapView>(null);

  const [trip, setTrip] = useState<Trip | null>(null);
  const [points, setPoints] = useState<TrackPoint[]>([]);
  const [pois, setPois] = useState<Poi[]>([]);
  const [media, setMedia] = useState<Media[]>([]);
  const [recording, setRecording] = useState<ActiveRecording | null>(null);
  const [busy, setBusy] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const fittedRef = useRef(false);
  const recordingThisTrip = recording?.tripId === tripId;

  const load = useCallback(async () => {
    const [tr, pts, ps, ms, rec] = await Promise.all([
      getTrip(db, tripId),
      getTrackPoints(db, tripId),
      listPois(db, tripId),
      listMedia(db, tripId),
      getRecordingState(),
    ]);
    setTrip(tr);
    setPoints(pts);
    setPois(ps);
    setMedia(ms);
    setRecording(rec);
  }, [db, tripId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  // Refresh the live track while this trip is being recorded.
  useEffect(() => {
    if (!recordingThisTrip) return;
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [recordingThisTrip, load]);

  const sessions = useMemo(() => groupBySession(points), [points]);
  const distance = useMemo(() => distanceOfSessions(sessions), [sessions]);
  const duration = useMemo(() => durationOfSessions(sessions), [sessions]);

  const mapCoords = useMemo(() => {
    const list = points.map((p) => ({ latitude: p.lat, longitude: p.lng }));
    pois.forEach((p) => list.push({ latitude: p.lat, longitude: p.lng }));
    media.forEach((m) => {
      if (m.lat !== null && m.lng !== null) list.push({ latitude: m.lat, longitude: m.lng });
    });
    return list;
  }, [points, pois, media]);

  // Fit the map to everything once, after the first load.
  useEffect(() => {
    if (!mapReady || fittedRef.current || mapCoords.length === 0) return;
    fittedRef.current = true;
    if (mapCoords.length === 1) {
      mapRef.current?.animateToRegion({ ...mapCoords[0], latitudeDelta: 0.01, longitudeDelta: 0.01 }, 0);
    } else {
      mapRef.current?.fitToCoordinates(mapCoords, {
        edgePadding: { top: 40, right: 40, bottom: 40, left: 40 },
        animated: false,
      });
    }
  }, [mapReady, mapCoords]);

  const timeline = useMemo<TimelineItem[]>(() => {
    const items: TimelineItem[] = [];
    for (const p of pois) {
      items.push({
        key: `poi-${p.id}`,
        kind: 'poi',
        ts: p.created_at,
        title: p.title,
        subtitle: p.note,
        open: () => router.push({ pathname: '/trip/[id]/poi', params: { id: String(tripId), poiId: String(p.id) } }),
      });
    }
    for (const m of media) {
      items.push({
        key: `media-${m.id}`,
        kind: m.kind,
        ts: m.taken_at,
        title: m.caption || t(m.kind === 'photo' ? 'trip.kind.photo' : 'trip.kind.video'),
        subtitle: m.lat === null ? t('trip.noLocation') : '',
        imageUri: m.kind === 'photo' ? resolveMediaUri(m.path) : undefined,
        open: () =>
          router.push({ pathname: '/trip/[id]/media/[mediaId]', params: { id: String(tripId), mediaId: String(m.id) } }),
      });
    }
    return items.sort((a, b) => a.ts - b.ts);
  }, [pois, media, router, tripId, t]);

  function openSystemSettings() {
    Linking.openSettings().catch(() => {});
  }

  function alertWithSettings(message: string) {
    Alert.alert(message, undefined, [
      { text: t('common.close'), style: 'cancel' },
      { text: t('perm.openSettings'), onPress: openSystemSettings },
    ]);
  }

  async function toggleRecording() {
    if (busy) return;
    if (recording && !recordingThisTrip) {
      Alert.alert(t('trip.recordingOtherTrip'));
      return;
    }
    setBusy(true);
    try {
      if (recordingThisTrip) {
        await stopRecording();
        requestSync();
      } else {
        const stored = await getKv(db, KV_QUALITY);
        const preset: QualityPreset =
          stored === 'saver' || stored === 'balanced' || stored === 'detailed' ? stored : DEFAULT_QUALITY;
        const result = await startRecording(tripId, preset, {
          title: t('tracking.notificationTitle'),
          body: t('tracking.notificationBody'),
        });
        if (!result.ok) {
          alertWithSettings(t('perm.locationDenied'));
        } else if (result.mode === 'foreground') {
          alertWithSettings(t('perm.backgroundDenied'));
        }
      }
    } catch {
      Alert.alert(t('common.error'));
    } finally {
      await load();
      setBusy(false);
    }
  }

  function addPlace() {
    router.push({ pathname: '/trip/[id]/poi', params: { id: String(tripId) } });
  }

  function addMedia(kind: MediaKind) {
    const kindLabel = t(kind === 'photo' ? 'trip.kind.photo' : 'trip.kind.video');
    const run = async (source: 'camera' | 'library') => {
      setBusy(true);
      try {
        const result = await addMediaToTrip(db, tripId, kind, source);
        if (result.error === 'camera-denied') alertWithSettings(t('perm.cameraDenied'));
        else if (result.error === 'library-denied') alertWithSettings(t('perm.libraryDenied'));
        else {
          if (result.added > 0) requestSync();
          if (result.withoutLocation > 0) Alert.alert(t('trip.mediaNoGps', { n: result.withoutLocation }));
        }
      } catch {
        Alert.alert(t('common.error'));
      } finally {
        await load();
        setBusy(false);
      }
    };
    Alert.alert(t('trip.mediaSource', { kind: kindLabel }), undefined, [
      { text: t('trip.fromCamera'), onPress: () => run('camera') },
      { text: t('trip.fromLibrary'), onPress: () => run('library') },
      { text: t('common.cancel'), style: 'cancel' },
    ]);
  }

  async function exportGpx() {
    if (!trip) return;
    const hasContent = points.length > 0 || pois.length > 0 || media.some((m) => m.lat !== null);
    if (!hasContent) {
      Alert.alert(t('trip.exportEmpty'));
      return;
    }
    try {
      const uri = await writeGpxFile(trip, buildGpx(trip, points, pois, media));
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'application/gpx+xml', dialogTitle: t('trip.export') });
      }
    } catch {
      Alert.alert(t('common.error'));
    }
  }

  function confirmDelete() {
    Alert.alert(t('trip.deleteConfirmTitle'), t('trip.deleteConfirmBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: async () => {
          try {
            if (recordingThisTrip) await stopRecording();
            await deleteTrip(db, tripId);
            router.replace('/');
          } catch {
            Alert.alert(t('common.error'));
          }
        },
      },
    ]);
  }

  function openMenu() {
    Alert.alert(trip?.name ?? '', undefined, [
      { text: t('trip.export'), onPress: exportGpx },
      { text: t('trip.delete'), style: 'destructive', onPress: confirmDelete },
      { text: t('common.cancel'), style: 'cancel' },
    ]);
  }

  if (!trip) {
    return <Text style={styles.loading}>{t('common.loading')}</Text>;
  }

  return (
    <View style={styles.container}>
      <Stack.Screen
        options={{
          title: trip.name,
          headerRight: () => (
            <Pressable onPress={openMenu} hitSlop={12} accessibilityLabel={t('trip.export')}>
              <Text style={styles.menu}>⋯</Text>
            </Pressable>
          ),
        }}
      />
      <MapView
        ref={mapRef}
        style={{ height: Math.round(height * 0.38) }}
        provider={PROVIDER_GOOGLE}
        initialRegion={{ latitude: 13.75, longitude: 100.5, latitudeDelta: 8, longitudeDelta: 8 }}
        showsUserLocation
        showsMyLocationButton
        onMapReady={() => setMapReady(true)}
        onLongPress={(e) => {
          const { latitude, longitude } = e.nativeEvent.coordinate;
          router.push({
            pathname: '/trip/[id]/poi',
            params: { id: String(tripId), lat: String(latitude), lng: String(longitude) },
          });
        }}
      >
        {sessions.map((s) => (
          <Polyline
            key={`s-${s[0].session}`}
            coordinates={s.map((p) => ({ latitude: p.lat, longitude: p.lng }))}
            strokeColor={colors.trackLine}
            strokeWidth={5}
          />
        ))}
        {pois.map((p) => (
          <Marker
            key={`poi-${p.id}`}
            coordinate={{ latitude: p.lat, longitude: p.lng }}
            title={p.title}
            description={p.note || undefined}
            pinColor="red"
            onCalloutPress={() =>
              router.push({ pathname: '/trip/[id]/poi', params: { id: String(tripId), poiId: String(p.id) } })
            }
          />
        ))}
        {media.map((m) =>
          m.lat !== null && m.lng !== null ? (
            <Marker
              key={`media-${m.id}`}
              coordinate={{ latitude: m.lat, longitude: m.lng }}
              title={m.caption || t(m.kind === 'photo' ? 'trip.kind.photo' : 'trip.kind.video')}
              description={formatDateTime(m.taken_at, lang)}
              pinColor={m.kind === 'photo' ? 'azure' : 'violet'}
              onCalloutPress={() =>
                router.push({
                  pathname: '/trip/[id]/media/[mediaId]',
                  params: { id: String(tripId), mediaId: String(m.id) },
                })
              }
            />
          ) : null
        )}
      </MapView>

      <View style={styles.panel}>
        <View style={styles.stats}>
          <Stat label={t('trip.stats.distance')} value={formatDistance(distance)} />
          <Stat label={t('trip.stats.duration')} value={formatDuration(duration)} />
          <Stat label={t('trip.stats.points')} value={String(points.length)} />
        </View>

        <Button
          label={recordingThisTrip ? `■ ${t('trip.stop')}` : `● ${t('trip.record')}`}
          variant={recordingThisTrip ? 'danger' : 'primary'}
          onPress={toggleRecording}
          loading={busy}
        />

        <View style={styles.actions}>
          <Button label={`📍 ${t('trip.addPlace')}`} variant="secondary" onPress={addPlace} style={styles.action} />
          <Button label={`📷 ${t('trip.addPhoto')}`} variant="secondary" onPress={() => addMedia('photo')} style={styles.action} />
          <Button label={`🎬 ${t('trip.addVideo')}`} variant="secondary" onPress={() => addMedia('video')} style={styles.action} />
        </View>
        <Text style={styles.hint}>{t('trip.longPressHint')}</Text>

        <Text style={styles.section}>{t('trip.timeline')}</Text>
        <FlatList
          data={timeline}
          keyExtractor={(item) => item.key}
          ListEmptyComponent={<Text style={styles.empty}>{t('trip.timelineEmpty')}</Text>}
          renderItem={({ item }) => (
            <Pressable style={styles.row} onPress={item.open}>
              {item.imageUri ? (
                <Image source={{ uri: item.imageUri }} style={styles.thumb} contentFit="cover" />
              ) : (
                <View style={[styles.thumb, styles.thumbIcon]}>
                  <Text style={styles.thumbEmoji}>{item.kind === 'poi' ? '📍' : '🎬'}</Text>
                </View>
              )}
              <View style={styles.rowText}>
                <Text style={styles.rowTitle} numberOfLines={1}>
                  {item.title}
                </Text>
                <Text style={styles.rowSub} numberOfLines={1}>
                  {formatTime(item.ts, lang)}
                  {item.subtitle ? ` · ${item.subtitle}` : ''}
                </Text>
              </View>
            </Pressable>
          )}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  loading: { padding: 24, color: colors.muted },
  menu: { fontSize: 26, color: colors.ink, paddingHorizontal: 6, lineHeight: 28 },
  panel: {
    flex: 1,
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    marginTop: -12,
    padding: 14,
    gap: 10,
  },
  stats: { flexDirection: 'row' },
  actions: { flexDirection: 'row', gap: 8 },
  action: { flex: 1, paddingHorizontal: 4 },
  hint: { fontSize: 11, color: colors.muted, textAlign: 'center' },
  section: { fontSize: 13, fontWeight: '800', color: colors.muted, textTransform: 'uppercase' },
  empty: { color: colors.muted, fontSize: 13, paddingVertical: 12, textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  thumb: { width: 48, height: 48, borderRadius: radius.sm, backgroundColor: colors.background },
  thumbIcon: { alignItems: 'center', justifyContent: 'center' },
  thumbEmoji: { fontSize: 22 },
  rowText: { flex: 1 },
  rowTitle: { fontSize: 15, fontWeight: '700', color: colors.ink },
  rowSub: { fontSize: 12, color: colors.muted, marginTop: 2 },
});
