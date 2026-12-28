import type { Session } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';
import { supabase } from './supabase';

/** undefined = still checking */
export function useSession(): Session | null | undefined {
  const [session, setSession] = useState<Session | null | undefined>(supabase ? undefined : null);
  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);
  return session;
}

export async function signIn() {
  // Come back to the page we are on (for example a member trip page).
  await supabase?.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.href } });
}

export async function signOut() {
  await supabase?.auth.signOut();
}
