// Pure rules for live location sharing (Phase 4). No native modules, so they run in Node tests.

/** How often a position is sent while sharing. */
export const LIVE_INTERVAL_MS = 30_000;
/** Sharing stops by itself after this long, in case someone forgets to turn it off. */
export const LIVE_MAX_DURATION_MS = 12 * 60 * 60 * 1000;
/** Positions newer than this are shown normally; older ones are faded. */
export const LIVE_FRESH_MS = 10 * 60 * 1000;
/** Positions older than this are not shown at all. */
export const LIVE_HIDE_MS = 24 * 60 * 60 * 1000;
/** Fixes less accurate than this (metres) are not sent. */
export const LIVE_MAX_ACCURACY_M = 200;
/** Location fixes can arrive a little early; accept them within this margin of the interval. */
const SEND_TOLERANCE_MS = 3_000;

export type Freshness = 'fresh' | 'stale' | 'hidden';

export function freshness(updatedAt: number, now: number): Freshness {
  const age = now - updatedAt;
  if (age > LIVE_HIDE_MS) return 'hidden';
  if (age > LIVE_FRESH_MS) return 'stale';
  return 'fresh';
}

export function isExpired(startedAt: number, now: number): boolean {
  return now - startedAt >= LIVE_MAX_DURATION_MS;
}

export function shouldSend(lastSentAt: number | null, now: number): boolean {
  return lastSentAt === null || now - lastSentAt >= LIVE_INTERVAL_MS - SEND_TOLERANCE_MS || now < lastSentAt;
}

export type Fix = {
  timestamp: number;
  coords: { latitude: number; longitude: number; accuracy: number | null; heading: number | null; speed: number | null };
};

/** The newest fix that is accurate enough, or null. */
export function pickFix<T extends Fix>(fixes: readonly T[]): T | null {
  let best: T | null = null;
  for (const f of fixes) {
    if (f.coords.accuracy !== null && f.coords.accuracy > LIVE_MAX_ACCURACY_M) continue;
    if (!best || f.timestamp > best.timestamp) best = f;
  }
  return best;
}

/** Whether opening a group trip should start sharing by itself. */
export function shouldAutoStart(input: {
  signedIn: boolean;
  isGroup: boolean;
  onServer: boolean;
  accessLost: boolean;
  sharingTripUuid: string | null;
  optedOut: boolean;
  foregroundGranted: boolean;
}): boolean {
  return (
    input.signedIn &&
    input.isGroup &&
    input.onServer &&
    !input.accessLost &&
    input.sharingTripUuid === null &&
    !input.optedOut &&
    input.foregroundGranted
  );
}

/** "Updated" label parts: minutes or hours since the position was sent. */
export function ageParts(updatedAt: number, now: number): { unit: 'now' | 'min' | 'hour'; n: number } {
  const minutes = Math.floor(Math.max(0, now - updatedAt) / 60_000);
  if (minutes < 1) return { unit: 'now', n: 0 };
  if (minutes < 60) return { unit: 'min', n: minutes };
  return { unit: 'hour', n: Math.floor(minutes / 60) };
}
