// Explore "useful places": rules shared by the app, the web admin page and the tests. No React Native imports.
// The database checks the same limits (supabase/migrations/20270109000000_admin_explore_places.sql).
// Kept free of imports so the web page and Node tests can load it directly.

/** Great-circle distance in meters (same formula as src/lib/geo.ts). */
function haversine(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(a));
}

export type ExploreCategory = {
  id: string;
  key: string | null;
  name_th: string;
  name_en: string;
  icon: string;
  color: string;
  position: number;
  is_active: boolean;
};

export type ExplorePlace = {
  id: string;
  category_id: string;
  name_th: string | null;
  name_en: string | null;
  lat: number | null;
  lng: number | null;
  phones: string[];
  address: string;
  hours: string;
  url: string | null;
  note: string;
  verified_at: string | null;
  published: boolean;
  source: 'admin' | 'osm';
  updated_at: string;
};

export const LIMITS = { name: 120, address: 300, hours: 200, note: 500, url: 300, phones: 5, categoryName: 60 } as const;
/** Fetch again when the copy on the phone is older than this (and there is a connection). */
export const CACHE_MAX_AGE_MS = 6 * 60 * 60 * 1000;

const PHONE = /^\+?[0-9][0-9 -]{1,18}[0-9]$/;
export const isValidPhone = (p: string) => PHONE.test(p);
/** What the phone app dials: digits and a leading + only. */
export const dialString = (p: string) => p.replace(/[^0-9+]/g, '');

/** Name in the screen language, falling back to the other language. */
export function placeName(p: Pick<ExplorePlace, 'name_th' | 'name_en'>, lang: 'th' | 'en'): string {
  return (lang === 'th' ? p.name_th || p.name_en : p.name_en || p.name_th) ?? '';
}
export const categoryName = (c: Pick<ExploreCategory, 'name_th' | 'name_en'>, lang: 'th' | 'en') => (lang === 'th' ? c.name_th : c.name_en);

export type PlaceInput = {
  categoryId: string;
  nameTh: string;
  nameEn: string;
  lat: number | null;
  lng: number | null;
  phones: string[];
  address: string;
  hours: string;
  url: string;
  note: string;
  verifiedAt: string;
};
export type PlaceError = 'category' | 'name' | 'location' | 'phones' | 'url' | 'length' | 'verified';

/** Tidies what an admin typed and checks it. Returns the row to save, or the first problem. */
export function validatePlace(input: PlaceInput): { ok: true; row: Record<string, unknown> } | { ok: false; error: PlaceError } {
  const trim = (s: string) => s.replace(/\s+/g, ' ').trim();
  const nameTh = trim(input.nameTh);
  const nameEn = trim(input.nameEn);
  if (!input.categoryId) return { ok: false, error: 'category' };
  if (!nameTh && !nameEn) return { ok: false, error: 'name' };
  if (nameTh.length > LIMITS.name || nameEn.length > LIMITS.name) return { ok: false, error: 'length' };
  const hasLat = input.lat !== null && input.lat !== undefined;
  const hasLng = input.lng !== null && input.lng !== undefined;
  if (hasLat !== hasLng) return { ok: false, error: 'location' };
  if (hasLat && (!Number.isFinite(input.lat) || !Number.isFinite(input.lng) || Math.abs(input.lat!) > 90 || Math.abs(input.lng!) > 180)) {
    return { ok: false, error: 'location' };
  }
  const phones = input.phones.map(trim).filter(Boolean);
  if (phones.length > LIMITS.phones || !phones.every(isValidPhone)) return { ok: false, error: 'phones' };
  const url = input.url.trim();
  if (url && (!/^https:\/\/[^\s]+$/.test(url) || url.length > LIMITS.url)) return { ok: false, error: 'url' };
  const address = input.address.trim();
  const hours = input.hours.trim();
  const note = input.note.trim();
  if (address.length > LIMITS.address || hours.length > LIMITS.hours || note.length > LIMITS.note) return { ok: false, error: 'length' };
  const verified = input.verifiedAt.trim();
  if (verified && !/^\d{4}-\d{2}-\d{2}$/.test(verified)) return { ok: false, error: 'verified' };
  return {
    ok: true,
    row: {
      category_id: input.categoryId,
      name_th: nameTh || null,
      name_en: nameEn || null,
      lat: hasLat ? input.lat : null,
      lng: hasLng ? input.lng : null,
      phones,
      address,
      hours,
      url: url || null,
      note,
      verified_at: verified || null,
    },
  };
}

export type ListedPlace = ExplorePlace & { distance: number | null };

/**
 * What the Explore list shows: published places of the chosen category (or all), matching the search in either
 * language, nearest first. Places without a location (national numbers) come first, in name order.
 */
export function listPlaces(
  places: ExplorePlace[],
  opts: { categoryId: string | null; query: string; here: { lat: number; lng: number } | null; lang: 'th' | 'en' }
): ListedPlace[] {
  const q = opts.query.trim().toLowerCase();
  return places
    .filter((p) => p.published && (!opts.categoryId || p.category_id === opts.categoryId))
    .filter((p) => !q || [p.name_th, p.name_en, p.address, ...p.phones].some((v) => (v ?? '').toLowerCase().includes(q)))
    .map((p) => ({
      ...p,
      distance: opts.here && p.lat !== null && p.lng !== null ? haversine(opts.here.lat, opts.here.lng, p.lat, p.lng) : null,
    }))
    .sort((a, b) => {
      const aNo = a.lat === null;
      const bNo = b.lat === null;
      if (aNo !== bNo) return aNo ? -1 : 1;
      if (a.distance !== null && b.distance !== null && a.distance !== b.distance) return a.distance - b.distance;
      return placeName(a, opts.lang).localeCompare(placeName(b, opts.lang), opts.lang);
    });
}

/** Text for the share sheet: name, phones, address and a map link. */
export function shareText(p: ExplorePlace, lang: 'th' | 'en'): string {
  const lines = [placeName(p, lang)];
  if (p.phones.length) lines.push(p.phones.join(', '));
  if (p.address) lines.push(p.address);
  if (p.lat !== null && p.lng !== null) lines.push(`https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`);
  return lines.join('\n');
}

export type ExploreCache = { fetchedAt: number; categories: ExploreCategory[]; places: ExplorePlace[] };

/** Reads the copy stored on the phone; anything unreadable counts as no copy. */
export function parseCache(raw: string | null): ExploreCache | null {
  if (!raw) return null;
  try {
    const c = JSON.parse(raw) as ExploreCache;
    if (typeof c.fetchedAt !== 'number' || !Array.isArray(c.categories) || !Array.isArray(c.places)) return null;
    return c;
  } catch {
    return null;
  }
}
export const cacheIsStale = (c: ExploreCache | null, now: number) => !c || now - c.fetchedAt > CACHE_MAX_AGE_MS;
