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

export type ExploreCache = { fetchedAt: number; categories: ExploreCategory[]; places: ExplorePlace[]; articles: ExploreArticle[] };

/** Reads the copy stored on the phone; anything unreadable counts as no copy. */
export function parseCache(raw: string | null): ExploreCache | null {
  if (!raw) return null;
  try {
    const c = JSON.parse(raw) as ExploreCache;
    if (typeof c.fetchedAt !== 'number' || !Array.isArray(c.categories) || !Array.isArray(c.places)) return null;
    // Copies saved before news existed have no articles.
    return { ...c, articles: Array.isArray(c.articles) ? c.articles : [] };
  } catch {
    return null;
  }
}
export const cacheIsStale = (c: ExploreCache | null, now: number) => !c || now - c.fetchedAt > CACHE_MAX_AGE_MS;

// ─── OpenStreetMap search (admin page) ─────────────────────────────────────────────────────────────
// Nominatim usage policy: at most 1 request per second, only when the admin presses Search (no search-as-you-type),
// identify the site (Referer), show attribution. https://operations.osmfoundation.org/policies/nominatim/
export const NOMINATIM_DEFAULT_URL = 'https://nominatim.openstreetmap.org';
export const NOMINATIM_MIN_INTERVAL_MS = 1100;

export function nominatimSearchUrl(base: string, query: string, lang: 'th' | 'en'): string {
  const params = new URLSearchParams({
    format: 'jsonv2', q: query.trim(), countrycodes: 'th', addressdetails: '0', extratags: '1', namedetails: '1', limit: '5', 'accept-language': lang,
  });
  return `${base.replace(/\/+$/, '')}/search?${params}`;
}

export type NominatimResult = {
  osm_type?: string;
  osm_id?: number;
  lat?: string;
  lon?: string;
  name?: string;
  display_name?: string;
  namedetails?: Record<string, string> | null;
  extratags?: Record<string, string> | null;
};

export type OsmFill = {
  osmId: string | null;
  nameTh: string;
  nameEn: string;
  lat: number | null;
  lng: number | null;
  phones: string[];
  address: string;
  hours: string;
  url: string;
};

const hasThai = (s: string) => /[\u0E00-\u0E7F]/.test(s);

/** Turns one search result into form values. The admin checks and edits them before saving. */
export function fromNominatim(r: NominatimResult): OsmFill {
  const names = r.namedetails ?? {};
  const tags = r.extratags ?? {};
  const plain = (names.name ?? r.name ?? '').trim();
  const nameTh = (names['name:th'] ?? (hasThai(plain) ? plain : '')).trim();
  const nameEn = (names['name:en'] ?? (!hasThai(plain) ? plain : '')).trim();
  const lat = Number(r.lat);
  const lng = Number(r.lon);
  const located = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  const phones = [tags.phone, tags['contact:phone'], tags.mobile, tags['contact:mobile']]
    .filter((v): v is string => typeof v === 'string')
    .flatMap((v) => v.split(/[;,]/))
    .map((v) => v.trim())
    .filter((v, i, all) => isValidPhone(v) && all.indexOf(v) === i)
    .slice(0, LIMITS.phones);
  const site = (tags.website ?? tags['contact:website'] ?? '').trim();
  const typeLetter = r.osm_type === 'node' || r.osm_type === 'way' || r.osm_type === 'relation' ? r.osm_type : null;
  return {
    osmId: typeLetter && Number.isInteger(r.osm_id) ? `${typeLetter}/${r.osm_id}` : null,
    nameTh: nameTh.slice(0, LIMITS.name),
    nameEn: nameEn.slice(0, LIMITS.name),
    lat: located ? Number(lat.toFixed(6)) : null,
    lng: located ? Number(lng.toFixed(6)) : null,
    phones,
    address: (r.display_name ?? '').trim().slice(0, LIMITS.address),
    hours: (tags.opening_hours ?? '').trim().slice(0, LIMITS.hours),
    url: /^https:\/\/\S+$/.test(site) && site.length <= LIMITS.url ? site : '',
  };
}

// ─── news and place ideas (part B) ─────────────────────────────────────────────────────────────────
export type ArticleKind = 'news' | 'idea';
export type ExploreArticle = {
  id: string;
  kind: ArticleKind;
  title_th: string;
  title_en: string | null;
  body_th: string;
  body_en: string | null;
  cover_path: string | null;
  source_url: string | null;
  lat: number | null;
  lng: number | null;
  pinned: boolean;
  published: boolean;
  published_at: string | null;
  expires_at: string | null;
  updated_at: string;
};
export const ARTICLE_LIMITS = { title: 150, body: 10000, url: 300 } as const;
export const COVER_MAX_BYTES = 2 * 1024 * 1024;
export const COVER_MAX_SIDE = 1600;
export const COVER_BUCKET = 'explore-media';
/** A new name for every upload, so phones never show an old cached picture. */
export const coverPathFor = (articleId: string, now: number, ext: 'jpg' | 'png' | 'webp' = 'jpg') => `articles/${articleId}-${now}.${ext}`;

export const articleTitle = (a: Pick<ExploreArticle, 'title_th' | 'title_en'>, lang: 'th' | 'en') => (lang === 'en' && a.title_en ? a.title_en : a.title_th);
export const articleBody = (a: Pick<ExploreArticle, 'body_th' | 'body_en'>, lang: 'th' | 'en') => (lang === 'en' && a.body_en ? a.body_en : a.body_th);

export type ArticleInput = {
  kind: string;
  titleTh: string;
  titleEn: string;
  bodyTh: string;
  bodyEn: string;
  sourceUrl: string;
  lat: number | null;
  lng: number | null;
  pinned: boolean;
  expiresAt: string; // yyyy-mm-dd or empty; the article goes away at the end of that day (Thai time)
};
export type ArticleError = 'kind' | 'title' | 'body' | 'length' | 'url' | 'location' | 'expires';

export function validateArticle(input: ArticleInput): { ok: true; row: Record<string, unknown> } | { ok: false; error: ArticleError } {
  if (input.kind !== 'news' && input.kind !== 'idea') return { ok: false, error: 'kind' };
  const titleTh = input.titleTh.replace(/\s+/g, ' ').trim();
  const titleEn = input.titleEn.replace(/\s+/g, ' ').trim();
  const bodyTh = input.bodyTh.trim();
  const bodyEn = input.bodyEn.trim();
  if (!titleTh) return { ok: false, error: 'title' };
  if (!bodyTh) return { ok: false, error: 'body' };
  if (titleTh.length > ARTICLE_LIMITS.title || titleEn.length > ARTICLE_LIMITS.title || bodyTh.length > ARTICLE_LIMITS.body || bodyEn.length > ARTICLE_LIMITS.body) {
    return { ok: false, error: 'length' };
  }
  const url = input.sourceUrl.trim();
  if (url && (!/^https:\/\/\S+$/.test(url) || url.length > ARTICLE_LIMITS.url)) return { ok: false, error: 'url' };
  const hasLat = input.lat !== null;
  if (hasLat !== (input.lng !== null)) return { ok: false, error: 'location' };
  if (hasLat && (!Number.isFinite(input.lat) || !Number.isFinite(input.lng) || Math.abs(input.lat!) > 90 || Math.abs(input.lng!) > 180)) return { ok: false, error: 'location' };
  const expires = input.expiresAt.trim();
  if (expires && !/^\d{4}-\d{2}-\d{2}$/.test(expires)) return { ok: false, error: 'expires' };
  return {
    ok: true,
    row: {
      kind: input.kind,
      title_th: titleTh,
      title_en: titleEn || null,
      body_th: bodyTh,
      body_en: bodyEn || null,
      source_url: url || null,
      lat: hasLat ? input.lat : null,
      lng: hasLat ? input.lng : null,
      pinned: input.pinned,
      // End of the chosen day in Thailand (UTC+7).
      expires_at: expires ? `${expires}T23:59:59+07:00` : null,
    },
  };
}

/** What the app lists: published, not expired, optionally one kind; pinned first, then newest. */
export function listArticles(articles: ExploreArticle[], opts: { kind: ArticleKind | null; now: number }): ExploreArticle[] {
  return articles
    .filter((a) => a.published && (!a.expires_at || Date.parse(a.expires_at) > opts.now) && (!opts.kind || a.kind === opts.kind))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || Date.parse(b.published_at ?? b.updated_at) - Date.parse(a.published_at ?? a.updated_at));
}
