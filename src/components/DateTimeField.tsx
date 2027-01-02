import { useMemo, useRef, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/components/Text';
import { useI18n } from '@/i18n';
import { formatDateTime } from '@/lib/format';
import { combineDateTime, dayOptions, MINUTE_STEP, roundToStep, startOfDay } from '@/lib/plan';
import { colors, radius } from '@/theme';
import { Button } from './ui';

const ITEM_HEIGHT = 44;
const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTES = Array.from({ length: 60 / MINUTE_STEP }, (_, i) => i * MINUTE_STEP);
const pad = (n: number) => String(n).padStart(2, '0');

/**
 * A date and time chooser built from plain lists (no native date picker module needed, so it works
 * in every installed build). Shows the chosen time; tapping opens day / hour / minute lists.
 */
export function DateTimeField({ value, onChange }: { value: number | null; onChange: (ms: number | null) => void }) {
  const { t, lang } = useI18n();
  const [open, setOpen] = useState(false);
  const base = useMemo(() => roundToStep(value ?? Date.now() + 60 * 60 * 1000), [value, open]); // eslint-disable-line react-hooks/exhaustive-deps
  const days = useMemo(() => dayOptions(Date.now()), [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const [day, setDay] = useState(startOfDay(base));
  const [hour, setHour] = useState(new Date(base).getHours());
  const [minute, setMinute] = useState(new Date(base).getMinutes());

  function show() {
    setDay(startOfDay(base));
    setHour(new Date(base).getHours());
    setMinute(new Date(base).getMinutes());
    setOpen(true);
  }

  return (
    <>
      <View style={styles.row}>
        <Pressable style={styles.field} onPress={show} accessibilityRole="button">
          <Text style={value === null ? styles.placeholder : styles.value}>{value === null ? t('stop.noTime') : formatDateTime(value, lang)}</Text>
        </Pressable>
        {value !== null && (
          <Pressable onPress={() => onChange(null)} hitSlop={8} accessibilityRole="button">
            <Text style={styles.clear}>{t('stop.clearTime')}</Text>
          </Pressable>
        )}
      </View>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <View style={styles.columns}>
              <Column title={t('picker.day')} flex={2.2} data={days} selected={day} onSelect={setDay}
                label={(d) => new Date(d).toLocaleDateString(lang === 'th' ? 'th-TH' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} />
              <Column title={t('picker.hour')} flex={1} data={HOURS} selected={hour} onSelect={setHour} label={pad} />
              <Column title={t('picker.minute')} flex={1} data={MINUTES} selected={minute} onSelect={setMinute} label={pad} />
            </View>
            <View style={styles.actions}>
              <Button label={t('common.cancel')} variant="secondary" onPress={() => setOpen(false)} style={styles.flex} />
              <Button
                label={t('picker.ok')}
                onPress={() => {
                  onChange(combineDateTime(day, hour, minute));
                  setOpen(false);
                }}
                style={styles.flex}
              />
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

function Column<T extends number>({ title, data, selected, onSelect, label, flex }: {
  title: string; data: T[]; selected: T; onSelect: (v: T) => void; label: (v: T) => string; flex: number;
}) {
  const index = Math.max(0, data.indexOf(selected));
  const ref = useRef<FlatList<T>>(null);
  return (
    <View style={{ flex }}>
      <Text style={styles.columnTitle}>{title}</Text>
      <FlatList
        ref={ref}
        data={data}
        keyExtractor={(v) => String(v)}
        style={styles.list}
        initialScrollIndex={index}
        getItemLayout={(_, i) => ({ length: ITEM_HEIGHT, offset: ITEM_HEIGHT * i, index: i })}
        showsVerticalScrollIndicator={false}
        extraData={selected}
        renderItem={({ item }) => (
          <Pressable style={[styles.item, item === selected && styles.itemOn]} onPress={() => onSelect(item)}>
            <Text style={[styles.itemText, item === selected && styles.itemTextOn]}>{label(item)}</Text>
          </Pressable>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  field: { flex: 1, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 12 },
  value: { fontSize: 16, color: colors.ink },
  placeholder: { fontSize: 16, color: colors.muted },
  clear: { fontSize: 14, fontWeight: '700', color: colors.primary },
  backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'center', padding: 20 },
  sheet: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: 16, gap: 12 },
  columns: { flexDirection: 'row', gap: 8 },
  columnTitle: { fontSize: 12, fontWeight: '800', color: colors.muted, textAlign: 'center', marginBottom: 4 },
  list: { height: ITEM_HEIGHT * 5 },
  item: { height: ITEM_HEIGHT, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm },
  itemOn: { backgroundColor: colors.primary },
  itemText: { fontSize: 16, color: colors.ink },
  itemTextOn: { color: colors.onPrimary, fontWeight: '800' },
  actions: { flexDirection: 'row', gap: 8 },
  flex: { flex: 1 },
});
