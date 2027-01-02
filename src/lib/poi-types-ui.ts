import type { StringKey } from '@/i18n/en';
import type { ResolvedType } from './poi-types';

/** The words to show for a type: built-in types are translated, custom ones use their own name. */
export function typeLabel(type: ResolvedType, t: (key: StringKey) => string): string {
  if (type.kind === 'custom') return type.name;
  if (type.kind === 'builtin') return t(`poitype.${type.key}`);
  return t('poitype.general');
}
