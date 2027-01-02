import type { SupabaseClient } from '@supabase/supabase-js';
import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { AVATAR_BUCKET, MAX_AVATAR_BYTES, avatarPathFor, avatarSource, type AvatarProfile } from './avatar';

export type PickResult = 'done' | 'cancelled' | 'denied' | 'too-large';

/** Lets the person pick and crop a square picture, uploads it to their own folder and saves the path on the profile. */
export async function pickAndUploadAvatar(client: SupabaseClient, userId: string): Promise<PickResult> {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) return 'denied';
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: [1, 1],
    quality: 0.6,
  });
  if (result.canceled || result.assets.length === 0) return 'cancelled';
  const file = new File(result.assets[0].uri);
  if ((file.size ?? 0) > MAX_AVATAR_BYTES) return 'too-large';
  const path = avatarPathFor(userId);
  const { error } = await client.storage.from(AVATAR_BUCKET).upload(path, await file.bytes(), { contentType: 'image/jpeg', upsert: true });
  if (error) throw error;
  const { error: saveError } = await client.from('profiles').update({ avatar_path: path }).eq('id', userId);
  if (saveError) throw saveError;
  return 'done';
}

/** Goes back to the Google picture (or the letter placeholder): clears the path, then deletes the file. */
export async function removeAvatar(client: SupabaseClient, userId: string): Promise<void> {
  const { error } = await client.from('profiles').update({ avatar_path: null }).eq('id', userId);
  if (error) throw error;
  await client.storage.from(AVATAR_BUCKET).remove([avatarPathFor(userId)]);
}

/** Address to show: a one-hour signed link for the uploaded picture, or the Google picture. Null when there is none. */
export async function avatarUrl(client: SupabaseClient, profile: AvatarProfile | null): Promise<string | null> {
  const source = avatarSource(profile);
  if (source === 'google') return profile?.avatar_url ?? null;
  if (source === 'custom' && profile?.avatar_path) {
    const { data } = await client.storage.from(AVATAR_BUCKET).createSignedUrl(profile.avatar_path, 3600);
    return data?.signedUrl ?? null;
  }
  return null;
}
