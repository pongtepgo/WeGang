import * as Location from 'expo-location';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button } from '@/components/ui';
import { createPoi, deletePoi, getPoi, updatePoi } from '@/db/repo';
import { useSync } from '@/sync/SyncProvider';
import { useI18n } from '@/i18n';
import { formatCoord } from '@/lib/format';
import { colors, radius } from '@/theme';

type Coord = { lat: number; lng: number };

export default function PoiFormScreen() {
  const params = useLocalSearchParams<{ id: string; poiId?: string; lat?: string; lng?: string }>();
  const tripId = Number(params.id);
  const poiId = params.poiId ? Number(params.poiId) : null;
  const db = useSQLiteContext();
  const { syncNow } = useSync();
  const router = useRouter();
  const { t } = useI18n();

  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [coord, setCoord] = useState<Coord | null>(
    params.lat && params.lng ? { lat: Number(params.lat), lng: Number(params.lng) } : null
  );
  const [locating, setLocating] = useState(false);
  const [saving, setSaving] = useState(false);
  // Set when the place was added by another member: it can be viewed but not changed.
  const [readOnlyBy, setReadOnlyBy] = useState<string | null>(null);
  const readOnly = readOnlyBy !== null;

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
        await updatePoi(db, poiId, { title: trimmed, note: note.trim(), lat: coord.lat, lng: coord.lng });
      } else {
        await createPoi(db, { tripId, title: trimmed, note: note.trim(), lat: coord.lat, lng: coord.lng });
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
  readOnly: { fontSize: 13, color: colors.muted, backgroundColor: colors.background, padding: 10, borderRadius: radius.md },
});
