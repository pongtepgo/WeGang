/** Same colours and order as the app (src/lib/members.ts), so everyone has the same colour everywhere. */
export const MEMBER_COLORS = ['#2f6fdb', '#e8590c', '#2f9e44', '#ae3ec9', '#d6336c', '#0c8599', '#e67700', '#5f3dc4'];
export const colorAt = (index: number) => MEMBER_COLORS[index % MEMBER_COLORS.length];
export const hex = (id: string) => id.replace(/-/g, '').toLowerCase();

export function initialOf(name: string): string {
  const trimmed = name.trim();
  return trimmed ? Array.from(trimmed)[0].toUpperCase() : '?';
}
