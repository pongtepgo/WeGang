// Place types. No native imports, so the same file runs in the app, the web viewer and the Node tests.
//
// A place stores `type`: a built-in key ("cafe"), or the id (32 hex characters) of a custom type, or
// nothing. Custom types belong to the trip owner; a type that cannot be found means "general".

export const BUILTIN_TYPES = [
  { key: 'cafe', emoji: '☕', color: '#8d5524' }, // Cafe stop
  { key: 'viewpoint', emoji: '🏞️', color: '#2f9e44' }, // View point
  { key: 'food', emoji: '🍜', color: '#e8590c' },
  { key: 'temple', emoji: '🛕', color: '#e67700' },
  { key: 'rest', emoji: '🛋️', color: '#0c8599' }, // Rest area / จุดพัก
  { key: 'stay', emoji: '🏨', color: '#5f3dc4' },
  { key: 'fuel', emoji: '⛽', color: '#d6336c' },
  { key: 'photo', emoji: '📸', color: '#ae3ec9' },
] as const;
export type BuiltinKey = (typeof BUILTIN_TYPES)[number]['key'];
export const GENERAL_TYPE = { emoji: '📍', color: '#e03131' } as const;

export const MAX_CUSTOM_TYPES = 30;
export const MAX_TYPE_NAME = 40;
export const MAX_TYPE_EMOJI = 16;
export const TYPE_COLORS = ['#e03131', '#e8590c', '#e67700', '#f08c00', '#2f9e44', '#0c8599', '#2f6fdb', '#5f3dc4', '#ae3ec9', '#d6336c', '#8d5524', '#495057'] as const;
export const EMOJI_CHOICES = [
  '☕', '🍵', '🧋', '🍰', '🍜', '🍛', '🍣', '🍕', '🍔', '🍺', '🥐', '🍦',
  '🏞️', '⛰️', '🌅', '🌇', '🏖️', '🌊', '🏝️', '🌳', '🌸', '🦋', '🐘', '🐠',
  '🛕', '⛪', '🏛️', '🏰', '🎡', '🎭', '🛍️', '🏨', '⛺', '🛋️', '🚻', '🅿️',
  '⛽', '🔌', '🚗', '🚲', '🚤', '⛴️', '🚉', '✈️', '📸', '🎨', '♨️', '❤️',
] as const;

const isBuiltin = (k: unknown): k is BuiltinKey => typeof k === 'string' && BUILTIN_TYPES.some((b) => b.key === k);

/**
 * What the app knows about a custom type (the owner's list). `name` is the fallback label; the Thai and
 * English names are each optional and the one in the language of the screen is shown when there is one.
 */
export type CustomTypeLike = { uuid: string; name: string; nameTh: string | null; nameEn: string | null; emoji: string; color: string; position: number };

export type Lang = 'th' | 'en';

/** The name to show for a custom type in the language of the screen; the other language fills in when empty. */
export function customTypeName(type: { name: string; nameTh: string | null; nameEn: string | null }, lang: Lang): string {
  const th = type.nameTh?.trim() || null;
  const en = type.nameEn?.trim() || null;
  return (lang === 'th' ? th ?? en : en ?? th) ?? type.name;
}

/** The fallback `name` that is stored next to the two names: the Thai one if there is one. */
export const primaryTypeName = (nameTh: string, nameEn: string): string => nameTh.trim() || nameEn.trim();

/** A single name from before names had two languages: Thai letters make it the Thai name, anything else the English one. */
export function splitLegacyName(name: string): { nameTh: string | null; nameEn: string | null } {
  return /[\u0E00-\u0E7F]/.test(name) ? { nameTh: name, nameEn: null } : { nameTh: null, nameEn: name };
}

export type ResolvedType =
  | { kind: 'general'; key: null; emoji: string; color: string }
  | { kind: 'builtin'; key: BuiltinKey; emoji: string; color: string }
  | { kind: 'custom'; key: string; emoji: string; color: string; name: string; nameTh: string | null; nameEn: string | null };

/** The type to show for a place. Unknown, deleted or missing types are "general". */
export function resolvePoiType(type: string | null | undefined, customs: readonly CustomTypeLike[]): ResolvedType {
  if (type && isBuiltin(type)) {
    const b = BUILTIN_TYPES.find((x) => x.key === type)!;
    return { kind: 'builtin', key: b.key, emoji: b.emoji, color: b.color };
  }
  if (type) {
    const c = customs.find((x) => x.uuid === type);
    if (c) return { kind: 'custom', key: c.uuid, emoji: c.emoji, color: c.color, name: c.name, nameTh: c.nameTh, nameEn: c.nameEn };
  }
  return { kind: 'general', key: null, emoji: GENERAL_TYPE.emoji, color: GENERAL_TYPE.color };
}

export type TypeChoice = { value: string | null } & ResolvedType;

/**
 * What the place form offers: "general", the built-in types (minus the ones this person hid, but never
 * the one the place already has), then the trip owner's custom types in their order.
 */
export function typeChoices(input: { customs: readonly CustomTypeLike[]; hidden: readonly string[]; selected: string | null }): TypeChoice[] {
  const out: TypeChoice[] = [{ value: null, ...resolvePoiType(null, []) }];
  for (const b of BUILTIN_TYPES) {
    if (input.hidden.includes(b.key) && input.selected !== b.key) continue;
    out.push({ value: b.key, ...resolvePoiType(b.key, []) });
  }
  for (const c of [...input.customs].sort((a, b) => a.position - b.position)) out.push({ value: c.uuid, ...resolvePoiType(c.uuid, [c]) });
  return out;
}

/** Hidden built-in types as stored in settings; anything that is not a built-in key is dropped. */
export function parseHidden(raw: string | null | undefined): BuiltinKey[] {
  try {
    const v = raw ? JSON.parse(raw) : [];
    return Array.isArray(v) ? v.filter(isBuiltin) : [];
  } catch {
    return [];
  }
}

export const nextTypePosition = (customs: readonly { position: number }[]): number => (customs.length === 0 ? 0 : Math.max(...customs.map((c) => c.position)) + 1);

/** Checks a custom type before saving (at least one of the two names is needed). Returns what is wrong, or null. */
export function validateType(input: { nameTh: string; nameEn: string; emoji: string; color: string }): 'name' | 'emoji' | 'color' | null {
  const th = input.nameTh.trim();
  const en = input.nameEn.trim();
  if (th.length === 0 && en.length === 0) return 'name';
  if (th.length > MAX_TYPE_NAME || en.length > MAX_TYPE_NAME) return 'name';
  const length = Array.from(input.emoji.trim()).length;
  if (length < 1 || length > MAX_TYPE_EMOJI) return 'emoji';
  if (!/^#[0-9a-fA-F]{6}$/.test(input.color)) return 'color';
  return null;
}
