// Place search rules shared by the Edge Function (Deno) and the Node tests. No imports.

/** Searches one person can run per day, and in total per month. Text Search Pro is free up to 5,000 per month. */
export const PLACES_DAY_CAP = 30;
export const PLACES_MONTH_CAP = 4000;
export const MAX_QUERY_LENGTH = 120;
export const MAX_RESULTS = 8;
/** These fields make the request a "Text Search Pro" request (5,000 free per month). Do not add fields from higher tiers. */
export const FIELD_MASK = 'places.id,places.displayName,places.formattedAddress,places.location';

export type PlaceResult = { id: string; name: string; address: string; lat: number; lng: number };

/** Trims and collapses whitespace; null when the text is too short, too long or has control characters. */
export function cleanQuery(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(raw.replace(/\s/g, ' '))) return null;
  const q = raw.replace(/\s+/g, ' ').trim();
  return q.length >= 2 && q.length <= MAX_QUERY_LENGTH ? q : null;
}

export const cleanLang = (raw: unknown): 'th' | 'en' => (raw === 'th' ? 'th' : 'en');

const validCoord = (lat: unknown, lng: unknown): lat is number =>
  typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

/** Request body for places:searchText. `bias` (where the map is) only nudges the ranking; it does not limit results. */
export function buildSearchBody(query: string, lang: 'th' | 'en', bias?: { lat?: unknown; lng?: unknown }) {
  const body: Record<string, unknown> = { textQuery: query, languageCode: lang, pageSize: MAX_RESULTS };
  if (bias && validCoord(bias.lat, bias.lng)) {
    body.locationBias = { circle: { center: { latitude: bias.lat, longitude: bias.lng as number }, radius: 50000 } };
  }
  return body;
}

/** Google's response -> what the app needs. Places without a position are dropped. */
export function mapPlaces(json: unknown): PlaceResult[] {
  const places = (json as { places?: unknown[] } | null)?.places;
  if (!Array.isArray(places)) return [];
  const out: PlaceResult[] = [];
  for (const p of places as Record<string, any>[]) {
    const lat = p?.location?.latitude;
    const lng = p?.location?.longitude;
    if (!validCoord(lat, lng)) continue;
    out.push({
      id: String(p.id ?? ''),
      name: String(p.displayName?.text ?? '').slice(0, 120) || String(p.formattedAddress ?? '').slice(0, 120),
      address: String(p.formattedAddress ?? '').slice(0, 240),
      lat,
      lng: lng as number,
    });
    if (out.length >= MAX_RESULTS) break;
  }
  return out;
}
