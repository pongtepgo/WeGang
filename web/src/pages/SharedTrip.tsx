import { useCallback, useEffect, useState } from 'react';
import { TripView } from '../components/TripView';
import { useI18n } from '../lib/i18n';
import { loadSharedTrip, NotFoundError, type SharedTrip as Shared } from '../lib/loadShared';
import { useNow } from '../lib/useNow';

export function SharedTrip({ token }: { token: string }) {
  const { t } = useI18n();
  const now = useNow();
  const [data, setData] = useState<Shared | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'notFound' | 'error'>('loading');

  const load = useCallback(async () => {
    try {
      setData(await loadSharedTrip(token, t('trip.unknown')));
      setState('ok');
    } catch (e) {
      setState(e instanceof NotFoundError ? 'notFound' : 'error');
    }
  }, [token, t]);

  useEffect(() => {
    if (!/^[0-9a-f]{64}$/.test(token)) {
      setState('notFound');
      return;
    }
    load();
  }, [token, load]);

  // Photo and video links expire after an hour: reload a little before that.
  useEffect(() => {
    if (!data) return;
    const id = setTimeout(load, Math.max(60_000, data.urlsExpireAt - Date.now() - 5 * 60_000));
    return () => clearTimeout(id);
  }, [data, load]);

  if (state === 'notFound') return <p className="panel">{t('trip.notFound')}</p>;
  if (state === 'error') return <div className="panel"><p className="error">{t('common.error')}</p><button onClick={load}>{t('common.retry')}</button></div>;
  if (!data) return <p className="panel muted">{t('common.loading')}</p>;
  const notice = (
    <p className="notice">
      🔗 {t('trip.public')}
      {!data.showRoutes ? ` · ${t('trip.routesHidden')}` : data.trimmedEnds ? ` · ${t('trip.routeEndsHidden')}` : ''}
      {data.showPlan ? ` · ${t('trip.planShown')}` : ''}
    </p>
  );
  return <TripView data={data} now={now} notice={notice} />;
}
