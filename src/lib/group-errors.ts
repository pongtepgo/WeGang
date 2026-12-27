import type { StringKey } from '@/i18n/en';
import { GroupFailure } from '@/sync/groups';

/** Translation key for an error thrown by the group functions. */
export function groupErrorKey(e: unknown, fallback: StringKey = 'group.actionFailed'): StringKey {
  if (e instanceof GroupFailure) {
    switch (e.kind) {
      case 'invalid_invite':
        return 'group.joinInvalid';
      case 'forbidden':
        return 'group.forbidden';
      case 'network':
        return 'group.joinNetwork';
      default:
        return fallback;
    }
  }
  if (e instanceof Error && /network request failed|failed to fetch|timed out/i.test(e.message)) return 'group.joinNetwork';
  return fallback;
}
