import * as Location from 'expo-location';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '@/components/Text';
import MapView, { Marker, PROVIDER_GOOGLE, type Region } from 'react-native-maps';
import { DateTimeField } from '@/components/DateTimeField';
import { Button } from '@/components/ui';
import { createPlanStop, deletePlanStop, getPlanStop, PlanError, updatePlanStop, type PlanErrorReason } from '@/db/repo';
import type { PlanKind } from '@/db/types';
import { useI18n } from '@/i18n';
import { formatCoord } from '@/lib/format';
import { MAX_NOTE, MAX_TITLE, PLAN_KIND_STYLE, PLAN_KINDS } from '@/lib/plan';
import { PlaceSearchFailure, searchPlaces, type PlaceHit, type PlaceSearchProblem } from '@/lib/places';
import { useSync } from '@/sync/SyncProvider';
import { colors, radius } from '@/theme';

type Coord = { lat: number; lng: number };

const SEARCH_PROBLEM_KEY = {
  sign_in: 'stop.searchSignIn',
  quota: 'stop.searchQuota',
  not_configured: 'stop.searchNotConfigured',
  offline: 'stop.searchOffline',
  failed: 'stop.searchFailed',
} as const satisfies Record<PlaceSearchProblem, string>;

const SAVE_PROBLEM_KEY: Record<PlanErrorReason, 'stop.errTitle' | 'stop.errLocation' | 'stop.errTooMany' | 'stop.errNotOwner' | 'common.error'> = {
  title: 'stop.errTitle',
  location: 'stop.errLocation',
  too_many: 'stop.errTooMany',
  not_owner: 'stop.errNotOwner',
  kind: 'common.error',
  not_found: 'common.error',
};

export default function StopFormScreen() {
  const params = useLocalSearchParams<{ id: string; stopId?: string; lat?: string; lng?: string }>();
  const tripId = Number(params.id);
  const stopId = params.stopId ? Number(params.stopId) : null;
  const db = useSQLiteContext();
  const router = useRouter();
  const { t, lang } = useI18n();
  const { syncNow } = useSync();
  const mapRef = useRef<MapView>(null);
  const viewRef = useRef<Coord | null>(null);

  const [kind, setKind] = useState<PlanKind>('poi');
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [plannedAt, setPlannedAt] = useState<number | null>(null);
  const [coord, setCoord] = useState<Coord | null>(params.lat && params.lng ? { lat: Number(params.lat), lng: Number(params.lng) } : null);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<PlaceHit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchProblem, setSearchProblem] = useState<PlaceSearchProblem | null>(null);
  const [locating, setLocating] = useState(false);
  const [saving, setSaving] = useState(false);
  // While a finger is on the map the page must not scroll, or the map cannot be panned on Android.
  const [mapTouched, setMapTouched] = useState(false);

  useEffect(() => {
    if (stopId === null) return;
    getPlanStop(db, stopId).then((stop) => {
      if (!stop) return;
      setKind(stop.kind);
      setTitle(stop.title);
      setNote(stop.note);
      setPlannedAt(stop.planned_at);
      setCoord({ lat: stop.lat, lng: stop.lng });
    });
  }, [db, stopId]);

  function choose(next: Coord, zoom = 0.01) {
    setCoord(next);
    mapRef.current?.animateToRegion({ latitude: next.lat, longitude: next.lng, latitudeDelta: zoom, longitudeDelta: zoom }, 400);
  }

  async function search() {
    const q = query.trim();
    if (q.length < 2) return;
    setSearching(true);
    setSearchProblem(null);
    setHits(null);
    try {
      setHits(await searchPlaces(q, lang, coord ?? viewRef.current));
    } catch (e) {
      setSearchProblem(e instanceof PlaceSearchFailure ? e.problem : 'failed');
    } finally {
      setSearching(false);
    }
  }

  function pick(hit: PlaceHit) {
    choose({ lat: hit.lat, lng: hit.lng });
    if (!title.trim()) setTitle(hit.name.slice(0, MAX_TITLE));
    setHits(null);
  }

  async function useCurrentLocation() {
    setLocating(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') throw new Error('denied');
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      choose({ lat: pos.coords.latitude, lng: pos.coords.longitude });
    } catch {
      Alert.alert(t('trip.locationUnavailable'));
    } finally {
      setLocating(false);
    }
  }

  async function save() {
    setSaving(true);
    try {
      const input = { kind, title, note, lat: coord?.lat ?? NaN, lng: coord?.lng ?? NaN, plannedAt };
      if (stopId === null) await createPlanStop(db, tripId, input);
      else await updatePlanStop(db, stopId, input);
      void syncNow();
      router.back();
    } catch (e) {
      Alert.alert(t(e instanceof PlanError ? SAVE_PROBLEM_KEY[e.reason] : 'common.error'));
      setSaving(false);
    }
  }

  function remove() {
    if (stopId === null) return;
    Alert.alert(t('stop.deleteTitle'), title, [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: async () => {
          try {
            await deletePlanStop(db, stopId);
            void syncNow();
            router.back();
          } catch {
            Alert.alert(t('common.error'));
          }
        },
      },
    ]);
  }

  const initialRegion: Region = {
    latitude: coord?.lat ?? 13.75,
    longitude: coord?.lng ?? 100.5,
    latitudeDelta: coord ? 0.01 : 8,
    longitudeDelta: coord ? 0.01 : 8,
  };

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled" scrollEnabled={!mapTouched}>
      <Stack.Screen options={{ title: t(stopId === null ? 'stop.titleNew' : 'stop.titleEdit') }} />

      <Text style={styles.label}>{t('stop.kind')}</Text>
      <View style={styles.chips}>
        {PLAN_KINDS.map((k) => (
          <Pressable
            key={k}
            onPress={() => setKind(k)}
            style={[styles.chip, kind === k && { backgroundColor: PLAN_KIND_STYLE[k].color, borderColor: PLAN_KIND_STYLE[k].color }]}
            accessibilityRole="radio"
            accessibilityState={{ selected: kind === k }}
          >
            <Text style={[styles.chipText, kind === k && styles.chipTextOn]}>
              {PLAN_KIND_STYLE[k].emoji} {t(`plan.kind.${k}`)}
            </Text>
          </Pressable>
        ))}
      </View>

      <Text style={styles.label}>{t('stop.search')}</Text>
      <View style={styles.searchRow}>
        <TextInput
          style={[styles.input, styles.searchInput]}
          value={query}
          onChangeText={setQuery}
          onSubmitEditing={search}
          placeholder={t('stop.searchPlaceholder')}
          placeholderTextColor={colors.muted}
          returnKeyType="search"
          maxLength={120}
        />
        <Button label={t('stop.searchButton')} onPress={search} loading={searching} disabled={query.trim().length < 2} style={styles.searchButton} />
      </View>
      {searchProblem && <Text style={styles.problem}>{t(SEARCH_PROBLEM_KEY[searchProblem])}</Text>}
      {hits && hits.length === 0 && <Text style={styles.muted}>{t('stop.noResults')}</Text>}
      {hits?.map((hit) => (
        <Pressable key={hit.id || `${hit.lat},${hit.lng}`} style={styles.hit} onPress={() => pick(hit)} accessibilityRole="button">
          <Text style={styles.hitName} numberOfLines={1}>
            {hit.name}
          </Text>
          {hit.address ? (
            <Text style={styles.hitAddress} numberOfLines={2}>
              {hit.address}
            </Text>
          ) : null}
        </Pressable>
      ))}

      <Text style={styles.label}>{t('stop.location')}</Text>
      <View
        style={styles.mapBox}
        onTouchStart={() => setMapTouched(true)}
        onTouchEnd={() => setMapTouched(false)}
        onTouchCancel={() => setMapTouched(false)}
      >
      <MapView
        ref={mapRef}
        style={styles.map}
        provider={PROVIDER_GOOGLE}
        customMapStyle={colors.mapStyle}
        initialRegion={initialRegion}
        showsUserLocation
        onPress={(e) => setCoord({ lat: e.nativeEvent.coordinate.latitude, lng: e.nativeEvent.coordinate.longitude })}
        onRegionChangeComplete={(r) => {
          viewRef.current = { lat: r.latitude, lng: r.longitude };
        }}
      >
        {coord && (
          <Marker
            coordinate={{ latitude: coord.lat, longitude: coord.lng }}
            pinColor={PLAN_KIND_STYLE[kind].color}
            draggable
            onDragEnd={(e) => setCoord({ lat: e.nativeEvent.coordinate.latitude, lng: e.nativeEvent.coordinate.longitude })}
          />
        )}
      </MapView>
      </View>
      <Text style={styles.coordText}>{coord ? formatCoord(coord.lat, coord.lng) : t('stop.tapMap')}</Text>
      <Button label={t('stop.useCurrent')} variant="secondary" onPress={useCurrentLocation} loading={locating} />

      <Text style={styles.label}>{t('stop.name')}</Text>
      <TextInput
        style={styles.input}
        value={title}
        onChangeText={setTitle}
        placeholder={t('stop.namePlaceholder')}
        placeholderTextColor={colors.muted}
        maxLength={MAX_TITLE}
      />
      <Text style={styles.label}>{t('stop.note')}</Text>
      <TextInput style={[styles.input, styles.multiline]} value={note} onChangeText={setNote} multiline textAlignVertical="top" maxLength={MAX_NOTE} />
      <Text style={styles.label}>{t('stop.time')}</Text>
      <DateTimeField value={plannedAt} onChange={setPlannedAt} />

      <Button label={t('common.save')} onPress={save} loading={saving} style={styles.save} />
      {stopId !== null && <Button label={t('common.delete')} variant="danger" onPress={remove} />}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 8, paddingBottom: 40 },
  label: { fontSize: 13, fontWeight: '700', color: colors.muted, marginTop: 8 },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    color: colors.ink,
  },
  multiline: { minHeight: 80 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  chipText: { fontSize: 14, color: colors.ink, fontWeight: '600' },
  chipTextOn: { color: '#fff' },
  searchRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  searchInput: { flex: 1 },
  searchButton: { minWidth: 88 },
  problem: { fontSize: 13, color: colors.danger },
  muted: { fontSize: 13, color: colors.muted },
  hit: { backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 2 },
  hitName: { fontSize: 15, fontWeight: '700', color: colors.ink },
  hitAddress: { fontSize: 12, color: colors.muted },
  mapBox: { height: 240, borderRadius: radius.md, overflow: 'hidden' },
  map: { flex: 1 },
  coordText: { fontSize: 14, color: colors.ink, fontVariant: ['tabular-nums'] },
  save: { marginTop: 8 },
});
