import { Image } from 'expo-image';
import * as Sharing from 'expo-sharing';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, FlatList, Linking, Pressable, ScrollView, StyleSheet, Switch, useWindowDimensions, View } from 'react-native';
import { Text } from '@/components/Text';
import * as Location from 'expo-location';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import { useAuth } from '@/auth/AuthProvider';
import { ActionSheet, type SheetAction } from '@/components/ActionSheet';
import { Avatar } from '@/components/Avatar';
import { Icon } from '@/components/Icon';
import { Button, Stat } from '@/components/ui';
import { deleteTrip, getKv, getTrackPoints, getTrip, setRemindMuted, listMedia, listMembers, listPlanStops, listPoiTypes, listPois } from '@/db/repo';
import type { Media, MediaKind, PlanStop, Poi, PoiType, TrackPoint, Trip, TripMember } from '@/db/types';
import { useI18n } from '@/i18n';
import { addMediaToTrip } from '@/lib/add-media';
import { requestBackgroundWithDisclosure } from '@/lib/disclosure';
import { formatDateTime, formatDistance, formatDuration, formatTime } from '@/lib/format';
import { distanceOfSessions, durationOfSessions, groupBySession } from '@/lib/geo';
import { avatarInitial } from '@/lib/avatar';
import { dashUuid, isActive, type AlertRow } from '@/lib/emergency';
import { useMemberAvatars } from '@/lib/member-avatars';
import { fetchActiveAlerts } from '@/lib/emergency-api';
import { buildGpx, writeGpxFile } from '@/lib/gpx';
import { hasNotificationPermission, offsetLabel, requestNotificationPermission, syncReminders } from '@/lib/notifications';
import { parseOffsets } from '@/lib/reminders';
import { buildMemberViews, normalizeUserId, viewFor } from '@/lib/members';
import { resolveMediaUri } from '@/lib/media-files';
import { supabase } from '@/lib/supabase';
import { ageParts, freshness, LIVE_INTERVAL_MS, LIVE_MAX_DURATION_MS, shouldAutoStart } from '@/live/logic';
import { fetchLivePositions, type LivePosition } from '@/live/server';
import { startSharing, stopSharing } from '@/live/sharing';
import { currentLiveState, readOptOuts, type LiveState } from '@/live/state';
import { DEFAULT_QUALITY, KV_QUALITY, type QualityPreset } from '@/location/presets';
import type { ActiveRecording } from '@/location/store';
import { getRecordingState, startRecording, stopRecording } from '@/location/tracking';
import { useSync } from '@/sync/SyncProvider';
import { planProgress } from '@/lib/plan';
import { resolvePoiType } from '@/lib/poi-types';
import { customTypesOf, typeLabel } from '@/lib/poi-types-ui';
import { colors, radius } from '@/theme';

type TimelineItem = {
  key: string;
  kind: 'poi' | MediaKind;
  ts: number;
  title: string;
  subtitle: string;
  imageUri?: string;
  open: () => void;
};

export default function TripScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const tripId = Number(id);
  const db = useSQLiteContext();
  const router = useRouter();
  const { t, lang } = useI18n();
  const { height } = useWindowDimensions();
  const { requestSync, syncNow, dataVersion } = useSync();
  const { user } = useAuth();
  const mapRef = useRef<MapView>(null);

  const [trip, setTrip] = useState<Trip | null>(null);
  const [points, setPoints] = useState<TrackPoint[]>([]);
  const [pois, setPois] = useState<Poi[]>([]);
  const [media, setMedia] = useState<Media[]>([]);
  const [members, setMembers] = useState<TripMember[]>([]);
  const [plan, setPlan] = useState<PlanStop[]>([]);
  const [customTypes, setCustomTypes] = useState<PoiType[]>([]);
  const [live, setLive] = useState<LiveState | null>(null);
  const [liveBackground, setLiveBackground] = useState(true);
  const [optedOut, setOptedOut] = useState(false);
  const [positions, setPositions] = useState<LivePosition[]>([]);
  const [now, setNow] = useState(Date.now());
  const [liveBusy, setLiveBusy] = useState(false);
  const [recording, setRecording] = useState<ActiveRecording | null>(null);
  const [busy, setBusy] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const fittedRef = useRef(false);
  const recordingThisTrip = recording?.tripId === tripId;

  const load = useCallback(async () => {
    const [tr, pts, ps, ms, mem, rec, planStops] = await Promise.all([
      getTrip(db, tripId),
      getTrackPoints(db, tripId),
      listPois(db, tripId),
      listMedia(db, tripId),
      listMembers(db, tripId),
      getRecordingState(),
      listPlanStops(db, tripId),
    ]);
    setPlan(planStops);
    setCustomTypes(await listPoiTypes(db, tr?.owner_id ?? null));
    setTrip(tr);
    setPoints(pts);
    setPois(ps);
    setMedia(ms);
    setMembers(mem);
    setRecording(rec);
  }, [db, tripId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  // Opening the trip checks for new members and friends' changes right away, then every 30 s while it stays open.
  useFocusEffect(
    useCallback(() => {
      requestSync(true);
      const timer = setInterval(() => requestSync(true), 30_000);
      return () => clearInterval(timer);
    }, [requestSync])
  );
  // A sync (for example one that brought in a friend's places) finished while this screen is open.
  useEffect(() => {
    load();
  }, [dataVersion, load]);

  const views = useMemo(
    () => buildMemberViews(members, user?.id, { you: t('group.you'), unknown: t('group.unknownMember') }),
    [members, user?.id, t]
  );
  const isGroup = members.filter((m) => m.role !== 'former').length > 1 || trip?.owner_id != null;
  const isOwner = trip != null && trip.owner_id === null;
  const pictures = useMemberAvatars(members);
  // Departure reminders: the schedule is made by syncReminders; here only the phone's own switch and permission.
  const [notifAllowed, setNotifAllowed] = useState(true);
  useFocusEffect(
    useCallback(() => {
      hasNotificationPermission().then(setNotifAllowed, () => undefined);
    }, [trip?.depart_at])
  );
  async function toggleRemind(on: boolean) {
    if (!trip) return;
    if (on && !(await hasNotificationPermission())) setNotifAllowed(await requestNotificationPermission(t));
    await setRemindMuted(db, trip.id, !on);
    await syncReminders(db, t).catch(() => undefined);
    await load();
  }
  async function allowNotifications() {
    setNotifAllowed(await requestNotificationPermission(t));
    await syncReminders(db, t).catch(() => undefined);
  }
  // Open emergency alerts of this group trip (for someone who missed the push). Needs the internet; quiet when offline.
  const [alerts, setAlerts] = useState<AlertRow[]>([]);
  const tripUuidForAlerts = trip && trip.access_lost === 0 ? dashUuid(trip.uuid) : null;
  useFocusEffect(
    useCallback(() => {
      if (!supabase || !user || !tripUuidForAlerts) return;
      let active = true;
      const poll = () =>
        fetchActiveAlerts(supabase!, tripUuidForAlerts).then(
          (rows) => active && setAlerts(rows.filter((a) => isActive(a, Date.now()))),
          () => undefined
        );
      void poll();
      const timer = setInterval(poll, 20000);
      return () => {
        active = false;
        clearInterval(timer);
      };
    }, [tripUuidForAlerts, user?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  );
  const authorName = (authorId: string | null) => viewFor(views, authorId, t('group.unknownMember')).name;

  const myId = normalizeUserId(user?.id);
  const tripUuid = trip?.uuid ?? null;
  const shareable = !!user && isGroup && trip?.on_server === 1 && trip?.access_lost === 0;
  const liveNotice = useCallback(
    (name: string) => ({ title: t('live.notificationTitle'), body: t('live.notificationBody', { trip: name }) }),
    [t]
  );
  const loadLive = useCallback(async () => {
    const [state, optOuts, bg] = await Promise.all([currentLiveState(), readOptOuts(), Location.getBackgroundPermissionsAsync()]);
    setLive(state);
    setOptedOut(tripUuid !== null && optOuts.includes(tripUuid));
    setLiveBackground(bg.status === 'granted');
  }, [tripUuid]);
  // Opening a group trip starts sharing by itself unless I turned it off for this trip or share another one.
  useFocusEffect(
    useCallback(() => {
      if (!trip || !tripUuid) return;
      let cancelled = false;
      (async () => {
        const [state, optOuts, fg] = await Promise.all([currentLiveState(), readOptOuts(), Location.getForegroundPermissionsAsync()]);
        const auto = shouldAutoStart({
          signedIn: !!user,
          isGroup,
          onServer: trip.on_server === 1,
          accessLost: trip.access_lost === 1,
          sharingTripUuid: state?.tripUuid ?? null,
          optedOut: optOuts.includes(tripUuid),
          foregroundGranted: fg.status === 'granted',
        });
        if (auto) await startSharing({ id: trip.id, uuid: tripUuid, name: trip.name }, liveNotice(trip.name), false);
        if (!cancelled) await loadLive();
      })().catch((e) => console.warn('[WeGang] live auto-start failed', e));
      return () => {
        cancelled = true;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tripUuid, trip?.on_server, trip?.access_lost, isGroup, user?.id, loadLive, liveNotice])
  );
  // Friends' latest positions, every 30 s while the trip is open.
  useFocusEffect(
    useCallback(() => {
      if (!shareable || !tripUuid || !supabase) {
        setPositions([]);
        return;
      }
      const client = supabase;
      let cancelled = false;
      const refresh = () => {
        fetchLivePositions(client, tripUuid)
          .then((rows) => {
            if (!cancelled) {
              setPositions(rows);
              setNow(Date.now());
            }
          })
          .catch(() => undefined); // offline: keep what we have
        loadLive().catch(() => undefined);
      };
      refresh();
      const timer = setInterval(refresh, LIVE_INTERVAL_MS);
      return () => {
        cancelled = true;
        clearInterval(timer);
      };
    }, [shareable, tripUuid, loadLive])
  );
  const visiblePositions = useMemo(
    () => positions.filter((p) => p.userId !== myId && freshness(p.updatedAt, now) !== 'hidden'),
    [positions, myId, now]
  );
  const ageLabel = (updatedAt: number) => {
    const a = ageParts(updatedAt, now);
    return a.unit === 'now' ? t('live.justNow') : t(a.unit === 'min' ? 'live.minutesAgo' : 'live.hoursAgo', { n: a.n });
  };
  async function shareHere(askBackground: boolean) {
    if (!trip) return;
    setLiveBusy(true);
    try {
      if (askBackground) await requestBackgroundWithDisclosure(t);
      const r = await startSharing({ id: trip.id, uuid: trip.uuid, name: trip.name }, liveNotice(trip.name), askBackground);
      if (!r.ok) alertWithSettings(t('live.locationDenied'));
      await loadLive();
    } catch {
      Alert.alert(t('common.error'));
    } finally {
      setLiveBusy(false);
    }
  }
  async function stopShareHere() {
    setLiveBusy(true);
    try {
      await stopSharing({ optOut: true });
      await loadLive();
    } finally {
      setLiveBusy(false);
    }
  }
  async function focusMember(memberId: string) {
    let target: { latitude: number; longitude: number } | null = null;
    if (memberId === myId) {
      const last = await Location.getLastKnownPositionAsync().catch(() => null);
      if (last) target = { latitude: last.coords.latitude, longitude: last.coords.longitude };
    } else {
      const p = visiblePositions.find((x) => x.userId === memberId);
      if (p) target = { latitude: p.lat, longitude: p.lng };
    }
    if (!target) {
      Alert.alert(t('live.noPosition', { name: viewFor(views, memberId === myId ? null : memberId, '').name }));
      return;
    }
    mapRef.current?.animateToRegion({ ...target, latitudeDelta: 0.01, longitudeDelta: 0.01 }, 500);
  }
  // Refresh the live track while this trip is being recorded.
  useEffect(() => {
    if (!recordingThisTrip) return;
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [recordingThisTrip, load]);

  const myPoints = useMemo(() => points.filter((p) => p.author_id === null), [points]);
  const mySessions = useMemo(() => groupBySession(myPoints), [myPoints]);
  const distance = useMemo(() => distanceOfSessions(mySessions), [mySessions]);
  const duration = useMemo(() => durationOfSessions(mySessions), [mySessions]);

  // One line per person and recording session, drawn in that person's colour.
  const routes = useMemo(() => {
    const byKey = new Map<string, { key: string; authorId: string | null; coords: { latitude: number; longitude: number }[] }>();
    for (const p of points) {
      const key = `${p.author_id ?? 'me'}:${p.session}`;
      let route = byKey.get(key);
      if (!route) {
        route = { key, authorId: p.author_id, coords: [] };
        byKey.set(key, route);
      }
      route.coords.push({ latitude: p.lat, longitude: p.lng });
    }
    return [...byKey.values()];
  }, [points]);

  const mapCoords = useMemo(() => {
    const list = points.map((p) => ({ latitude: p.lat, longitude: p.lng }));
    pois.forEach((p) => list.push({ latitude: p.lat, longitude: p.lng }));
    media.forEach((m) => {
      if (m.lat !== null && m.lng !== null) list.push({ latitude: m.lat, longitude: m.lng });
    });
    return list;
  }, [points, pois, media]);

  // Fit the map to everything once, after the first load.
  useEffect(() => {
    if (!mapReady || fittedRef.current || mapCoords.length === 0) return;
    fittedRef.current = true;
    if (mapCoords.length === 1) {
      mapRef.current?.animateToRegion({ ...mapCoords[0], latitudeDelta: 0.01, longitudeDelta: 0.01 }, 0);
    } else {
      mapRef.current?.fitToCoordinates(mapCoords, {
        edgePadding: { top: 40, right: 40, bottom: 40, left: 40 },
        animated: false,
      });
    }
  }, [mapReady, mapCoords]);

  const timeline = useMemo<TimelineItem[]>(() => {
    const items: TimelineItem[] = [];
    for (const p of pois) {
      items.push({
        key: `poi-${p.id}`,
        kind: 'poi',
        ts: p.created_at,
        title: `${resolvePoiType(p.type, customTypesOf(customTypes)).emoji} ${p.title}`,
        subtitle: p.author_id !== null ? t('group.addedBy', { name: authorName(p.author_id) }) : p.note,
        open: () => router.push({ pathname: '/trip/[id]/poi', params: { id: String(tripId), poiId: String(p.id) } }),
      });
    }
    for (const m of media) {
      items.push({
        key: `media-${m.id}`,
        kind: m.kind,
        ts: m.taken_at,
        title: m.caption || t(m.kind === 'photo' ? 'trip.kind.photo' : 'trip.kind.video'),
        subtitle:
          m.author_id !== null
            ? t('group.addedBy', { name: authorName(m.author_id) })
            : m.lat === null
              ? t('trip.noLocation')
              : '',
        imageUri: m.kind === 'photo' ? resolveMediaUri(m.path) : undefined,
        open: () =>
          router.push({ pathname: '/trip/[id]/media/[mediaId]', params: { id: String(tripId), mediaId: String(m.id) } }),
      });
    }
    return items.sort((a, b) => a.ts - b.ts);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pois, media, router, tripId, t, views, customTypes]);

  function openSystemSettings() {
    Linking.openSettings().catch(() => {});
  }

  function alertWithSettings(message: string) {
    Alert.alert(message, undefined, [
      { text: t('common.close'), style: 'cancel' },
      { text: t('perm.openSettings'), onPress: openSystemSettings },
    ]);
  }

  async function toggleRecording() {
    if (busy) return;
    if (recording && !recordingThisTrip) {
      Alert.alert(t('trip.recordingOtherTrip'));
      return;
    }
    setBusy(true);
    try {
      if (recordingThisTrip) {
        await stopRecording();
        void syncNow(); // user actions are queued, never skipped by the 30 s auto-sync limit
      } else {
        const stored = await getKv(db, KV_QUALITY);
        const preset: QualityPreset =
          stored === 'saver' || stored === 'balanced' || stored === 'detailed' ? stored : DEFAULT_QUALITY;
        await requestBackgroundWithDisclosure(t); // disclosure first; saying no records only while the app is open
        const result = await startRecording(tripId, preset, {
          title: t('tracking.notificationTitle'),
          body: t('tracking.notificationBody'),
        });
        if (!result.ok) {
          alertWithSettings(t('perm.locationDenied'));
        } else if (result.mode === 'foreground') {
          alertWithSettings(t('perm.backgroundDenied'));
        }
      }
    } catch {
      Alert.alert(t('common.error'));
    } finally {
      await load();
      setBusy(false);
    }
  }

  function addPlace() {
    router.push({ pathname: '/trip/[id]/poi', params: { id: String(tripId) } });
  }

  function addMedia(kind: MediaKind) {
    const kindLabel = t(kind === 'photo' ? 'trip.kind.photo' : 'trip.kind.video');
    const run = async (source: 'camera' | 'library') => {
      setBusy(true);
      try {
        const result = await addMediaToTrip(db, tripId, kind, source);
        if (result.error === 'camera-denied') alertWithSettings(t('perm.cameraDenied'));
        else if (result.error === 'library-denied') alertWithSettings(t('perm.libraryDenied'));
        else {
          if (result.added > 0) void syncNow();
          if (result.withoutLocation > 0) Alert.alert(t('trip.mediaNoGps', { n: result.withoutLocation }));
        }
      } catch {
        Alert.alert(t('common.error'));
      } finally {
        await load();
        setBusy(false);
      }
    };
    Alert.alert(t('trip.mediaSource', { kind: kindLabel }), undefined, [
      { text: t('trip.fromCamera'), onPress: () => run('camera') },
      { text: t('trip.fromLibrary'), onPress: () => run('library') },
      { text: t('common.cancel'), style: 'cancel' },
    ]);
  }

  async function exportGpx() {
    if (!trip) return;
    const hasContent = points.length > 0 || pois.length > 0 || media.some((m) => m.lat !== null);
    if (!hasContent) {
      Alert.alert(t('trip.exportEmpty'));
      return;
    }
    try {
      const names = new Map(members.map((m) => [m.user_id, m.display_name || t('group.unknownMember')]));
      const uri = await writeGpxFile(trip, buildGpx(trip, points, pois, media, names));
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'application/gpx+xml', dialogTitle: t('trip.export') });
      }
    } catch {
      Alert.alert(t('common.error'));
    }
  }

  function confirmDelete() {
    // On a trip someone else owns, deleting means leaving it; the others keep the trip and what I added.
    const leaving = trip?.owner_id != null;
    Alert.alert(
      leaving ? t('group.leaveConfirmTitle') : t('trip.deleteConfirmTitle'),
      leaving ? t('group.leaveConfirmBody') : t('trip.deleteConfirmBody'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: leaving ? t('group.leave') : t('common.delete'),
          style: 'destructive',
          onPress: async () => {
            try {
              if (recordingThisTrip) await stopRecording();
              await deleteTrip(db, tripId);
              void syncNow();
              router.replace('/');
            } catch {
              Alert.alert(t('common.error'));
            }
          },
        },
      ]
    );
  }

  function openMembers() {
    router.push({ pathname: '/trip/[id]/members', params: { id: String(tripId) } });
  }

  const [menuOpen, setMenuOpen] = useState(false);
  const menuActions = (): SheetAction[] => {
    const lost = trip?.access_lost === 1;
    const leaving = trip?.owner_id != null;
    return [
      ...(isOwner && !lost
        ? [{ label: t('trip.menu.edit'), onPress: () => router.push({ pathname: '/trip/new', params: { editId: String(tripId) } }) }]
        : []),
      { label: t('trip.export'), onPress: exportGpx },
      ...(lost ? [] : [{ label: t('trip.menu.members'), onPress: openMembers }]),
      { label: lost ? t('group.deleteLocalCopy') : leaving ? t('group.leave') : t('trip.delete'), onPress: confirmDelete, destructive: true },
    ];
  };

  if (!trip) {
    return <Text style={styles.loading}>{t('common.loading')}</Text>;
  }

  return (
    <View style={styles.container}>
      <Stack.Screen
        options={{
          title: trip.name,
          headerRight: () => (
            <Pressable onPress={() => setMenuOpen(true)} hitSlop={12} accessibilityLabel={t('trip.export')}>
              <Icon name="ellipsis" size={24} color={colors.primary} />
            </Pressable>
          ),
        }}
      />
      <MapView
        ref={mapRef}
        style={{ height: Math.round(height * 0.34) }}
        provider={PROVIDER_GOOGLE}
        customMapStyle={colors.mapStyle}
        initialRegion={{ latitude: 13.75, longitude: 100.5, latitudeDelta: 8, longitudeDelta: 8 }}
        showsUserLocation
        showsMyLocationButton
        onMapReady={() => setMapReady(true)}
        onLongPress={(e) => {
          const { latitude, longitude } = e.nativeEvent.coordinate;
          router.push({
            pathname: '/trip/[id]/poi',
            params: { id: String(tripId), lat: String(latitude), lng: String(longitude) },
          });
        }}
      >
        {routes.map((r) => (
          <Polyline
            key={r.key}
            coordinates={r.coords}
            strokeColor={isGroup ? viewFor(views, r.authorId, '').color : colors.trackLine}
            strokeWidth={5}
          />
        ))}
        {pois.map((p) => {
          const type = resolvePoiType(p.type, customTypesOf(customTypes));
          return (
            <Marker
              key={`poi-${p.id}-${type.emoji}-${type.color}`}
              coordinate={{ latitude: p.lat, longitude: p.lng }}
              title={p.title}
              description={
                [typeLabel(type, t, lang), p.author_id !== null ? t('group.addedBy', { name: authorName(p.author_id) }) : p.note]
                  .filter(Boolean)
                  .join(' · ') || undefined
              }
              anchor={{ x: 0.5, y: 0.5 }}
              onCalloutPress={() =>
                router.push({ pathname: '/trip/[id]/poi', params: { id: String(tripId), poiId: String(p.id) } })
              }
            >
              <View style={[styles.poiPin, { backgroundColor: type.color, borderColor: isGroup ? viewFor(views, p.author_id, '').color : '#fff' }]}>
                <Text style={styles.poiPinEmoji}>{type.emoji}</Text>
              </View>
            </Marker>
          );
        })}
        {media.map((m) =>
          m.lat !== null && m.lng !== null ? (
            <Marker
              key={`media-${m.id}`}
              coordinate={{ latitude: m.lat, longitude: m.lng }}
              title={m.caption || t(m.kind === 'photo' ? 'trip.kind.photo' : 'trip.kind.video')}
              description={
                m.author_id !== null
                  ? `${authorName(m.author_id)} · ${formatDateTime(m.taken_at, lang)}`
                  : formatDateTime(m.taken_at, lang)
              }
              pinColor={isGroup ? viewFor(views, m.author_id, '').color : m.kind === 'photo' ? 'azure' : 'violet'}
              onCalloutPress={() =>
                router.push({
                  pathname: '/trip/[id]/media/[mediaId]',
                  params: { id: String(tripId), mediaId: String(m.id) },
                })
              }
            />
          ) : null
        )}
        {visiblePositions.map((p) => {
          const v = viewFor(views, p.userId, t('group.unknownMember'));
          const stale = freshness(p.updatedAt, now) === 'stale';
          return (
            <Marker
              key={`live-${p.userId}-${stale ? 's' : 'f'}`}
              coordinate={{ latitude: p.lat, longitude: p.lng }}
              title={v.name}
              description={t('live.updated', { ago: ageLabel(p.updatedAt) })}
              anchor={{ x: 0.5, y: 0.5 }}
              zIndex={10}
            >
              <View style={[styles.liveDot, { borderColor: v.color, opacity: stale ? 0.45 : 1 }]}>
                <Text style={[styles.liveInitial, { color: v.color }]}>{(v.name || '?').slice(0, 1).toUpperCase()}</Text>
              </View>
            </Marker>
          );
        })}
      </MapView>

      <View style={styles.panel}>
        {/* Everything in the panel scrolls with the timeline, so a small screen still has room to browse places. */}
        <FlatList
          ListHeaderComponent={
            <View style={styles.listHeader}>
        {trip.access_lost === 1 && (
          <View style={styles.banner}>
            <Text style={styles.bannerText}>{t('group.accessLost')}</Text>
          </View>
        )}
        {trip.access_lost === 0 && (
          <View style={styles.membersRow}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              {isGroup &&
                members
                  .filter((m) => m.role !== 'former')
                  .map((m) => {
                    const v = viewFor(views, m.user_id === normalizeUserId(user?.id) ? null : m.user_id, '');
                    return (
                      <Pressable
                        key={m.user_id}
                        style={styles.chip}
                        onPress={() => focusMember(m.user_id)}
                        accessibilityRole="button"
                        accessibilityLabel={t('live.showOnMap', { name: v.name })}
                      >
                        <Avatar uri={pictures.get(m.user_id)?.uri ?? null} cacheKey={pictures.get(m.user_id)?.cacheKey} initial={avatarInitial(m.display_name, null)} size={22} ringColor={v.color} color={v.color} />
                        <Text style={styles.chipText} numberOfLines={1}>
                          {v.name}
                        </Text>
                        {visiblePositions.some((p) => p.userId === m.user_id) && <Icon name="radio-tower" size={12} color={colors.success} />}
                      </Pressable>
                    );
                  })}
            </ScrollView>
            <Pressable style={styles.inviteButton} onPress={openMembers} accessibilityRole="button">
              <Icon name={isGroup ? 'users' : 'user-plus'} size={14} color={colors.primary} />
              <Text style={styles.inviteLabel}>{isGroup ? t('group.members') : t('group.share')}</Text>
            </Pressable>
          </View>
        )}
        {alerts.slice(0, 2).map((a) => {
          const mine = normalizeUserId(a.sender_id) === normalizeUserId(user?.id);
          const name = mine ? '' : viewFor(views, normalizeUserId(a.sender_id), t('group.unknownMember')).name;
          return (
            <Pressable
              key={a.id}
              style={styles.alertBanner}
              onPress={() => router.push({ pathname: '/emergency/[alertId]', params: { alertId: a.id } })}
              accessibilityRole="button"
            >
              <Icon name="siren" size={22} color="#fff" />
              <Text style={styles.alertText}>{mine ? t('emergency.bannerMine') : t('emergency.banner', { name })}</Text>
              <Text style={styles.alertOpen}>{t('emergency.bannerOpen')}</Text>
            </Pressable>
          );
        })}
        {isGroup && trip.access_lost === 0 && !notifAllowed && (
          <View style={styles.departCard}>
            <Text style={styles.departWarn}>{t('emergency.needPush')}</Text>
            <Pressable style={styles.inviteButton} onPress={allowNotifications} accessibilityRole="button">
              <Text style={styles.inviteLabel}>{t('depart.allow')}</Text>
            </Pressable>
          </View>
        )}
        {trip.access_lost === 0 && trip.depart_at !== null && (
          <View style={styles.departCard}>
            <View style={styles.departTop}>
              <Icon name="calendar-clock" size={20} color={colors.primary} />
              <Text style={styles.departTitle}>{t('depart.row', { time: formatDateTime(trip.depart_at, lang) })}</Text>
            </View>
            {parseOffsets(trip.remind_offsets).length > 0 && trip.depart_at > Date.now() && (
              <>
                <Text style={styles.departSub}>
                  {t('depart.remindList', { list: parseOffsets(trip.remind_offsets).map((m) => offsetLabel(m, t)).join(', ') })}
                </Text>
                <View style={styles.departTop}>
                  <Icon name={trip.remind_muted ? 'bell-off' : 'bell'} size={18} color={colors.primary} />
                  <Text style={styles.departSwitchLabel}>{t('depart.remindOn')}</Text>
                  <Switch
                    value={trip.remind_muted === 0}
                    onValueChange={toggleRemind}
                    trackColor={{ true: colors.accent, false: colors.border }}
                    thumbColor={trip.remind_muted === 0 ? colors.primary : colors.switchOff}
                  />
                </View>
                {trip.remind_muted === 0 && !notifAllowed && (
                  <View style={styles.departTop}>
                    <Text style={styles.departWarn}>{t('depart.noPermission')}</Text>
                    <Pressable style={styles.inviteButton} onPress={allowNotifications} accessibilityRole="button">
                      <Text style={styles.inviteLabel}>{t('depart.allow')}</Text>
                    </Pressable>
                  </View>
                )}
                <Text style={styles.departHint}>{t('depart.xiaomi')}</Text>
              </>
            )}
          </View>
        )}
        {trip.access_lost === 0 && (isOwner || plan.length > 0) && (
          <Pressable
            style={styles.planEntry}
            onPress={() => router.push({ pathname: '/trip/[id]/plan', params: { id: String(tripId) } })}
            accessibilityRole="button"
          >
            <Icon name="list-checks" size={20} color={colors.primary} />
            <Text style={styles.planEntryTitle}>{t('plan.entry')}</Text>
            <Text style={styles.planEntryText}>
              {plan.length > 0 ? t('plan.entryCount', { n: plan.length, done: planProgress(plan).done }) : t('plan.entryPlan')}
            </Text>
            <Icon name="chevron-right" size={18} color={colors.muted} />
          </Pressable>
        )}
        {shareable && (
          <View style={styles.liveBar}>
            {live?.tripUuid === trip.uuid && <Icon name="radio-tower" size={18} color={colors.success} />}
            <Text style={styles.liveText} numberOfLines={2}>
              {live?.tripUuid === trip.uuid
                ? `${t('live.sharingHere', { time: formatTime(live.startedAt + LIVE_MAX_DURATION_MS, lang) })}${
                    liveBackground ? '' : ` · ${t('live.foregroundOnly')}`
                  }`
                : live
                  ? t('live.sharingOther', { trip: live.tripName })
                  : t(optedOut ? 'live.off' : 'live.notSharing')}
            </Text>
            {live?.tripUuid === trip.uuid ? (
              <View style={styles.liveButtons}>
                {!liveBackground && (
                  <Pressable style={styles.inviteButton} onPress={() => shareHere(true)} disabled={liveBusy} accessibilityRole="button">
                    <Text style={styles.inviteLabel}>{t('live.allowBackground')}</Text>
                  </Pressable>
                )}
                <Pressable style={styles.inviteButton} onPress={stopShareHere} disabled={liveBusy} accessibilityRole="button">
                  <Text style={[styles.inviteLabel, styles.liveStop]}>{t('live.stop')}</Text>
                </Pressable>
              </View>
            ) : (
              <Pressable style={styles.inviteButton} onPress={() => shareHere(true)} disabled={liveBusy} accessibilityRole="button">
                <Text style={styles.inviteLabel}>{live ? t('live.switchHere') : t('live.start')}</Text>
              </Pressable>
            )}
          </View>
        )}
        <View style={styles.stats}>
          <Stat label={isGroup ? t('trip.yourRoute') : t('trip.stats.distance')} value={formatDistance(distance)} />
          <Stat label={t('trip.stats.duration')} value={formatDuration(duration)} />
          <Stat label={t('trip.stats.points')} value={String(myPoints.length)} />
        </View>

        <Button
          label={recordingThisTrip ? t('trip.stop') : t('trip.record')}
          icon={recordingThisTrip ? 'square' : 'circle-dot'}
          variant={recordingThisTrip ? 'danger' : 'primary'}
          onPress={toggleRecording}
          loading={busy}
        />

        <View style={styles.actions}>
          <Button label={t('trip.addPlace')} icon="map-pin" compact variant="secondary" onPress={addPlace} style={styles.action} />
          <Button label={t('trip.addPhoto')} icon="image" compact variant="secondary" onPress={() => addMedia('photo')} style={styles.action} />
          <Button label={t('trip.addVideo')} icon="video" compact variant="secondary" onPress={() => addMedia('video')} style={styles.action} />
        </View>
        {isGroup && trip.access_lost === 0 && supabase && user && (
          <Button
            label={t('emergency.button')}
            icon="siren"
            variant="danger"
            onPress={() => router.push({ pathname: '/emergency/send', params: { tripId: String(tripId) } })}
          />
        )}
        <Text style={styles.hint}>{t('trip.longPressHint')}</Text>

        <Text style={styles.section}>{t('trip.timeline')}</Text>
            </View>
          }
          contentContainerStyle={styles.listContent}
          data={timeline}
          keyExtractor={(item) => item.key}
          ListEmptyComponent={<Text style={styles.empty}>{t('trip.timelineEmpty')}</Text>}
          renderItem={({ item }) => (
            <Pressable style={styles.row} onPress={item.open}>
              {item.imageUri ? (
                <Image source={{ uri: item.imageUri }} style={styles.thumb} contentFit="cover" />
              ) : (
                <View style={[styles.thumb, styles.thumbIcon]}>
                  <Icon name={item.kind === 'poi' ? 'map-pin' : 'video'} size={22} color={colors.primary} />
                </View>
              )}
              <View style={styles.rowText}>
                <Text style={styles.rowTitle} numberOfLines={1}>
                  {item.title}
                </Text>
                <Text style={styles.rowSub} numberOfLines={1}>
                  {formatTime(item.ts, lang)}
                  {item.subtitle ? ` · ${item.subtitle}` : ''}
                </Text>
              </View>
            </Pressable>
          )}
        />
      </View>
      <ActionSheet visible={menuOpen} title={trip.name} actions={menuActions()} onClose={() => setMenuOpen(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  loading: { padding: 24, color: colors.muted },
  panel: {
    flex: 1,
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    marginTop: -16,
    overflow: 'hidden',
  },
  listHeader: { gap: 10 },
  listContent: { padding: 14, paddingBottom: 48 },
  banner: { backgroundColor: colors.warnSoft, borderRadius: radius.md, padding: 10 },
  bannerText: { color: colors.warnText, fontSize: 12 },
  membersRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  chips: { gap: 6, alignItems: 'center' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: colors.backgroundSoft,
    maxWidth: 140,
  },
  dot: { width: 10, height: 10, borderRadius: 5 },
  chipText: { fontSize: 12, fontWeight: '600', color: colors.ink },
  poiPin: { width: 34, height: 34, borderRadius: 17, borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
  poiPinEmoji: { fontSize: 16 },
  alertBanner: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.danger, borderRadius: radius.md, padding: 12 },
  alertText: { flex: 1, color: '#fff', fontSize: 14, fontWeight: '600' },
  alertOpen: { color: '#fff', fontSize: 13, textDecorationLine: 'underline' },
  departCard: { backgroundColor: colors.backgroundSoft, borderRadius: radius.md, padding: 12, gap: 8 },
  departTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  departTitle: { flex: 1, fontSize: 14, fontWeight: '600', color: colors.primary },
  departSub: { fontSize: 13, color: colors.ink },
  departSwitchLabel: { flex: 1, fontSize: 13, color: colors.ink },
  departWarn: { flex: 1, fontSize: 12, color: colors.danger },
  departHint: { fontSize: 11, color: colors.muted },
  planEntry: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.backgroundSoft, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 12 },
  planEntryTitle: { flex: 1, fontSize: 14, fontWeight: '700', color: colors.primary },
  planEntryText: { fontSize: 12, color: colors.ink, fontWeight: '500' },
  liveBar: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.backgroundSoft, borderRadius: radius.md, padding: 10 },
  liveText: { flex: 1, fontSize: 12, color: colors.ink },
  liveButtons: { flexDirection: 'row', gap: 6 },
  liveStop: { color: colors.danger },
  liveDot: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 3,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  liveInitial: { fontSize: 13, fontWeight: '900' },
  inviteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginLeft: 'auto',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  inviteLabel: { fontSize: 12, fontWeight: '600', color: colors.primary },
  stats: { flexDirection: 'row' },
  actions: { flexDirection: 'row', gap: 8 },
  action: { flex: 1, paddingHorizontal: 4 },
  hint: { fontSize: 11, color: colors.muted, textAlign: 'center' },
  section: { fontSize: 13, fontWeight: '700', color: colors.primary, textTransform: 'uppercase' },
  empty: { color: colors.muted, fontSize: 13, paddingVertical: 12, textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  thumb: { width: 48, height: 48, borderRadius: radius.sm, backgroundColor: colors.backgroundSoft },
  thumbIcon: { alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1 },
  rowTitle: { fontSize: 15, fontWeight: '600', color: colors.primary },
  rowSub: { fontSize: 12, color: colors.muted, marginTop: 2 },
});
