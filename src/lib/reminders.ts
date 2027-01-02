// Departure reminders. The owner sets a departure time and how long before it to remind; every phone
// schedules its own local notifications from those two values (no server involved).

/** Choices offered in the app, in minutes before departure (1 day, 3 h, 1 h, 30 min, 10 min). */
export const REMINDER_PRESETS = [1440, 180, 60, 30, 10] as const;
/** The server accepts 1 minute to 14 days, at most 8 values (see supabase/migrations/20270106000000). */
export const MAX_OFFSET_MINUTES = 20160;
export const MAX_OFFSETS = 8;

/** Reads "1440,60,10" (or an array from the server) into distinct valid minutes, longest first. */
export function parseOffsets(value: string | readonly number[] | null | undefined): number[] {
  const parts = typeof value === 'string' ? value.split(',') : Array.from(value ?? []);
  const numbers = parts
    .map((p) => (typeof p === 'string' ? (p.trim() === '' ? NaN : Number(p)) : p))
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= MAX_OFFSET_MINUTES);
  return [...new Set(numbers)].sort((a, b) => b - a).slice(0, MAX_OFFSETS);
}

export const serializeOffsets = (offsets: readonly number[]): string => parseOffsets([...offsets]).join(',');

export type PlannedReminder = { offset: number; fireAt: number };

/** The reminders still to come: a reminder whose time has already passed is dropped. */
export function plannedReminders(departAt: number | null | undefined, offsets: readonly number[], now: number): PlannedReminder[] {
  if (!departAt || departAt <= now) return [];
  return parseOffsets([...offsets])
    .map((offset) => ({ offset, fireAt: departAt - offset * 60_000 }))
    .filter((r) => r.fireAt > now);
}

/** "d" days, "h" hours or "m" minutes, using the largest unit that divides the value evenly. */
export function offsetParts(minutes: number): { unit: 'd' | 'h' | 'm'; n: number } {
  if (minutes % 1440 === 0) return { unit: 'd', n: minutes / 1440 };
  if (minutes % 60 === 0) return { unit: 'h', n: minutes / 60 };
  return { unit: 'm', n: minutes };
}

const PREFIX = 'depart:';
export const reminderId = (tripUuid: string, offset: number) => `${PREFIX}${tripUuid}:${offset}`;
export const isReminderId = (id: string) => id.startsWith(PREFIX);
