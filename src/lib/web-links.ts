const WEB_URL = (process.env.EXPO_PUBLIC_WEB_URL ?? '').replace(/\/+$/, '');

/** Public legal pages on the web viewer. Null until EXPO_PUBLIC_WEB_URL is set. */
export const legalUrl = (page: 'terms' | 'privacy') => (WEB_URL ? `${WEB_URL}/${page}` : null);
