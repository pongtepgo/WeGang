import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, ScrollView, StyleSheet } from 'react-native';
import { Text, TextInput } from '@/components/Text';
import { Button } from '@/components/ui';
import { createTrip } from '@/db/repo';
import { useI18n } from '@/i18n';
import { colors, radius } from '@/theme';

export default function NewTripScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  async function onCreate(thenPlan = false) {
    const trimmed = name.trim();
    if (!trimmed) {
      Alert.alert(t('tripForm.nameRequired'));
      return;
    }
    setSaving(true);
    try {
      const id = await createTrip(db, trimmed, note.trim());
      router.replace(`/trip/${id}`);
      if (thenPlan) setTimeout(() => router.push({ pathname: '/trip/[id]/plan', params: { id: String(id) } }), 0);
    } catch {
      Alert.alert(t('common.error'));
      setSaving(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <Text style={styles.label}>{t('tripForm.name')}</Text>
      <TextInput
        style={styles.input}
        value={name}
        onChangeText={setName}
        placeholder={t('tripForm.namePlaceholder')}
        placeholderTextColor={colors.muted}
        autoFocus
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
      <Button label={t('tripForm.create')} onPress={() => onCreate(false)} loading={saving} />
      <Button label={t('tripForm.createAndPlan')} variant="secondary" onPress={() => onCreate(true)} disabled={saving} />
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
});
