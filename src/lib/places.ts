import { supabase } from '@/lib/supabase';

export type PlaceHit = { id: string; name: string; address: string; lat: number; lng: number };
export type PlaceSearchProblem = 'sign_in' | 'quota' | 'not_configured' | 'offline' | 'failed';

export class PlaceSearchFailure extends Error {
  problem: PlaceSearchProblem;
  constructor(problem: PlaceSearchProblem) {
    super(problem);
    this.problem = problem;
  }
}

/**
 * Searches Google Places through the "places-search" Edge Function (the Google key stays on the server;
 * the function counts searches per person and per month to stay inside the free quota).
 */
export async function searchPlaces(
  query: string,
  lang: 'th' | 'en',
  near?: { lat: number; lng: number } | null
): Promise<PlaceHit[]> {
  if (!supabase) throw new PlaceSearchFailure('not_configured');
  const { data: session } = await supabase.auth.getSession();
  if (!session.session) throw new PlaceSearchFailure('sign_in');

  const { data, error } = await supabase.functions.invoke('places-search', {
    body: { query, lang, lat: near?.lat, lng: near?.lng },
  });
  if (error) {
    let code = '';
    const response = (error as { context?: { json?: () => Promise<{ error?: string }> } }).context;
    if (response?.json) code = (await response.json().catch(() => ({ error: '' })))?.error ?? '';
    if (code === 'quota') throw new PlaceSearchFailure('quota');
    if (code === 'search_not_configured') throw new PlaceSearchFailure('not_configured');
    if (code === 'not_authenticated') throw new PlaceSearchFailure('sign_in');
    if (!response && /fetch|network/i.test(error.message ?? '')) throw new PlaceSearchFailure('offline');
    throw new PlaceSearchFailure('failed');
  }
  return ((data as { places?: PlaceHit[] } | null)?.places ?? []).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
}
