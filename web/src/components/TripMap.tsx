import { AdvancedMarker, APIProvider, InfoWindow, Map, Pin, useMap } from '@vis.gl/react-google-maps';
import { useEffect, useMemo } from 'react';
import { freshness } from '../../../src/live/logic.ts';
import { PLAN_KIND_STYLE } from '../../../src/lib/plan.ts';
import { useI18n } from '../lib/i18n';
import { typeLabel } from '../lib/typeLabel';
import { initialOf } from '../lib/people';
import type { MediaItem, PlanItem, Person, Place, TripData } from '../lib/types';

const API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
const MAP_ID = (import.meta.env.VITE_GOOGLE_MAPS_MAP_ID as string | undefined) || 'DEMO_MAP_ID';

export type Focus = { lat: number; lng: number; zoom?: number; seq: number } | null;

type Props = {
  data: TripData;
  people: Map<string, Person>;
  focus: Focus;
  selectedPlace: Place | null;
  onSelectPlace: (p: Place | null) => void;
  onOpenMedia: (m: MediaItem) => void;
  selectedStop: PlanItem | null;
  onSelectStop: (s: PlanItem | null) => void;
  now: number;
  ageLabel: (updatedAt: number) => string;
  /** This browser's location (signed-in viewer who asked for it), shown when the app is not sharing mine. */
  myPos?: { lat: number; lng: number } | null;
};

export function TripMap(props: Props) {
  const { t } = useI18n();
  if (!API_KEY) return <div className="map map-missing">{t('trip.mapUnavailable')}</div>;
  return (
    <APIProvider apiKey={API_KEY}>
      <MapInner {...props} />
    </APIProvider>
  );
}

function MapInner({ data, people, focus, selectedPlace, onSelectPlace, onOpenMedia, selectedStop, onSelectStop, now, ageLabel, myPos }: Props) {
  const { t, lang } = useI18n();
  const colorOf = (by: string) => people.get(by)?.color ?? '#868e96';
  const nameOf = (by: string) => people.get(by)?.name ?? t('trip.unknown');
  const live = (data.live ?? []).filter((l) => freshness(l.updatedAt, now) !== 'hidden');
  return (
    <div className="map">
      <Map
        mapId={MAP_ID}
        defaultCenter={{ lat: 13.75, lng: 100.5 }}
        defaultZoom={6}
        gestureHandling="greedy"
        disableDefaultUI={false}
        clickableIcons={false}
        onClick={() => {
          onSelectPlace(null);
          onSelectStop(null);
        }}
      >
        <Routes data={data} colorOf={colorOf} />
        <PlanPath plan={data.plan} />
        <FitOnce data={data} />
        <FocusOn focus={focus} />
        {data.places.map((p) => (
          <AdvancedMarker key={p.id} position={{ lat: p.lat, lng: p.lng }} title={p.title} onClick={() => onSelectPlace(p)}>
            <Pin background={p.type.color} borderColor={data.people.length > 1 ? colorOf(p.by) : '#ffffff'} glyph={p.type.emoji} glyphColor="#ffffff" />
          </AdvancedMarker>
        ))}
        {data.media.map((m) =>
          m.lat !== null && m.lng !== null ? (
            <AdvancedMarker key={m.id} position={{ lat: m.lat, lng: m.lng }} title={m.caption || t(m.kind === 'photo' ? 'trip.photo' : 'trip.video')} onClick={() => onOpenMedia(m)}>
              <div className="media-marker" style={{ borderColor: colorOf(m.by) }}>
                {m.kind === 'photo' ? <img src={m.url} alt="" loading="lazy" /> : <span>▶</span>}
              </div>
            </AdvancedMarker>
          ) : null
        )}
        {live.map((l) => {
          const stale = freshness(l.updatedAt, now) === 'stale';
          return (
            <AdvancedMarker key={`live-${l.by}`} position={{ lat: l.lat, lng: l.lng }} title={`${nameOf(l.by)} · ${t('trip.updated', { ago: ageLabel(l.updatedAt) })}`} zIndex={1000}>
              <div className={`live-marker${stale ? ' stale' : ''}`} style={{ borderColor: colorOf(l.by), color: colorOf(l.by) }}>
                {initialOf(nameOf(l.by))}
              </div>
            </AdvancedMarker>
          );
        })}
        {data.plan.map((p, i) => (
          <AdvancedMarker key={p.id} position={{ lat: p.lat, lng: p.lng }} title={p.title} zIndex={p.doneAt === null ? 500 : 400} onClick={() => onSelectStop(p)}>
            <div className="plan-marker" style={{ background: PLAN_KIND_STYLE[p.kind].color, opacity: p.doneAt === null ? 1 : 0.55 }}>{i + 1}</div>
          </AdvancedMarker>
        ))}
        {selectedStop && (
          <InfoWindow position={{ lat: selectedStop.lat, lng: selectedStop.lng }} onCloseClick={() => onSelectStop(null)} pixelOffset={[0, -18]}>
            <div className="info">
              <strong>{PLAN_KIND_STYLE[selectedStop.kind].emoji} {selectedStop.title}</strong>
              <small>{t(`plan.kind.${selectedStop.kind}`)}</small>
              {selectedStop.note && <p>{selectedStop.note}</p>}
            </div>
          </InfoWindow>
        )}
        {myPos && !live.some((l) => people.get(l.by)?.me) && (
          <AdvancedMarker position={myPos} title={t('trip.you')} zIndex={1001}>
            <div className="me-marker" />
          </AdvancedMarker>
        )}
        {selectedPlace && (
          <InfoWindow position={{ lat: selectedPlace.lat, lng: selectedPlace.lng }} onCloseClick={() => onSelectPlace(null)} pixelOffset={[0, -36]}>
            <div className="info">
              <strong>{selectedPlace.type.emoji} {selectedPlace.title}</strong>
              <small>{typeLabel(selectedPlace.type, t, lang)}</small>
              {selectedPlace.note && <p>{selectedPlace.note}</p>}
              <small>{t('trip.by', { name: nameOf(selectedPlace.by) })}</small>
            </div>
          </InfoWindow>
        )}
      </Map>
    </div>
  );
}

function Routes({ data, colorOf }: { data: TripData; colorOf: (by: string) => string }) {
  const map = useMap();
  useEffect(() => {
    if (!map) return;
    const lines = data.routes.map(
      (r) =>
        new google.maps.Polyline({
          map,
          path: r.points.map((p) => ({ lat: p.lat, lng: p.lng })),
          strokeColor: colorOf(r.by),
          strokeWeight: 4,
          strokeOpacity: 0.9,
          clickable: false,
        })
    );
    return () => lines.forEach((l) => l.setMap(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, data.routes]);
  return null;
}

/** The planned route: a dashed line from stop to stop, in plan order. */
function PlanPath({ plan }: { plan: PlanItem[] }) {
  const map = useMap();
  useEffect(() => {
    if (!map || plan.length < 2) return;
    const line = new google.maps.Polyline({
      map,
      path: plan.map((p) => ({ lat: p.lat, lng: p.lng })),
      strokeOpacity: 0,
      clickable: false,
      icons: [{ icon: { path: 'M 0,-1 0,1', strokeOpacity: 0.9, strokeColor: '#2f6fdb', scale: 3 }, offset: '0', repeat: '14px' }],
    });
    return () => line.setMap(null);
  }, [map, plan]);
  return null;
}

/** Fits everything into view the first time the trip loads. */
function FitOnce({ data }: { data: TripData }) {
  const map = useMap();
  const coords = useMemo(() => {
    const list: google.maps.LatLngLiteral[] = [];
    data.routes.forEach((r) => r.points.forEach((p) => list.push({ lat: p.lat, lng: p.lng })));
    data.places.forEach((p) => list.push({ lat: p.lat, lng: p.lng }));
    data.plan.forEach((p) => list.push({ lat: p.lat, lng: p.lng }));
    data.media.forEach((m) => m.lat !== null && m.lng !== null && list.push({ lat: m.lat, lng: m.lng }));
    (data.live ?? []).forEach((l) => list.push({ lat: l.lat, lng: l.lng }));
    return list;
  }, [data]);
  const ready = coords.length > 0;
  useEffect(() => {
    if (!map || !ready) return;
    if (coords.length === 1) {
      map.setCenter(coords[0]);
      map.setZoom(15);
      return;
    }
    const b = new google.maps.LatLngBounds();
    coords.forEach((c) => b.extend(c));
    map.fitBounds(b, 48);
    // Only once per map: later refreshes (live positions) must not move the view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, ready]);
  return null;
}

function FocusOn({ focus }: { focus: Focus }) {
  const map = useMap();
  useEffect(() => {
    if (!map || !focus) return;
    map.panTo({ lat: focus.lat, lng: focus.lng });
    map.setZoom(focus.zoom ?? 16);
  }, [map, focus]);
  return null;
}
