import { getLocales } from 'expo-localization';
import { useSQLiteContext } from 'expo-sqlite';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { getKv, setKv } from '@/db/repo';
import { en, type StringKey } from './en';
import { th } from './th';

export type Lang = 'th' | 'en';
export type LangPreference = 'system' | Lang;

const dictionaries: Record<Lang, Record<StringKey, string>> = { en, th };
const KV_KEY = 'language';

function systemLang(): Lang {
  return getLocales()[0]?.languageCode === 'th' ? 'th' : 'en';
}

type Vars = Record<string, string | number>;
type I18nValue = {
  lang: Lang;
  preference: LangPreference;
  setPreference: (p: LangPreference) => void;
  t: (key: StringKey, vars?: Vars) => string;
};

const I18nContext = createContext<I18nValue | null>(null);

/** Current language, or Thai when used outside the provider (for example in an error screen). */
export function useLang(): Lang {
  return useContext(I18nContext)?.lang ?? 'th';
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const db = useSQLiteContext();
  const [preference, setPreferenceState] = useState<LangPreference>('th');

  useEffect(() => {
    getKv(db, KV_KEY).then((v) => {
      // Nothing saved yet (first launch): Thai. 'system' stays available in Settings for people who choose it.
      if (v === 'th' || v === 'en' || v === 'system') setPreferenceState(v);
    });
  }, [db]);

  const setPreference = useCallback(
    (p: LangPreference) => {
      setPreferenceState(p);
      setKv(db, KV_KEY, p);
    },
    [db]
  );

  const value = useMemo<I18nValue>(() => {
    const lang = preference === 'system' ? systemLang() : preference;
    const t = (key: StringKey, vars?: Vars) => {
      let text = dictionaries[lang][key] ?? en[key] ?? key;
      if (vars) {
        for (const [name, v] of Object.entries(vars)) text = text.split(`{${name}}`).join(String(v));
      }
      return text;
    };
    return { lang, preference, setPreference, t };
  }, [preference, setPreference]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside I18nProvider');
  return ctx;
}
