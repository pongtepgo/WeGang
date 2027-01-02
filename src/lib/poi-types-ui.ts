import type { PoiType } from '@/db/types';
import type { StringKey } from '@/i18n/en';
import { customTypeName, type CustomTypeLike, type Lang, type ResolvedType } from './poi-types';

/** The words to show for a type: built-in types are translated, custom ones show the name in the language of the screen. */
export function typeLabel(type: ResolvedType, t: (key: StringKey) => string, lang: Lang): string {
  if (type.kind === 'custom') return customTypeName(type, lang);
  if (type.kind === 'builtin') return t(`poitype.${type.key}`);
  return t('poitype.general');
}

/** Local rows of custom types -> what the type rules work with. */
export const customTypesOf = (rows: readonly PoiType[]): CustomTypeLike[] =>
  rows.map((r) => ({ uuid: r.uuid, name: r.name, nameTh: r.name_th, nameEn: r.name_en, emoji: r.emoji, color: r.color, position: r.position }));
