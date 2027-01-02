import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { Text, TextInput } from '@/components/Text';
import { Button, Card } from '@/components/ui';
import {
  createPoiType,
  deletePoiType,
  getHiddenBuiltins,
  listPoiTypes,
  PoiTypeError,
  setHiddenBuiltins,
  updatePoiType,
  type PoiTypeErrorReason,
} from '@/db/repo';
import type { PoiType } from '@/db/types';
import { useI18n } from '@/i18n';
import {
  BUILTIN_TYPES,
  customTypeName,
  EMOJI_CHOICES,
  MAX_CUSTOM_TYPES,
  MAX_TYPE_EMOJI,
  MAX_TYPE_NAME,
  TYPE_COLORS,
  type BuiltinKey,
} from '@/lib/poi-types';
import { useSync } from '@/sync/SyncProvider';
import { colors, radius } from '@/theme';

type Draft = { id: number | null; nameTh: string; nameEn: string; emoji: string; color: string };

const ERROR_KEY: Record<PoiTypeErrorReason, 'types.errName' | 'types.errEmoji' | 'types.errColor' | 'types.errTooMany' | 'common.error'> = {
  name: 'types.errName',
  emoji: 'types.errEmoji',
  color: 'types.errColor',
  too_many: 'types.errTooMany',
  not_found: 'common.error',
};

/** My own place types (add, edit, delete) and which built-in types appear in the list. */
export default function PoiTypesScreen() {
  const db = useSQLiteContext();
  const { t, lang } = useI18n();
  const { syncNow } = useSync();
  const [mine, setMine] = useState<PoiType[]>([]);
  const [hidden, setHidden] = useState<BuiltinKey[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setMine(await listPoiTypes(db, null));
    setHidden(await getHiddenBuiltins(db));
  }, [db]);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  async function save() {
    if (!draft) return;
    setSaving(true);
    try {
      const input = { nameTh: draft.nameTh, nameEn: draft.nameEn, emoji: draft.emoji, color: draft.color };
      if (draft.id === null) await createPoiType(db, input);
      else await updatePoiType(db, draft.id, input);
      setDraft(null);
      await load();
      void syncNow();
    } catch (e) {
      Alert.alert(t(e instanceof PoiTypeError ? ERROR_KEY[e.reason] : 'common.error'));
    } finally {
      setSaving(false);
    }
  }

  function remove(type: PoiType) {
    Alert.alert(t('types.deleteTitle', { name: customTypeName({ name: type.name, nameTh: type.name_th, nameEn: type.name_en }, lang) }), t('types.deleteBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('types.delete'),
        style: 'destructive',
        onPress: async () => {
          try {
            await deletePoiType(db, type.id);
            await load();
            void syncNow();
          } catch {
            Alert.alert(t('common.error'));
          }
        },
      },
    ]);
  }

  async function toggleBuiltin(key: BuiltinKey, visible: boolean) {
    const next = visible ? hidden.filter((k) => k !== key) : [...hidden, key];
    setHidden(next);
    await setHiddenBuiltins(db, next);
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.section}>{t('types.mine')}</Text>
      <Text style={styles.hint}>{t('types.mineHint')}</Text>
      <Card style={styles.card}>
        {mine.length === 0 && <Text style={styles.empty}>{t('types.empty')}</Text>}
        {mine.map((type) => (
          <View key={type.id} style={styles.row}>
            <View style={[styles.badge, { backgroundColor: type.color }]}>
              <Text style={styles.badgeEmoji}>{type.emoji}</Text>
            </View>
            <View style={styles.rowText}>
              <Text style={styles.rowName} numberOfLines={1}>
                {customTypeName({ name: type.name, nameTh: type.name_th, nameEn: type.name_en }, lang)}
              </Text>
              {type.name_th && type.name_en ? (
                <Text style={styles.rowSub} numberOfLines={1}>
                  {lang === 'th' ? type.name_en : type.name_th}
                </Text>
              ) : null}
            </View>
            <Pressable onPress={() => setDraft({ id: type.id, nameTh: type.name_th ?? '', nameEn: type.name_en ?? '', emoji: type.emoji, color: type.color })} hitSlop={8} accessibilityRole="button">
              <Text style={styles.link}>{t('types.edit')}</Text>
            </Pressable>
            <Pressable onPress={() => remove(type)} hitSlop={8} accessibilityRole="button">
              <Text style={[styles.link, styles.danger]}>{t('types.delete')}</Text>
            </Pressable>
          </View>
        ))}
        <Text style={styles.count}>{t('types.count', { n: mine.length, max: MAX_CUSTOM_TYPES })}</Text>
        <Button
          label={t('types.add')}
          variant="secondary"
          disabled={mine.length >= MAX_CUSTOM_TYPES}
          onPress={() => setDraft({ id: null, nameTh: '', nameEn: '', emoji: EMOJI_CHOICES[0], color: TYPE_COLORS[0] })}
        />
      </Card>

      <Text style={styles.section}>{t('types.builtin')}</Text>
      <Text style={styles.hint}>{t('types.builtinHint')}</Text>
      <Card style={styles.card}>
        {BUILTIN_TYPES.map((b) => (
          <View key={b.key} style={styles.row}>
            <View style={[styles.badge, { backgroundColor: b.color }]}>
              <Text style={styles.badgeEmoji}>{b.emoji}</Text>
            </View>
            <Text style={styles.rowName}>{t(`poitype.${b.key}`)}</Text>
            <Switch value={!hidden.includes(b.key)} onValueChange={(v) => toggleBuiltin(b.key, v)} />
          </View>
        ))}
      </Card>

      <Modal visible={draft !== null} transparent animationType="fade" onRequestClose={() => setDraft(null)}>
        <View style={styles.backdrop}>
          <ScrollView contentContainerStyle={styles.sheetWrap} keyboardShouldPersistTaps="handled">
            {draft && (
              <View style={styles.sheet}>
                <Text style={styles.sheetTitle}>{t(draft.id === null ? 'types.newTitle' : 'types.editTitle')}</Text>

                <Text style={styles.label}>{t('types.preview')}</Text>
                <View style={styles.preview}>
                  <View style={[styles.badge, { backgroundColor: draft.color }]}>
                    <Text style={styles.badgeEmoji}>{draft.emoji.trim() || '❔'}</Text>
                  </View>
                  <Text style={styles.rowName} numberOfLines={1}>
                    {customTypeName({ name: '', nameTh: draft.nameTh, nameEn: draft.nameEn }, lang) || t('types.namePlaceholderEn')}
                  </Text>
                </View>

                <Text style={styles.label}>{t('types.nameTh')}</Text>
                <TextInput
                  style={styles.input}
                  value={draft.nameTh}
                  onChangeText={(nameTh) => setDraft({ ...draft, nameTh })}
                  placeholder={t('types.namePlaceholderTh')}
                  placeholderTextColor={colors.muted}
                  maxLength={MAX_TYPE_NAME}
                  autoFocus={draft.id === null}
                />
                <Text style={styles.label}>{t('types.nameEn')}</Text>
                <TextInput
                  style={styles.input}
                  value={draft.nameEn}
                  onChangeText={(nameEn) => setDraft({ ...draft, nameEn })}
                  placeholder={t('types.namePlaceholderEn')}
                  placeholderTextColor={colors.muted}
                  maxLength={MAX_TYPE_NAME}
                  autoCapitalize="sentences"
                />
                <Text style={styles.hint}>{t('types.nameHint')}</Text>

                <Text style={styles.label}>{t('types.emoji')}</Text>
                <View style={styles.grid}>
                  {EMOJI_CHOICES.map((e) => (
                    <Pressable key={e} onPress={() => setDraft({ ...draft, emoji: e })} style={[styles.cell, draft.emoji === e && styles.cellOn]} accessibilityRole="button">
                      <Text style={styles.cellEmoji}>{e}</Text>
                    </Pressable>
                  ))}
                </View>
                <TextInput
                  style={styles.input}
                  value={draft.emoji}
                  onChangeText={(emoji) => setDraft({ ...draft, emoji })}
                  placeholder={t('types.emojiOwn')}
                  placeholderTextColor={colors.muted}
                  maxLength={MAX_TYPE_EMOJI}
                />

                <Text style={styles.label}>{t('types.color')}</Text>
                <View style={styles.grid}>
                  {TYPE_COLORS.map((c) => (
                    <Pressable key={c} onPress={() => setDraft({ ...draft, color: c })} style={[styles.swatch, { backgroundColor: c }, draft.color === c && styles.swatchOn]} accessibilityRole="button" />
                  ))}
                </View>

                <View style={styles.actions}>
                  <Button label={t('common.cancel')} variant="secondary" onPress={() => setDraft(null)} style={styles.flex} />
                  <Button label={t('types.save')} onPress={save} loading={saving} style={styles.flex} />
                </View>
              </View>
            )}
          </ScrollView>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 10, paddingBottom: 40 },
  section: { fontSize: 13, fontWeight: '800', color: colors.muted, marginTop: 6, textTransform: 'uppercase' },
  hint: { fontSize: 12, color: colors.muted, lineHeight: 17 },
  card: { gap: 10 },
  empty: { fontSize: 14, color: colors.muted },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowText: { flex: 1 },
  rowName: { fontSize: 16, color: colors.ink, fontWeight: '600' },
  rowSub: { fontSize: 12, color: colors.muted },
  badge: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.surface },
  badgeEmoji: { fontSize: 18 },
  link: { fontSize: 14, fontWeight: '700', color: colors.primary },
  danger: { color: colors.danger },
  count: { fontSize: 12, color: colors.muted },
  backdrop: { flex: 1, backgroundColor: colors.overlay },
  sheetWrap: { flexGrow: 1, justifyContent: 'center', padding: 16 },
  sheet: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: 16, gap: 8 },
  sheetTitle: { fontSize: 18, fontWeight: '800', color: colors.ink },
  label: { fontSize: 13, fontWeight: '700', color: colors.muted, marginTop: 6 },
  preview: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  input: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, color: colors.ink },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  cell: { width: 44, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  cellOn: { backgroundColor: colors.primary },
  cellEmoji: { fontSize: 22 },
  swatch: { width: 36, height: 36, borderRadius: 18, borderWidth: 3, borderColor: colors.surface },
  swatchOn: { borderColor: colors.ink },
  actions: { flexDirection: 'row', gap: 8, marginTop: 10 },
  flex: { flex: 1 },
});
