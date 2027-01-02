import Noto400 from '@expo-google-fonts/noto-sans/400Regular';
import Noto500 from '@expo-google-fonts/noto-sans/500Medium';
import Noto600 from '@expo-google-fonts/noto-sans/600SemiBold';
import Noto700 from '@expo-google-fonts/noto-sans/700Bold';
import Prompt400 from '@expo-google-fonts/prompt/400Regular';
import Prompt500 from '@expo-google-fonts/prompt/500Medium';
import Prompt600 from '@expo-google-fonts/prompt/600SemiBold';
import Prompt700 from '@expo-google-fonts/prompt/700Bold';
import type { Lang } from '@/i18n';

// React Native needs one font family per weight. Thai screens use Prompt (it has Latin too);
// English screens use Noto Sans (it has no Thai glyphs, so Thai text typed in English mode falls back to the system font).
export const FONT_FILES = {
  Prompt_400: Prompt400,
  Prompt_500: Prompt500,
  Prompt_600: Prompt600,
  Prompt_700: Prompt700,
  NotoSans_400: Noto400,
  NotoSans_500: Noto500,
  NotoSans_600: Noto600,
  NotoSans_700: Noto700,
  // Lucide icon font (lucide-static).
  lucide: require('lucide-static/font/lucide.ttf'),
};

type Step = 400 | 500 | 600 | 700;

function step(weight: string | number | undefined): Step {
  if (weight === undefined || weight === 'normal') return 400;
  if (weight === 'bold') return 700;
  const n = Number(weight);
  if (!Number.isFinite(n) || n <= 400) return 400;
  if (n <= 500) return 500;
  if (n <= 600) return 600;
  return 700;
}

export function fontFamilyFor(lang: Lang, weight?: string | number): string {
  return `${lang === 'en' ? 'NotoSans' : 'Prompt'}_${step(weight)}`;
}
