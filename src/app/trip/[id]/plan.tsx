import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Icon } from '@/components/Icon';
import { Text } from '@/components/Text';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/ui';
import { getTrip, listMembers, listPlanStops, movePlanStop, setPlanStopDone } from '@/db/repo';
import type { PlanStop, Trip, TripMember } from '@/db/types';
import { useI18n } from '@/i18n';
import { formatDateTime, formatDistance } from '@/lib/format';
import { buildMemberViews, normalizeUserId, viewFor } from '@/lib/members';
import { directionsUrl, nextStop, PLAN_KIND_STYLE, plannedDistance, planProgress } from '@/lib/plan';
import { useSync } from '@/sync/SyncProvider';
import { colors, radius } from '@/theme';

export default function PlanScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const tripId = Number(id);
  const db = useSQLiteContext();
  const router = useRouter();
  const { t, lang } = useI18n();
  const { height } = useWindowDimensions();
  const { requestSync, syncNow, dataVersion } = useSync();
  const { user } = useAuth();
  const mapRef = useRef<MapView>(null);
  const fitted = useRef(false);

  const [trip, setTrip] = useState<Trip | null>(null);
  const [stops, setStops] = useState<PlanStop[]>([]);
  const [members, setMembers] = useState<TripMember[]>([]);
  const [mapReady, setMapReady] = useState(false);

  const load = useCallback(async () => {
    const [tr, list, mem] = await Promise.all([getTrip(db, tripId), listPlanStops(db, tripId), listMembers(db, tripId)]);
    setTrip(tr);
    setStops(list);
    setMembers(mem);
  }, [db, tripId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );
  useEffect(() => {
    load();
  }, [dataVersion, load]);
  // Members see the owner's changes (and each other's ticks) soon after they happen.
  useFocusEffect(
    useCallback(() => {
      requestSync(true);
      const timer = setInterval(() => requestSync(true), 30_000);
      return () => clearInterval(timer);
    }, [requestSync])
  );

  const isOwner = trip != null && trip.owner_id === null && trip.access_lost === 0;
  const canTick = trip != null && trip.access_lost === 0;
  const views = useMemo(
    () => buildMemberViews(members, user?.id, { you: t('group.you'), unknown: t('group.unknownMember') }),
    [members, user?.id, t]
  );
  const progress = planProgress(stops);
  const next = nextStop(stops);
  const distance = useMemo(() => plannedDistance(stops), [stops]);
  const coords = useMemo(() => stops.map((s) => ({ latitude: s.lat, longitude: s.lng })), [stops]);

  // Fit the map around the plan the first time it has stops.
  useEffect(() => {
    if (!mapReady || fitted.current || coords.length === 0) return;
    fitted.current = true;
    if (coords.length === 1) mapRef.current?.animateToRegion({ ...coords[0], latitudeDelta: 0.02, longitudeDelta: 0.02 }, 0);
    else mapRef.current?.fitToCoordinates(coords, { edgePadding: { top: 60, right: 60, bottom: 60, left: 60 }, animated: false });
  }, [mapReady, coords]);

  function focus(stop: PlanStop) {
    mapRef.current?.animateToRegion({ latitude: stop.lat, longitude: stop.lng, latitudeDelta: 0.01, longitudeDelta: 0.01 }, 400);
  }

  function openStop(stop?: PlanStop, at?: { lat: number; lng: number }) {
    router.push({
      pathname: '/trip/[id]/stop',
      params: {
        id: String(tripId),
        ...(stop ? { stopId: String(stop.id) } : {}),
        ...(at ? { lat: String(at.lat), lng: String(at.lng) } : {}),
      },
    });
  }

  async function toggleDone(stop: PlanStop) {
    await setPlanStopDone(db, stop.id, stop.done_at === null);
    await load();
    void syncNow();
  }

  async function move(stop: PlanStop, dir: -1 | 1) {
    try {
      await movePlanStop(db, stop.id, dir);
      await load();
      void syncNow();
    } catch {
      Alert.alert(t('common.error'));
    }
  }

  function navigate(stop: PlanStop) {
    Linking.openURL(directionsUrl(stop.lat, stop.lng)).catch(() => Alert.alert(t('common.error')));
  }

  const doneBy = (stop: PlanStop) => {
    if (stop.done_at === null) return '';
    const time = formatDateTime(stop.done_at, lang);
    if (stop.done_by === null || stop.done_by === normalizeUserId(user?.id)) return t('plan.reached', { time });
    return t('plan.reachedBy', { time, name: viewFor(views, stop.done_by, t('group.unknownMember')).name });
  };

  if (!trip) return <Text style={styles.loading}>{t('common.loading')}</Text>;

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title: t('plan.title') }} />
      <MapView
        ref={mapRef}
        style={{ height: Math.round(height * 0.34) }}
        provider={PROVIDER_GOOGLE}
        customMapStyle={colors.mapStyle}
        initialRegion={{ latitude: 13.75, longitude: 100.5, latitudeDelta: 8, longitudeDelta: 8 }}
        showsUserLocation
        showsMyLocationButton
        onMapReady={() => setMapReady(true)}
        onLongPress={isOwner ? (e) => openStop(undefined, { lat: e.nativeEvent.coordinate.latitude, lng: e.nativeEvent.coordinate.longitude }) : undefined}
      >
        {coords.length > 1 && <Polyline coordinates={coords} strokeColor={colors.primary} strokeWidth={3} lineDashPattern={[12, 8]} />}
        {stops.map((s, i) => (
          <Marker key={s.id} coordinate={{ latitude: s.lat, longitude: s.lng }} title={s.title} onCalloutPress={() => focus(s)} zIndex={s.done_at === null ? 2 : 1}>
            <View style={[styles.pin, { backgroundColor: PLAN_KIND_STYLE[s.kind].color, opacity: s.done_at === null ? 1 : 0.5 }]}>
              <Text style={styles.pinText}>{i + 1}</Text>
            </View>
          </Marker>
        ))}
      </MapView>

      <ScrollView contentContainerStyle={styles.list}>
        {stops.length > 0 && (
          <View style={styles.summary}>
            <Text style={styles.summaryText}>
              {t('plan.summary', { n: progress.total, done: progress.done, distance: formatDistance(distance) })}
            </Text>
            <Text style={styles.nextText}>{next ? t('plan.next', { title: next.title }) : t('plan.allDone')}</Text>
          </View>
        )}
        {isOwner && <Button label={t('plan.add')} icon="plus" variant="accent" onPress={() => openStop()} />}
        {isOwner && stops.length > 0 && <Text style={styles.hint}>{t('plan.longPressHint')}</Text>}
        {!isOwner && stops.length > 0 && <Text style={styles.hint}>{t('plan.memberHint')}</Text>}
        {stops.length === 0 && <Text style={styles.empty}>{t(isOwner ? 'plan.empty.owner' : 'plan.empty.member')}</Text>}

        {stops.map((s, i) => {
          const style = PLAN_KIND_STYLE[s.kind];
          const done = s.done_at !== null;
          return (
            <Pressable key={s.id} style={[styles.card, done && styles.cardDone]} onPress={() => focus(s)} accessibilityRole="button">
              <View style={[styles.badge, { backgroundColor: style.color }]}>
                <Text style={styles.badgeText}>{i + 1}</Text>
              </View>
              <View style={styles.cardBody}>
                <Text style={[styles.cardTitle, done && styles.strike]} numberOfLines={2}>
                  {style.emoji} {s.title}
                </Text>
                <Text style={styles.cardKind}>{t(`plan.kind.${s.kind}`)}</Text>
                {s.planned_at !== null && (
                  <View style={styles.metaRow}>
                    <Icon name="clock" size={14} color={colors.muted} />
                    <Text style={styles.cardMeta}>{t('plan.planned', { time: formatDateTime(s.planned_at, lang) })}</Text>
                  </View>
                )}
                {s.note ? <Text style={styles.cardNote}>{s.note}</Text> : null}
                {done && (
                  <View style={styles.metaRow}>
                    <Icon name="circle-check" size={14} color={colors.success} />
                    <Text style={styles.cardDoneText}>{doneBy(s)}</Text>
                  </View>
                )}
                <View style={styles.actions}>
                  <Pressable style={styles.action} onPress={() => navigate(s)} accessibilityRole="button">
                    <Icon name="navigation" size={14} color={colors.primary} />
                    <Text style={styles.actionText}>{t('plan.navigate')}</Text>
                  </Pressable>
                  {canTick && (
                    <Pressable style={[styles.action, !done && styles.actionPrimary]} onPress={() => toggleDone(s)} accessibilityRole="button">
                      {!done && <Icon name="check" size={14} color="#fff" />}
                      <Text style={[styles.actionText, !done && styles.actionTextPrimary]}>{done ? t('plan.unmark') : t('plan.markReached')}</Text>
                    </Pressable>
                  )}
                </View>
              </View>
              {isOwner && (
                <View style={styles.owner}>
                  <Pressable onPress={() => move(s, -1)} disabled={i === 0} hitSlop={6} accessibilityLabel={t('plan.moveUp')} style={[styles.round, i === 0 && styles.dim]}>
                    <Icon name="chevron-up" size={16} color={colors.primary} />
                  </Pressable>
                  <Pressable onPress={() => move(s, 1)} disabled={i === stops.length - 1} hitSlop={6} accessibilityLabel={t('plan.moveDown')} style={[styles.round, i === stops.length - 1 && styles.dim]}>
                    <Icon name="chevron-down" size={16} color={colors.primary} />
                  </Pressable>
                  <Pressable onPress={() => openStop(s)} hitSlop={6} accessibilityLabel={t('plan.edit')} style={styles.round}>
                    <Icon name="pencil" size={15} color={colors.primary} />
                  </Pressable>
                </View>
              )}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  loading: { padding: 24, color: colors.muted },
  pin: { width: 30, height: 30, borderRadius: 15, borderWidth: 3, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  pinText: { color: '#fff', fontWeight: '900', fontSize: 13 },
  list: { padding: 12, gap: 10, paddingBottom: 40 },
  summary: { backgroundColor: colors.backgroundSoft, borderRadius: radius.md, padding: 12, gap: 4 },
  summaryText: { fontSize: 13, color: colors.muted },
  nextText: { fontSize: 15, fontWeight: '700', color: colors.primary },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  hint: { fontSize: 12, color: colors.muted, textAlign: 'center' },
  empty: { fontSize: 14, color: colors.muted, textAlign: 'center', padding: 24, lineHeight: 20 },
  card: { flexDirection: 'row', gap: 10, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: 12 },
  cardDone: { opacity: 0.75 },
  badge: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  badgeText: { color: '#fff', fontWeight: '900', fontSize: 13 },
  cardBody: { flex: 1, gap: 3 },
  cardTitle: { fontSize: 16, fontWeight: '600', color: colors.primary },
  strike: { textDecorationLine: 'line-through', color: colors.muted },
  cardKind: { fontSize: 12, color: colors.muted },
  cardMeta: { fontSize: 13, color: colors.ink },
  cardNote: { fontSize: 13, color: colors.ink, lineHeight: 18 },
  cardDoneText: { fontSize: 13, color: colors.success, fontWeight: '700' },
  actions: { flexDirection: 'row', gap: 8, marginTop: 6, flexWrap: 'wrap' },
  action: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: colors.primary, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  actionPrimary: { backgroundColor: colors.success, borderColor: colors.success },
  actionText: { fontSize: 13, fontWeight: '600', color: colors.primary },
  actionTextPrimary: { color: '#fff' },
  owner: { gap: 6, alignItems: 'center' },
  round: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.backgroundSoft, alignItems: 'center', justifyContent: 'center' },
  dim: { opacity: 0.3 },
});
