import { useMemo, useState, type ReactNode } from 'react';
import { ageParts } from '../../../src/live/logic.ts';
import { directionsUrl, PLAN_KIND_STYLE, plannedDistance, planProgress } from '../../../src/lib/plan.ts';
import { routeDistance } from '../lib/geo';
import { useI18n } from '../lib/i18n';
import { typeLabel } from '../lib/typeLabel';
import { initialOf } from '../lib/people';
import type { MediaItem, PlanItem, Person, Place, TripData } from '../lib/types';
import { MediaViewer } from './MediaViewer';
import { TripMap, type Focus } from './TripMap';

type Item = { kind: 'place'; at: number; place: Place } | { kind: 'media'; at: number; media: MediaItem };

export function TripView({ data, notice, top, now }: { data: TripData; notice?: ReactNode; top?: ReactNode; now: number }) {
  const { t, locale, lang } = useI18n();
  const people = useMemo(() => new Map(data.people.map((p) => [p.key, p])), [data.people]);
  const [focus, setFocus] = useState<Focus>(null);
  const [selectedPlace, setSelectedPlace] = useState<Place | null>(null);
  const [selectedStop, setSelectedStop] = useState<PlanItem | null>(null);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [myPos, setMyPos] = useState<{ lat: number; lng: number } | null>(null);
  const distance = useMemo(() => routeDistance(data.routes), [data.routes]);
  const planDistance = useMemo(() => plannedDistance(data.plan.map((p) => ({ position: p.position, lat: p.lat, lng: p.lng }))), [data.plan]);
  const photos = data.media.filter((m) => m.kind === 'photo').length;
  const videos = data.media.length - photos;
  const ageLabel = (updatedAt: number) => {
    const a = ageParts(updatedAt, now);
    return a.unit === 'now' ? t('trip.justNow') : t(a.unit === 'min' ? 'trip.minutesAgo' : 'trip.hoursAgo', { n: a.n });
  };
  const focusOn = (lat: number, lng: number, zoom?: number) => setFocus({ lat, lng, zoom, seq: Date.now() });

  const days = useMemo(() => {
    const items: Item[] = [
      ...data.places.map((place) => ({ kind: 'place' as const, at: place.at, place })),
      ...data.media.map((media) => ({ kind: 'media' as const, at: media.at, media })),
    ].sort((a, b) => a.at - b.at);
    const groups: { day: string; items: Item[] }[] = [];
    for (const it of items) {
      const day = new Date(it.at).toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });
      if (groups.length === 0 || groups[groups.length - 1].day !== day) groups.push({ day, items: [] });
      groups[groups.length - 1].items.push(it);
    }
    return groups;
  }, [data.places, data.media, locale]);

  function focusPerson(p: Person) {
    setHint(null);
    const live = data.live?.find((l) => l.by === p.key);
    if (live) return focusOn(live.lat, live.lng);
    // Signed-in viewer without a shared position: use this browser's location for "me".
    if (p.me && data.live !== null && 'geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const here = { lat: pos.coords.latitude, lng: pos.coords.longitude };
          setMyPos(here);
          focusOn(here.lat, here.lng);
        },
        () => showLastRoutePoint(p, t('trip.locationDenied')),
        { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 }
      );
      return;
    }
    showLastRoutePoint(p, null);
  }

  function showLastRoutePoint(p: Person, reason: string | null) {
    const route = [...data.routes].reverse().find((r) => r.by === p.key);
    const last = route?.points[route.points.length - 1];
    const notSharing = data.live === null ? null : t('trip.notSharing', { name: p.name });
    if (last) {
      focusOn(last.lat, last.lng, 15);
      setHint([reason ?? notSharing, t('trip.showingLastRoutePoint')].filter(Boolean).join(' · '));
    } else {
      setHint([reason ?? notSharing, t('trip.noPositionYet', { name: p.name })].filter(Boolean).join(' · '));
    }
  }

  const span = useMemo(() => {
    const times = [...data.places.map((p) => p.at), ...data.media.map((m) => m.at), ...data.routes.flatMap((r) => [r.points[0]?.at, r.points[r.points.length - 1]?.at])].filter(
      (x): x is number => typeof x === 'number' && !Number.isNaN(x)
    );
    if (times.length === 0) return new Date(data.createdAt).toLocaleDateString(locale, { dateStyle: 'long' });
    const fmt = (ms: number) => new Date(ms).toLocaleDateString(locale, { dateStyle: 'medium' });
    const a = fmt(Math.min(...times));
    const b = fmt(Math.max(...times));
    return a === b ? a : `${a} – ${b}`;
  }, [data, locale]);

  return (
    <div className="trip">
      {top}
      <header className="trip-header">
        <h1>{data.name}</h1>
        <p className="muted">{span}</p>
        {data.note && <p className="note">{data.note}</p>}
        {notice}
        <div className="stats">
          <Stat label={t('trip.distance')} value={distance >= 1000 ? `${(distance / 1000).toFixed(1)} km` : `${Math.round(distance)} m`} />
          <Stat label={t('trip.places')} value={String(data.places.length)} />
          <Stat label={t('trip.photos')} value={String(photos)} />
          <Stat label={t('trip.videos')} value={String(videos)} />
          <Stat label={t('trip.people')} value={String(data.people.filter((p) => p.member).length)} />
        </div>
        {data.people.length > 1 && (
          <div className="people">
            {data.people.map((p) => {
              const live = data.live?.find((l) => l.by === p.key);
              return (
                <button key={p.key} className={`person${p.member ? '' : ' former'}`} onClick={() => focusPerson(p)} title={p.member ? undefined : t('trip.former')}>
                  {p.avatarUrl ? (
                    <img src={p.avatarUrl} alt="" referrerPolicy="no-referrer" style={{ borderColor: p.color }} />
                  ) : (
                    <span className="avatar" style={{ background: p.color }}>{initialOf(p.name)}</span>
                  )}
                  <span>{p.name}</span>
                  {live && <span className="live-tag" title={t('trip.updated', { ago: ageLabel(live.updatedAt) })}>📡</span>}
                </button>
              );
            })}
          </div>
        )}
        {hint && <p className="hint">{hint}</p>}
      </header>
      <div className="trip-body">
        <div className="map-wrap">
          <TripMap
            data={data}
            people={people}
            focus={focus}
            selectedPlace={selectedPlace}
            onSelectPlace={setSelectedPlace}
            onOpenMedia={(m) => setViewerIndex(data.media.indexOf(m))}
            selectedStop={selectedStop}
            onSelectStop={setSelectedStop}
            now={now}
            ageLabel={ageLabel}
            myPos={myPos}
          />
        </div>
        <section className="timeline">
          {data.plan.length > 0 && (
            <div className="plan">
              <h2>🗺️ {t('plan.title')}</h2>
              <p className="muted">
                {t('plan.summary', {
                  n: data.plan.length,
                  done: planProgress(data.plan.map((p) => ({ position: p.position, done_at: p.doneAt }))).done,
                  distance: planDistance >= 1000 ? `${(planDistance / 1000).toFixed(1)} km` : `${Math.round(planDistance)} m`,
                })}
              </p>
              {data.plan.map((p, i) => {
                const by = p.doneBy ? people.get(p.doneBy) : undefined;
                const when = (ms: number) => new Date(ms).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
                return (
                  <div key={p.id} className={`stop${p.doneAt !== null ? ' done' : ''}`}>
                    <button className="entry" onClick={() => { setSelectedStop(p); focusOn(p.lat, p.lng); }}>
                      <span className="stop-num" style={{ background: PLAN_KIND_STYLE[p.kind].color }}>{i + 1}</span>
                      <span className="entry-text">
                        <strong>{PLAN_KIND_STYLE[p.kind].emoji} {p.title}</strong>
                        <small>{t(`plan.kind.${p.kind}`)}</small>
                        {p.plannedAt !== null && <small>🕒 {t('plan.planned', { time: when(p.plannedAt) })}</small>}
                        {p.note && <span className="muted clamp">{p.note}</span>}
                        {p.doneAt !== null && <small className="ok">✓ {by ? t('plan.reachedBy', { time: when(p.doneAt), name: by.name }) : t('plan.reached', { time: when(p.doneAt) })}</small>}
                      </span>
                    </button>
                    <a className="nav" href={directionsUrl(p.lat, p.lng)} target="_blank" rel="noreferrer">➤ {t('plan.navigate')}</a>
                  </div>
                );
              })}
            </div>
          )}
          <h2>{t('trip.timeline')}</h2>
          {days.length === 0 && <p className="muted">{t('trip.emptyTimeline')}</p>}
          {days.map((g) => (
            <div key={g.day} className="day">
              <h3>{g.day}</h3>
              {g.items.map((it) => {
                const by = it.kind === 'place' ? it.place.by : it.media.by;
                const person = people.get(by);
                const time = new Date(it.at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
                if (it.kind === 'place') {
                  const p = it.place;
                  return (
                    <button key={p.id} className="entry" onClick={() => { setSelectedPlace(p); focusOn(p.lat, p.lng); }}>
                      <span className="entry-icon" style={{ background: p.type.color }}>{p.type.emoji}</span>
                      <span className="entry-text">
                        <strong>{p.title}</strong>
                        {p.note && <span className="muted clamp">{p.note}</span>}
                        <small>{typeLabel(p.type, t, lang)} · {time} · {person?.name ?? t('trip.unknown')}</small>
                      </span>
                    </button>
                  );
                }
                const m = it.media;
                return (
                  <button key={m.id} className="entry" onClick={() => setViewerIndex(data.media.indexOf(m))}>
                    <span className="thumb" style={{ borderColor: person?.color }}>
                      {m.kind === 'photo' ? <img src={m.url} alt="" loading="lazy" /> : <span className="play">▶</span>}
                    </span>
                    <span className="entry-text">
                      <strong>{m.caption || t(m.kind === 'photo' ? 'trip.photo' : 'trip.video')}</strong>
                      <small>{time} · {person?.name ?? t('trip.unknown')}</small>
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </section>
      </div>
      {viewerIndex !== null && <MediaViewer items={data.media} index={viewerIndex} people={people} onIndex={setViewerIndex} />}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat">
      <span className="stat-value">{value}</span>
      <span className="stat-label">{label}</span>
    </div>
  );
}
