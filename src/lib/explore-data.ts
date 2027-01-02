import type { SupabaseClient } from '@supabase/supabase-js';
import type { SQLiteDatabase } from 'expo-sqlite';
import { getKv, setKv } from '@/db/repo';
import { COVER_BUCKET, parseCache, type ExploreArticle, type ExploreCache, type ExploreCategory, type ExplorePlace } from './explore';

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
  // Live articles only (the database hides drafts and expired ones from the public). At most 200, newest first.
  const { data: articles, error: artErr } = await client
    .from('explore_articles')
    .select('id, kind, title_th, title_en, body_th, body_en, cover_path, source_url, lat, lng, pinned, published, published_at, expires_at, updated_at')
    .eq('published', true)
    .order('published_at', { ascending: false })
    .limit(200);
  // News must never take the useful places down with it (for example before its table exists): keep the old articles.
  const previous = artErr ? ((await readExploreCache(db))?.articles ?? []) : [];
  const cache: ExploreCache = {
    fetchedAt: Date.now(),
    categories: (categories ?? []) as ExploreCategory[],
    places,
    articles: artErr ? previous : ((articles ?? []) as ExploreArticle[]),
  };
  await setKv(db, KV_CACHE, JSON.stringify(cache));
  return cache;
}

/** Public address of a cover picture (the bucket is public). */
export function coverUrl(client: SupabaseClient, path: string | null): string | null {
  return path ? client.storage.from(COVER_BUCKET).getPublicUrl(path).data.publicUrl : null;
}
