import type { Session, User } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { unregisterPushToken } from '@/lib/push';
import { supabase } from '@/lib/supabase';
import { stopSharing } from '@/live/sharing';

WebBrowser.maybeCompleteAuthSession();

type AuthValue = {
  /** False when the Supabase env vars are missing (offline-only mode). */
  configured: boolean;
  loading: boolean;
  session: Session | null;
  user: User | null;
  signInWithGoogle: () => Promise<'signed-in' | 'cancelled'>;
  signOut: () => Promise<void>;
  deleteAccount: () => Promise<{ ok: boolean; message?: string }>;
};

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(supabase !== null);

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session);
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));

    // Only refresh tokens while the app is in the foreground (recommended for React Native).
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') supabase?.auth.startAutoRefresh();
      else supabase?.auth.stopAutoRefresh();
    });
    supabase.auth.startAutoRefresh();

    return () => {
      active = false;
      sub.subscription.unsubscribe();
      appState.remove();
      supabase?.auth.stopAutoRefresh();
    };
  }, []);

  const signInWithGoogle = useCallback(async () => {
    if (!supabase) throw new Error('Supabase is not configured');
    const redirectTo = Linking.createURL('auth/callback');
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo, skipBrowserRedirect: true },
    });
    if (error || !data?.url) throw error ?? new Error('No sign-in URL returned');

    const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
    if (result.type !== 'success') return 'cancelled';

    const returned = new URL(result.url);
    const providerError = returned.searchParams.get('error_description') ?? returned.searchParams.get('error');
    if (providerError) throw new Error(providerError);
    const code = returned.searchParams.get('code');
    if (!code) throw new Error('Sign-in did not return a code');
    const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
    if (exchangeError) throw exchangeError;
    return 'signed-in';
  }, []);


  const deleteAccount = useCallback(async (): Promise<{ ok: boolean; message?: string }> => {
    if (!supabase) return { ok: false, message: 'not_configured' };
    await stopSharing({ optOut: false }).catch(() => undefined);
    await unregisterPushToken(supabase);
    const clientUrl = (supabase as unknown as { supabaseUrl: string }).supabaseUrl;
    const clientKey = (supabase as unknown as { supabaseKey: string }).supabaseKey;
    // Try getSession first; if the token is about to expire, refreshSession will renew it.
    const { data: { session: existing } } = await supabase.auth.getSession();
    let token = existing?.access_token ?? null;
    if (!token) {
      const { data: refreshed, error: refreshErr } = await supabase.auth.refreshSession();
      if (refreshErr || !refreshed?.session?.access_token) {
        return { ok: false, message: `not_authenticated (session=${!!existing} refresh_err=${refreshErr?.message ?? 'none'} url=${clientUrl?.slice(0, 20)})` };
      }
      token = refreshed.session.access_token;
    }
    const res = await fetch(`${clientUrl}/functions/v1/delete-account`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, apikey: clientKey ?? '' },
    });
    if (!res.ok) {
      let msg = `http ${res.status}`;
      try { const j = await res.json() as { message?: string; error?: string }; msg = j.message ?? j.error ?? msg; } catch { /* ignore */ }
      return { ok: false, message: msg };
    }
    await supabase.auth.signOut({ scope: 'local' });
    return { ok: true };
  }, []);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    await stopSharing({ optOut: false }).catch(() => undefined);
    await unregisterPushToken(supabase);
    await supabase.auth.signOut();
  }, []);

  const value = useMemo<AuthValue>(
    () => ({
      configured: supabase !== null,
      loading,
      session,
      user: session?.user ?? null,
      signInWithGoogle,
      signOut,
      deleteAccount,
    }),
    [loading, session, signInWithGoogle, signOut, deleteAccount]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
