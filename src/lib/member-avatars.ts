import { useEffect, useState } from 'react';
import type { TripMember } from '@/db/types';
import { AVATAR_BUCKET, avatarSource } from './avatar';
import { supabase } from './supabase';

export type AvatarImage = { uri: string; cacheKey: string };

// Signed links last an hour; keep them for 50 minutes so a screen reopened soon does not ask again.
const SIGN_SECONDS = 3600;
const KEEP_MS = 50 * 60 * 1000;
const signed = new Map<string, { url: string; until: number }>();

/**
 * Pictures for a member list: the uploaded picture (signed link, readable by trip friends) or the Google picture.
 * The cache key is the file path, so a picture seen once still shows from the phone's cache when offline.
 */
export function useMemberAvatars(members: Pick<TripMember, 'user_id' | 'avatar_url' | 'avatar_path'>[]): Map<string, AvatarImage> {
  const [images, setImages] = useState<Map<string, AvatarImage>>(new Map());
  const key = members.map((m) => `${m.user_id}:${m.avatar_path ?? ''}:${m.avatar_url ?? ''}`).join('|');
  useEffect(() => {
    let active = true;
    (async () => {
      const now = Date.now();
      const paths = members.map((m) => m.avatar_path).filter((p): p is string => !!p && !((signed.get(p)?.until ?? 0) > now));
      if (supabase && paths.length > 0) {
        try {
          const { data } = await supabase.storage.from(AVATAR_BUCKET).createSignedUrls([...new Set(paths)], SIGN_SECONDS);
          for (const row of data ?? []) if (row.path && row.signedUrl) signed.set(row.path, { url: row.signedUrl, until: now + KEEP_MS });
        } catch {
          // Offline: the cache key below still finds pictures seen before.
        }
      }
      const out = new Map<string, AvatarImage>();
      for (const m of members) {
        const source = avatarSource(m);
        if (source === 'custom' && m.avatar_path) {
          out.set(m.user_id, { uri: signed.get(m.avatar_path)?.url ?? '', cacheKey: m.avatar_path });
        } else if (source === 'google' && m.avatar_url) {
          out.set(m.user_id, { uri: m.avatar_url, cacheKey: m.avatar_url });
        }
      }
      if (active) setImages(out);
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return images;
}
