import type { StringKey } from '@/i18n/en';
import { ICON_GLYPHS, type IconName } from '@/theme/icon-glyphs';

/** Category icons come from the admin page as Lucide names; unknown names fall back to a pin. */
export const iconOf = (name: string): IconName => (name in ICON_GLYPHS ? (name as IconName) : 'map-pin');

type T = (key: StringKey, vars?: Record<string, string | number>) => string;
export function distanceLabel(m: number, t: T): string {
  return m < 1000 ? t('explore.m', { n: Math.round(m / 10) * 10 }) : t('explore.km', { n: m < 10000 ? (m / 1000).toFixed(1) : Math.round(m / 1000) });
}
