import { customTypeName, type Lang, type ResolvedType } from '../../../src/lib/poi-types.ts';
import type { Key } from './i18n';

/** The words for a type: built-in types are translated, custom ones show the name in the language of the screen. */
export function typeLabel(type: ResolvedType, t: (key: Key) => string, lang: Lang): string {
  if (type.kind === 'custom') return customTypeName(type, lang);
  if (type.kind === 'builtin') return t(`poitype.${type.key}` as Key);
  return t('poitype.general');
}
