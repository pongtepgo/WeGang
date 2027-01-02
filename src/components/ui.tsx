import { ActivityIndicator, Pressable, StyleSheet, View, type ViewStyle } from 'react-native';
import { Text } from '@/components/Text';
import { Icon } from '@/components/Icon';
import { colors, radius } from '@/theme';
import type { IconName } from '@/theme/icon-glyphs';

type ButtonProps = {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'accent' | 'secondary' | 'light' | 'danger';
  disabled?: boolean;
  loading?: boolean;
  style?: ViewStyle;
  /** Lucide icon shown before the label. */
  icon?: IconName;
  /** Smaller label, for rows of several buttons. */
  compact?: boolean;
};

export function Button({ label, onPress, variant = 'primary', disabled, loading, style, icon, compact }: ButtonProps) {
  const bg =
    variant === 'primary' ? colors.primary : variant === 'accent' ? colors.accent : variant === 'danger' ? colors.danger : variant === 'light' ? 'transparent' : colors.surface;
  const fg = variant === 'secondary' ? colors.primary : variant === 'light' ? '#fff' : variant === 'accent' ? colors.onAccent : variant === 'primary' ? colors.onPrimary : '#fff';
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bg, opacity: disabled ? 0.5 : pressed ? 0.85 : 1 },
        variant === 'secondary' && styles.buttonSecondary,
        variant === 'light' && styles.buttonLight,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <View style={styles.buttonContent}>
          {icon && <Icon name={icon} size={compact ? 16 : 18} color={fg} />}
          <Text style={[styles.buttonLabel, compact && styles.buttonLabelCompact, { color: fg }]} numberOfLines={1}>
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

export function Card({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 48,
    paddingHorizontal: 16,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonSecondary: { borderWidth: 1.5, borderColor: colors.primary },
  buttonLight: { borderWidth: 1.5, borderColor: '#fff' },
  buttonContent: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  buttonLabelCompact: { fontSize: 12 },
  buttonLabel: { fontSize: 15, fontWeight: '700' },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: colors.primary,
    shadowOpacity: 0.06,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  stat: { flex: 1, alignItems: 'center' },
  statValue: { fontSize: 17, fontWeight: '700', color: colors.primary },
  statLabel: { fontSize: 11, color: colors.muted, marginTop: 2 },
});
