import type { SupabaseClient } from '@supabase/supabase-js';
import type { SQLiteDatabase } from 'expo-sqlite';
import { getKv, setKv } from '@/db/repo';
import { parseCache, type ExploreCache, type ExploreCategory, type ExplorePlace } from './explore';

const KV_CACHE = 'explore.cache';
const PAGE = 1000;

export async function readExploreCache(db: SQLiteDatabase): Promise<ExploreCache | null> {
  return parseCache(await getKv(db, KV_CACHE));
}

/** Downloads every active category and published place (public data, no sign-in needed) and keeps a copy on the phone. */
export async function refreshExplore(db: SQLiteDatabase, client: SupabaseClient): Promise<ExploreCache> {
  const { data: categories, error: catErr } = await client
    .from('explore_categories')
    .select('id, key, name_th, name_en, icon, color, position, is_active')
    .eq('is_active', true)
    .order('position');
  if (catErr) throw catErr;
  const places: ExplorePlace[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await client
      .from('explore_places')
      .select('id, category_id, name_th, name_en, lat, lng, phones, address, hours, url, note, verified_at, published, source, updated_at')
      .eq('published', true)
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) throw error;
    places.push(...((data ?? []) as ExplorePlace[]));
    if (!data || data.length < PAGE) break;
  }
  const cache: ExploreCache = { fetchedAt: Date.now(), categories: (categories ?? []) as ExploreCategory[], places };
  await setKv(db, KV_CACHE, JSON.stringify(cache));
  return cache;
}
