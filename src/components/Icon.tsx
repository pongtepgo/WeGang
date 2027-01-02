import { Text as RNText, type TextStyle } from 'react-native';
import { colors } from '@/theme';
import { ICON_GLYPHS, type IconName } from '@/theme/icon-glyphs';

/** Lucide icon drawn from the icon font. Add new names in scripts/gen-icons.mjs. */
export function Icon({ name, size = 22, color = colors.ink, style }: { name: IconName; size?: number; color?: string; style?: TextStyle }) {
  return (
    <RNText
      accessible={false}
      allowFontScaling={false}
      style={[{ fontFamily: 'lucide', fontSize: size, lineHeight: size + 2, color, includeFontPadding: false, textAlign: 'center' }, style]}
    >
      {String.fromCodePoint(ICON_GLYPHS[name])}
    </RNText>
  );
}
