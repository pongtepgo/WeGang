// Profile picture rules. The picture is either one the person uploaded (private bucket, own folder)
// or the Google account picture; with neither, the app shows the first letter of the name.
export const AVATAR_BUCKET = 'avatars';
/** Same as the bucket's limit (5 MB). */
export const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
export const avatarPathFor = (userId: string) => `${userId}/avatar.jpg`;

export type AvatarProfile = { avatar_url?: string | null; avatar_path?: string | null };

/** Which picture to show: the uploaded one wins over the Google one. */
export function avatarSource(profile: AvatarProfile | null | undefined): 'custom' | 'google' | 'none' {
  if (profile?.avatar_path) return 'custom';
  if (profile?.avatar_url && /^https:\/\//.test(profile.avatar_url)) return 'google';
  return 'none';
}

/** One letter for the placeholder circle: first letter of the name, else of the email, else "?". */
export function avatarInitial(name: string | null | undefined, email: string | null | undefined): string {
  const from = (name ?? '').trim() || (email ?? '').trim();
  const first = Array.from(from)[0];
  return first ? first.toUpperCase() : '?';
}
