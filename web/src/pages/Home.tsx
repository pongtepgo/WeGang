import type { Session } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';
import { signIn, signOut } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { listMyTrips, type MyTrip } from '../lib/loadMember';
import { Link } from '../lib/router';
import { supabase } from '../lib/supabase';

export function Home({ session }: { session: Session | null | undefined }) {
  const { t, locale } = useI18n();
  const [trips, setTrips] = useState<MyTrip[] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!supabase || !session) return;
    setError(false);
    listMyTrips(supabase, session.user.id).then(setTrips, () => setError(true));
  }, [session]);

  if (!supabase) return <p className="panel">{t('home.notConfigured')}</p>;
  if (session === undefined) return <p className="panel muted">{t('common.loading')}</p>;
  if (!session) {
    return (
      <div className="panel hero">
        <img className="hero-logo" src="/logo.png" alt="" width="96" height="96" />
        <h1>WeGang</h1>
        <p className="lead">{t('app.tagline')}</p>
        <p className="muted">{t('home.intro')}</p>
        <button className="primary" onClick={signIn}>{t('home.signIn')}</button>
      </div>
    );
  }
  return (
    <div className="panel">
      <div className="row">
        <h1>{t('home.myTrips')}</h1>
        <button className="link" onClick={signOut}>{t('home.signOut')}</button>
      </div>
      {error && <p className="error">{t('common.error')}</p>}
      {!trips && !error && <p className="muted">{t('common.loading')}</p>}
      {trips && trips.length === 0 && <p className="muted">{t('home.empty')}</p>}
      <ul className="trip-list">
        {trips?.map((trip) => (
          <li key={trip.id}>
            <Link to={`/trip/${trip.id}`}>
              <strong>{trip.name}</strong>
              <span className="muted">
                {new Date(trip.createdAt).toLocaleDateString(locale, { dateStyle: 'medium' })}
                {!trip.mine && ` · ${t('home.shared')}`}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
