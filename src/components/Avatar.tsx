import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';
import { Text } from '@/components/Text';
import { colors } from '@/theme';

/** Round profile picture; falls back to a navy circle with the first letter. */
export function Avatar({ uri, initial, size = 72 }: { uri: string | null; initial: string; size?: number }) {
  const round = { width: size, height: size, borderRadius: size / 2 };
  return uri ? (
    <Image source={{ uri }} style={[round, styles.image]} contentFit="cover" accessibilityIgnoresInvertColors />
  ) : (
    <View style={[round, styles.placeholder]}>
      <Text style={[styles.initial, { fontSize: size * 0.42 }]}>{initial}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  image: { backgroundColor: colors.backgroundSoft },
  placeholder: { backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  initial: { color: colors.accent, fontWeight: '700' },
});
