import type { SupabaseClient } from '@supabase/supabase-js';
import { COVER_BUCKET, COVER_MAX_BYTES, COVER_MAX_SIDE, coverPathFor, type ExploreArticle, type ExploreCategory, type ExplorePlace } from '../../../src/lib/explore.ts';

export const ROLES = ['super', 'places', 'news', 'market', 'members'] as const;
export type Role = (typeof ROLES)[number];
export type AdminRow = { user_id: string; email: string; display_name: string; roles: Role[] };
export type AdminPlace = ExplorePlace & { created_at: string };

/** Database errors raised by the admin functions, as short codes for the page. */
export function adminErrorCode(e: unknown): string {
  const m = (e as { message?: string })?.message ?? '';
  for (const code of ['not_allowed', 'no_such_user', 'bad_role', 'last_super']) if (m.includes(code)) return code;
  return 'generic';
}

export async function myRoles(c: SupabaseClient): Promise<Role[]> {
  const { data, error } = await c.rpc('my_admin_roles');
  if (error) throw error;
  return (data ?? []) as Role[];
}
export const can = (roles: Role[], role: Role) => roles.includes('super') || roles.includes(role);

export async function listAdmins(c: SupabaseClient): Promise<AdminRow[]> {
  const { data, error } = await c.rpc('admin_list');
  if (error) throw error;
  return (data ?? []) as AdminRow[];
}
export async function grantRole(c: SupabaseClient, email: string, role: Role) {
  const { error } = await c.rpc('admin_grant', { p_email: email, p_role: role });
  if (error) throw error;
}
export async function revokeRole(c: SupabaseClient, userId: string, role: Role) {
  const { error } = await c.rpc('admin_revoke', { p_user: userId, p_role: role });
  if (error) throw error;
}

export async function listCategories(c: SupabaseClient): Promise<ExploreCategory[]> {
  const { data, error } = await c.from('explore_categories').select('id, key, name_th, name_en, icon, color, position, is_active').order('position');
  if (error) throw error;
  return (data ?? []) as ExploreCategory[];
}
export async function saveCategory(c: SupabaseClient, id: string | null, row: Partial<ExploreCategory>) {
  const { error } = id ? await c.from('explore_categories').update(row).eq('id', id) : await c.from('explore_categories').insert(row);
  if (error) throw error;
}

export async function listAdminPlaces(c: SupabaseClient): Promise<AdminPlace[]> {
  const out: AdminPlace[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await c.from('explore_places').select('*').order('updated_at', { ascending: false }).range(from, from + 999);
    if (error) throw error;
    out.push(...((data ?? []) as AdminPlace[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}
export async function savePlace(c: SupabaseClient, id: string | null, row: Record<string, unknown>, userId: string) {
  const { error } = id
    ? await c.from('explore_places').update(row).eq('id', id)
    : await c.from('explore_places').insert({ ...row, created_by: userId });
  if (error) throw error;
}
export async function setPublished(c: SupabaseClient, id: string, published: boolean) {
  const { error } = await c.from('explore_places').update({ published }).eq('id', id);
  if (error) throw error;
}
export async function deletePlace(c: SupabaseClient, id: string) {
  const { error } = await c.from('explore_places').delete().eq('id', id);
  if (error) throw error;
}

// ─── news ──────────────────────────────────────────────────────────────────────────────────────────

export async function listAdminArticles(c: SupabaseClient): Promise<ExploreArticle[]> {
  const { data, error } = await c.from('explore_articles').select('*').order('pinned', { ascending: false }).order('updated_at', { ascending: false }).limit(500);
  if (error) throw error;
  return (data ?? []) as ExploreArticle[];
}
export async function saveArticle(c: SupabaseClient, id: string, isNew: boolean, row: Record<string, unknown>, userId: string) {
  const { error } = isNew ? await c.from('explore_articles').insert({ ...row, id, created_by: userId }) : await c.from('explore_articles').update(row).eq('id', id);
  if (error) throw error;
}
export async function setArticlePublished(c: SupabaseClient, id: string, published: boolean) {
  const { error } = await c.from('explore_articles').update({ published }).eq('id', id);
  if (error) throw error;
}
export async function deleteArticle(c: SupabaseClient, a: ExploreArticle) {
  const { error } = await c.from('explore_articles').delete().eq('id', a.id);
  if (error) throw error;
  if (a.cover_path) await c.storage.from(COVER_BUCKET).remove([a.cover_path]);
}
export const publicCoverUrl = (c: SupabaseClient, path: string | null) => (path ? c.storage.from(COVER_BUCKET).getPublicUrl(path).data.publicUrl : null);

/** Shrinks a picture to at most 1600 px on the long side as JPEG, lowering quality until it is under 2 MB. */
export async function shrinkCover(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, COVER_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  for (const quality of [0.82, 0.7, 0.55, 0.4]) {
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', quality));
    if (blob && blob.size <= COVER_MAX_BYTES) return blob;
  }
  throw new Error('too_large');
}

/** Uploads a new cover under a new name and returns its path; the old file is removed after the article is saved. */
export async function uploadCover(c: SupabaseClient, articleId: string, blob: Blob): Promise<string> {
  const path = coverPathFor(articleId, Date.now());
  const { error } = await c.storage.from(COVER_BUCKET).upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
  if (error) throw error;
  return path;
}
export async function removeCover(c: SupabaseClient, path: string) {
  await c.storage.from(COVER_BUCKET).remove([path]);
}

// ─── OpenStreetMap import and bulk publishing ──────────────────────────────────────────────────────
/** Saves rows as drafts; rows whose OSM id is already in the list are skipped by the database (no duplicates). */
export async function importDrafts(c: SupabaseClient, rows: Record<string, unknown>[], userId: string): Promise<number> {
  let saved = 0;
  for (let i = 0; i < rows.length; i += 100) {
    const batch = rows.slice(i, i + 100).map((r) => ({ ...r, published: false, source: 'osm', created_by: userId }));
    const { data, error } = await c.from('explore_places').upsert(batch, { onConflict: 'osm_id', ignoreDuplicates: true }).select('id');
    if (error) throw error;
    saved += data?.length ?? 0;
  }
  return saved;
}
export async function setManyPublished(c: SupabaseClient, ids: string[], published: boolean) {
  for (let i = 0; i < ids.length; i += 100) {
    const { error } = await c.from('explore_places').update({ published }).in('id', ids.slice(i, i + 100));
    if (error) throw error;
  }
}
