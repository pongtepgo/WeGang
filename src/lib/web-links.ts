const WEB_URL = (process.env.EXPO_PUBLIC_WEB_URL ?? '').replace(/\/+$/, '');

/** Public legal pages on the web viewer, opened in the language chosen in the app. Null until EXPO_PUBLIC_WEB_URL is set. */
export const legalUrl = (page: 'terms' | 'privacy' | 'open-data', lang: 'th' | 'en') => (WEB_URL ? `${WEB_URL}/${page}?lang=${lang}` : null);
