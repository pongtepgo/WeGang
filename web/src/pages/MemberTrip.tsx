import type { Session } from '@supabase/supabase-js';
import { useCallback, useEffect, useState } from 'react';
import { TripView } from '../components/TripView';
import { signIn } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { loadLive, loadMemberTrip, NoAccessError } from '../lib/loadMember';
import { Link } from '../lib/router';
import { supabase } from '../lib/supabase';
import type { TripData } from '../lib/types';
import { useNow } from '../lib/useNow';

const LIVE_REFRESH_MS = 30_000;

export function MemberTrip({ tripId, session }: { tripId: string; session: Session | null | undefined }) {
  const { t } = useI18n();
  const now = useNow();
  const [data, setData] = useState<TripData | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'noAccess' | 'error'>('loading');

  const load = useCallback(async () => {
    if (!supabase || !session) return;
    try {
      const d = await loadMemberTrip(supabase, tripId, session.user.id, { you: t('trip.you'), unknown: t('trip.unknown') });
      setData(d);
      setState('ok');
    } catch (e) {
      setState(e instanceof NoAccessError ? 'noAccess' : 'error');
    }
  }, [tripId, session, t]);

  useEffect(() => {
    load();
  }, [load]);

  // Live positions every 30 s; everything again shortly before photo links expire.
  useEffect(() => {
    if (!supabase || state !== 'ok') return;
    const client = supabase;
    const id = setInterval(async () => {
      if (data && Date.now() > data.urlsExpireAt - 5 * 60_000) return load();
      try {
        const live = await loadLive(client, tripId);
        setData((d) => (d ? { ...d, live } : d));
      } catch {
        // offline: keep the last positions
      }
    }, LIVE_REFRESH_MS);
    return () => clearInterval(id);
  }, [state, tripId, data, load]);

  const back = <Link to="/" className="back">{t('trip.back')}</Link>;
  if (session === undefined) return <p className="panel muted">{t('common.loading')}</p>;
  if (!session) {
    return (
      <div className="panel">
        <p>{t('trip.signInToView')}</p>
        <button className="primary" onClick={signIn}>{t('home.signIn')}</button>
      </div>
    );
  }
  if (!/^[0-9a-f-]{32,36}$/i.test(tripId) || state === 'noAccess') return <div className="panel">{back}<p>{t('trip.noAccess')}</p></div>;
  if (state === 'error') return <div className="panel">{back}<p className="error">{t('common.error')}</p><button onClick={load}>{t('common.retry')}</button></div>;
  if (!data) return <p className="panel muted">{t('common.loading')}</p>;
  return <TripView data={data} now={now} top={back} />;
}
