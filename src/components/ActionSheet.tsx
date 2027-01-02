import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/components/Text';
import { useI18n } from '@/i18n';
import { colors, radius } from '@/theme';

export type SheetAction = { label: string; onPress: () => void; destructive?: boolean };

/**
 * A menu that slides up from the bottom. Unlike Alert (Android shows at most 3 buttons and does not
 * close when you tap outside), any number of actions fit, and it closes by tapping outside,
 * the Cancel row, or the Back button.
 */
export function ActionSheet({ visible, title, actions, onClose }: { visible: boolean; title?: string; actions: SheetAction[]; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={t('common.cancel')}>
        {/* A tap on the sheet itself must not reach the backdrop. */}
        <Pressable style={styles.sheet} onPress={() => undefined}>
          {title ? (
            <Text style={styles.title} numberOfLines={1}>
              {title}
            </Text>
          ) : null}
          {actions.map((a, i) => (
            <Pressable
              key={`${i}-${a.label}`}
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}
              onPress={() => {
                onClose();
                a.onPress();
              }}
              accessibilityRole="button"
            >
              <Text style={[styles.label, a.destructive && styles.destructive]}>{a.label}</Text>
            </Pressable>
          ))}
          <View style={styles.gap} />
          <Pressable style={({ pressed }) => [styles.row, styles.cancel, pressed && styles.pressed]} onPress={onClose} accessibilityRole="button">
            <Text style={styles.label}>{t('common.cancel')}</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 20 },
  title: { fontSize: 13, fontWeight: '800', color: colors.muted, textAlign: 'center', paddingVertical: 10 },
  row: { minHeight: 52, justifyContent: 'center', alignItems: 'center', borderRadius: radius.md },
  pressed: { backgroundColor: colors.background },
  label: { fontSize: 17, color: colors.ink, fontWeight: '600' },
  destructive: { color: colors.danger },
  gap: { height: 8 },
  cancel: { backgroundColor: colors.background },
});
