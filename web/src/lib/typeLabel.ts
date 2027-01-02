import type { ResolvedType } from '../../../src/lib/poi-types.ts';
import type { Key } from './i18n';

/** The words for a type: built-in types are translated, custom ones use their own name. */
export function typeLabel(type: ResolvedType, t: (key: Key) => string): string {
  if (type.kind === 'custom') return type.name;
  if (type.kind === 'builtin') return t(`poitype.${type.key}` as Key);
  return t('poitype.general');
}
