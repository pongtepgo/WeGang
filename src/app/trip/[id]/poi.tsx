import * as Location from 'expo-location';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '@/components/Text';
import { Button } from '@/components/ui';
import { createPoi, deletePoi, getHiddenBuiltins, getPoi, getTrip, listPoiTypes, updatePoi } from '@/db/repo';
import type { PoiType } from '@/db/types';
import { useSync } from '@/sync/SyncProvider';
import { useI18n } from '@/i18n';
import { formatCoord } from '@/lib/format';
import { typeChoices, type BuiltinKey } from '@/lib/poi-types';
import { customTypesOf, typeLabel } from '@/lib/poi-types-ui';
import { colors, radius } from '@/theme';

type Coord = { lat: number; lng: number };

export default function PoiFormScreen() {
  const params = useLocalSearchParams<{ id: string; poiId?: string; lat?: string; lng?: string }>();
  const tripId = Number(params.id);
  const poiId = params.poiId ? Number(params.poiId) : null;
  const db = useSQLiteContext();
  const { syncNow } = useSync();
  const router = useRouter();
  const { t, lang } = useI18n();

  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [coord, setCoord] = useState<Coord | null>(
    params.lat && params.lng ? { lat: Number(params.lat), lng: Number(params.lng) } : null
  );
  const [type, setType] = useState<string | null>(null);
  const [customs, setCustoms] = useState<PoiType[]>([]);
  const [hidden, setHidden] = useState<BuiltinKey[]>([]);
  const [isMyTrip, setIsMyTrip] = useState(true);
  const [locating, setLocating] = useState(false);
  const [saving, setSaving] = useState(false);
  // Set when the place was added by another member: it can be viewed but not changed.
  const [readOnlyBy, setReadOnlyBy] = useState<string | null>(null);
  const readOnly = readOnlyBy !== null;

  // The types on offer: built-in ones plus the list of the trip owner (mine, or my friend's for their trip).
  const loadTypes = useCallback(async () => {
    const trip = await getTrip(db, tripId);
    setIsMyTrip(trip?.owner_id == null);
    setCustoms(await listPoiTypes(db, trip?.owner_id ?? null));
    setHidden(await getHiddenBuiltins(db));
  }, [db, tripId]);
  useFocusEffect(
    useCallback(() => {
      loadTypes();
    }, [loadTypes])
  );

  async function useCurrentLocation(silent = false) {
    setLocating(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') throw new Error('denied');
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      setCoord({ lat: pos.coords.latitude, lng: pos.coords.longitude });
    } catch {
      if (!silent) Alert.alert(t('trip.locationUnavailable'));
    } finally {
      setLocating(false);
    }
  }

  useEffect(() => {
    if (poiId !== null) {
      getPoi(db, poiId).then(async (poi) => {
        if (!poi) return;
        setTitle(poi.title);
        setNote(poi.note);
        setCoord({ lat: poi.lat, lng: poi.lng });
        setType(poi.type);
        if (poi.author_id !== null) {
          const member = await db.getFirstAsync<{ display_name: string }>(
            'SELECT display_name FROM trip_members_local WHERE trip_id = ? AND user_id = ?',
            poi.trip_id,
            poi.author_id
          );
          setReadOnlyBy(member?.display_name || t('group.unknownMember'));
        }
      });
    } else if (!coord) {
      useCurrentLocation(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, poiId]);

  async function onSave() {
    const trimmed = title.trim();
    if (!trimmed) {
      Alert.alert(t('poi.nameRequired'));
      return;
    }
    if (!coord) {
      Alert.alert(t('poi.noLocation'));
      return;
    }
    setSaving(true);
    try {
      if (poiId !== null) {
        await updatePoi(db, poiId, { title: trimmed, note: note.trim(), lat: coord.lat, lng: coord.lng, type });
      } else {
        await createPoi(db, { tripId, title: trimmed, note: note.trim(), lat: coord.lat, lng: coord.lng, type });
      }
      void syncNow();
      router.back();
    } catch {
      Alert.alert(t('common.error'));
      setSaving(false);
    }
  }

  function onDelete() {
    if (poiId === null) return;
    Alert.alert(t('common.delete'), undefined, [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: async () => {
          await deletePoi(db, poiId);
          void syncNow();
      router.back();
        },
      },
    ]);
  }

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: t(poiId === null ? 'poi.titleNew' : readOnly ? 'poi.titleView' : 'poi.titleEdit') }} />
      {readOnly && <Text style={styles.readOnly}>{t('group.readOnly', { name: readOnlyBy })}</Text>}
      <Text style={styles.label}>{t('poi.type')}</Text>
      <View style={styles.chips}>
        {typeChoices({ customs: customTypesOf(customs), hidden, selected: type })
          .filter((c) => !readOnly || c.value === type)
          .map((c) => {
            const on = c.value === type;
            return (
              <Pressable
                key={c.value ?? 'general'}
                disabled={readOnly}
                onPress={() => setType(c.value)}
                style={[styles.chip, on && { backgroundColor: c.color, borderColor: c.color }]}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
              >
                <Text style={[styles.chipText, on && styles.chipTextOn]}>
                  {c.emoji} {typeLabel(c, t, lang)}
                </Text>
              </Pressable>
            );
          })}
      </View>
      {!readOnly && (
        <Pressable onPress={() => router.push('/poi-types')} hitSlop={8} accessibilityRole="button">
          <Text style={styles.manage}>{isMyTrip ? t('poi.typeManage') : t('poi.typeOwner')}</Text>
        </Pressable>
      )}
      <Text style={styles.label}>{t('poi.name')}</Text>
      <TextInput
        style={styles.input}
        value={title}
        onChangeText={setTitle}
        editable={!readOnly}
        placeholder={t('poi.namePlaceholder')}
        placeholderTextColor={colors.muted}
        maxLength={80}
      />
      <Text style={styles.label}>{t('poi.note')}</Text>
      <TextInput
        style={[styles.input, styles.multiline]}
        value={note}
        onChangeText={setNote}
        editable={!readOnly}
        multiline
        textAlignVertical="top"
        maxLength={1000}
      />
      <Text style={styles.label}>{t('poi.location')}</Text>
      <View style={styles.coordBox}>
        <Text style={styles.coordText}>{coord ? formatCoord(coord.lat, coord.lng) : '—'}</Text>
      </View>
      {!readOnly && (
        <>
          <Button label={t('poi.useCurrent')} variant="secondary" onPress={() => useCurrentLocation()} loading={locating} />
          <Button label={t('common.save')} onPress={onSave} loading={saving} style={styles.save} />
          {poiId !== null && <Button label={t('common.delete')} variant="danger" onPress={onDelete} />}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 8 },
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
  multiline: { minHeight: 90 },
  coordBox: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: 12,
  },
  coordText: { fontSize: 15, color: colors.ink, fontVariant: ['tabular-nums'] },
  save: { marginTop: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  chipText: { fontSize: 14, color: colors.ink, fontWeight: '600' },
  chipTextOn: { color: '#fff' },
  manage: { fontSize: 13, fontWeight: '700', color: colors.primary },
  readOnly: { fontSize: 13, color: colors.muted, backgroundColor: colors.background, padding: 10, borderRadius: radius.md },
});
