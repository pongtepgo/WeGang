import type { TripMember } from '@/db/types';

/** Distinct, readable colours for up to 8 people; more wrap around. */
export const MEMBER_COLORS = ['#2f6fdb', '#e8590c', '#2f9e44', '#ae3ec9', '#d6336c', '#0c8599', '#e67700', '#5f3dc4'];
const SOLO_COLOR = MEMBER_COLORS[0];

/** user id as stored locally: 32 hex characters, no dashes */
export const normalizeUserId = (id: string | null | undefined) => (id ? id.replace(/-/g, '').toLowerCase() : null);

export type MemberView = {
  /** null = me */
  authorId: string | null;
  name: string;
  color: string;
  role: TripMember['role'] | 'me';
  avatarUrl: string | null;
};

/**
 * Colours follow the order of the member list (owner first, then by join date, former members last),
 * so everyone keeps the same colour on every phone for as long as the list is stable.
 */
export function buildMemberViews(members: TripMember[], myUserId: string | null | undefined, labels: { you: string; unknown: string }): Map<string | null, MemberView> {
  const me = normalizeUserId(myUserId);
  const views = new Map<string | null, MemberView>();
  members.forEach((m, index) => {
    const isMe = me !== null && m.user_id === me;
    views.set(isMe ? null : m.user_id, {
      authorId: isMe ? null : m.user_id,
      name: isMe ? labels.you : m.display_name || labels.unknown,
      color: MEMBER_COLORS[index % MEMBER_COLORS.length],
      role: isMe ? 'me' : m.role,
      avatarUrl: m.avatar_url,
    });
  });
  if (!views.has(null)) {
    views.set(null, { authorId: null, name: labels.you, color: SOLO_COLOR, role: 'me', avatarUrl: null });
  }
  return views;
}

/** Looks up an author; unknown people (not in the cache yet) get a neutral view. */
export function viewFor(views: Map<string | null, MemberView>, authorId: string | null, unknown: string): MemberView {
  return views.get(authorId) ?? { authorId, name: unknown, color: '#868e96', role: 'former', avatarUrl: null };
}

export function initialOf(name: string): string {
  const trimmed = name.trim();
  return trimmed ? Array.from(trimmed)[0].toUpperCase() : '?';
}
