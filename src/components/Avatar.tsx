import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';
import { Text } from '@/components/Text';
import { colors } from '@/theme';

/**
 * Round profile picture over a circle with the first letter: if the picture cannot load (for example offline and never
 * seen before) the letter stays visible. With a cache key, a picture seen before shows from the phone's cache.
 */
export function Avatar({ uri, initial, size = 72, cacheKey, ringColor, color }: { uri: string | null; initial: string; size?: number; cacheKey?: string; ringColor?: string; color?: string }) {
  const round = { width: size, height: size, borderRadius: size / 2 };
  const ring = ringColor ? { borderWidth: Math.max(2, Math.round(size / 14)), borderColor: ringColor } : null;
  return (
    <View style={[round, styles.placeholder, color ? { backgroundColor: color } : null, ring]}>
      <Text style={[styles.initial, { fontSize: size * 0.42 }, color ? { color: '#fff' } : null]}>{initial}</Text>
      {(uri || cacheKey) && (
        <Image source={{ uri: uri || undefined, cacheKey }} style={[StyleSheet.absoluteFill, { borderRadius: size / 2 }]} contentFit="cover" cachePolicy="disk" accessibilityIgnoresInvertColors />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  placeholder: { backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  initial: { color: colors.accent, fontWeight: '700' },
});
