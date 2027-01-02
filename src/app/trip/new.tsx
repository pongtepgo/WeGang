import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '@/components/Text';
import { Button } from '@/components/ui';
import { DateTimeField } from '@/components/DateTimeField';
import { createTrip, getTrip, updateTrip } from '@/db/repo';
import { useI18n } from '@/i18n';
import { offsetLabel, requestNotificationPermission, syncReminders } from '@/lib/notifications';
import { parseOffsets, REMINDER_PRESETS } from '@/lib/reminders';
import { colors, radius } from '@/theme';

export default function NewTripScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const { t } = useI18n();
  // With ?editId the owner edits an existing trip; without it this is the "new trip" form.
  const { editId } = useLocalSearchParams<{ editId?: string }>();
  const editing = editId !== undefined;
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [departAt, setDepartAt] = useState<number | null>(null);
  const [offsets, setOffsets] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!editing) return;
    getTrip(db, Number(editId)).then((trip) => {
      if (!trip) return;
      setName(trip.name);
      setNote(trip.note);
      setDepartAt(trip.depart_at);
      setOffsets(parseOffsets(trip.remind_offsets));
    });
  }, [db, editId, editing]);
  function toggleOffset(minutes: number) {
    setOffsets((current) => (current.includes(minutes) ? current.filter((m) => m !== minutes) : parseOffsets([...current, minutes])));
  }

  async function onCreate(thenPlan = false) {
    const trimmed = name.trim();
    if (!trimmed) {
      Alert.alert(t('tripForm.nameRequired'));
      return;
    }
    setSaving(true);
    try {
      const departure = { departAt, remindOffsets: offsets };
      // Reminders need the notification permission; ask now, when the person has just chosen them.
      if (departAt && offsets.length > 0) await requestNotificationPermission(t);
      let id: number;
      if (editing) {
        id = Number(editId);
        await updateTrip(db, id, trimmed, note.trim(), departure);
      } else {
        id = await createTrip(db, trimmed, note.trim(), departure);
      }
      await syncReminders(db, t).catch(() => undefined);
      if (editing) {
        router.back();
        return;
      }
      router.replace(`/trip/${id}`);
      if (thenPlan) setTimeout(() => router.push({ pathname: '/trip/[id]/plan', params: { id: String(id) } }), 0);
    } catch {
      Alert.alert(t('common.error'));
      setSaving(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      {editing && <Stack.Screen options={{ title: t('tripForm.editTitle') }} />}
      <Text style={styles.label}>{t('tripForm.name')}</Text>
      <TextInput
        style={styles.input}
        value={name}
        onChangeText={setName}
        placeholder={t('tripForm.namePlaceholder')}
        placeholderTextColor={colors.muted}
        autoFocus={!editing}
        maxLength={80}
      />
      <Text style={styles.label}>{t('tripForm.note')}</Text>
      <TextInput
        style={[styles.input, styles.multiline]}
        value={note}
        onChangeText={setNote}
        multiline
        textAlignVertical="top"
        maxLength={500}
      />
      <Text style={styles.label}>{t('tripForm.depart')}</Text>
      <DateTimeField value={departAt} onChange={setDepartAt} />
      {departAt !== null && (
        <>
          <Text style={styles.label}>{t('tripForm.remind')}</Text>
          <View style={styles.chips}>
            {REMINDER_PRESETS.map((minutes) => {
              const on = offsets.includes(minutes);
              return (
                <Pressable
                  key={minutes}
                  onPress={() => toggleOffset(minutes)}
                  style={[styles.chip, on && styles.chipOn]}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                >
                  <Text style={[styles.chipText, on && styles.chipTextOn]}>{offsetLabel(minutes, t)}</Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.hint}>{t('tripForm.remindHint')}</Text>
        </>
      )}
      <Button label={editing ? t('tripForm.save') : t('tripForm.create')} onPress={() => onCreate(false)} loading={saving} style={styles.submit} />
      {!editing && <Button label={t('tripForm.createAndPlan')} variant="secondary" onPress={() => onCreate(true)} disabled={saving} />}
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
  submit: { marginTop: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1.5, borderColor: colors.primary, backgroundColor: colors.surface },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { fontSize: 14, color: colors.primary },
  chipTextOn: { fontWeight: '600', color: colors.onAccent },
  hint: { fontSize: 12, color: colors.muted },
});
