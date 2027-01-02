import { StyleSheet, View } from 'react-native';
import { Icon } from '@/components/Icon';
import { Text } from '@/components/Text';
import { useI18n } from '@/i18n';
import { colors, radius } from '@/theme';
import type { IconName } from '@/theme/icon-glyphs';

/** Placeholder for tabs whose feature is not built yet. */
export function ComingSoon({ icon, title, body }: { icon: IconName; title: string; body: string }) {
  const { t } = useI18n();
  return (
    <View style={styles.container}>
      <View style={styles.circle}>
        <Icon name={icon} size={40} color={colors.primary} />
      </View>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.badge}>{t('soon.badge')}</Text>
      <Text style={styles.body}>{body}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
  circle: { width: 88, height: 88, borderRadius: 44, backgroundColor: colors.backgroundSoft, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 22, fontWeight: '700', color: colors.primary },
  badge: {
    backgroundColor: colors.accent,
    color: colors.onAccent,
    fontSize: 12,
    fontWeight: '600',
    paddingHorizontal: 12,
    paddingVertical: 3,
    borderRadius: radius.xl,
    overflow: 'hidden',
  },
  body: { fontSize: 14, lineHeight: 22, color: colors.ink, textAlign: 'center' },
});
