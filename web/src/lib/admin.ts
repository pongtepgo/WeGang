import type { SupabaseClient } from '@supabase/supabase-js';
import type { ExploreCategory, ExplorePlace } from '../../../src/lib/explore.ts';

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
