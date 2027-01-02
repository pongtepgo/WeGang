import { StyleSheet, Text as RNText, TextInput as RNTextInput, type TextInputProps, type TextProps, type TextStyle } from 'react-native';
import { useLang } from '@/i18n';
import { fontFamilyFor } from '@/theme/fonts';

// Drop-in replacements for the react-native Text and TextInput: they pick the brand font for the current
// language and weight. Custom fonts need fontFamily per weight, so fontWeight is turned into a family here.
function withFont(style: TextProps['style'], lang: 'th' | 'en'): TextStyle {
  const flat = StyleSheet.flatten(style) ?? {};
  if (flat.fontFamily) return flat; // explicit family (for example the icon font) wins
  const { fontWeight, ...rest } = flat;
  return { ...rest, fontFamily: fontFamilyFor(lang, fontWeight) };
}

export function Text({ style, ...props }: TextProps) {
  const lang = useLang();
  return <RNText {...props} style={withFont(style, lang)} />;
}

export function TextInput({ style, ...props }: TextInputProps) {
  const lang = useLang();
  return <RNTextInput {...props} style={withFont(style, lang)} />;
}
