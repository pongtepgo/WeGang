import * as Location from 'expo-location';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import MapView, { Marker, PROVIDER_GOOGLE } from 'react-native-maps';
import { Image } from 'expo-image';
import { Icon } from '@/components/Icon';
import { Text, TextInput } from '@/components/Text';
import * as WebBrowser from 'expo-web-browser';
import { useI18n } from '@/i18n';
import { legalUrl } from '@/lib/web-links';
import { articleBody, articleTitle, cacheIsStale, categoryName, listArticles, listPlaces, placeName, type ArticleKind, type ExploreArticle, type ExploreCache, type ListedPlace } from '@/lib/explore';
import { markdownToText } from '@/lib/markdown';
import { coverUrl, readExploreCache, refreshExplore } from '@/lib/explore-data';
import { distanceLabel, iconOf } from '@/lib/explore-ui';
import { formatDateTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { colors, radius } from '@/theme';

export default function ExploreScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const { t, lang } = useI18n();
  const [segment, setSegment] = useState<'places' | 'news'>('places');
  const [cache, setCache] = useState<ExploreCache | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [offline, setOffline] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [view, setView] = useState<'list' | 'map'>('list');
  const [here, setHere] = useState<{ lat: number; lng: number } | null>(null);
  const [locationAsked, setLocationAsked] = useState(false);
  const [newsKind, setNewsKind] = useState<ArticleKind | null>(null);

  const refresh = useCallback(async () => {
    if (!supabase) return;
    setRefreshing(true);
    try {
      setCache(await refreshExplore(db, supabase));
      setOffline(false);
    } catch {
      setOffline(true);
    } finally {
      setRefreshing(false);
    }
  }, [db]);

  // Show the copy on the phone at once; fetch a new one when it is old.
  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        const saved = await readExploreCache(db);
        if (!active) return;
        setCache(saved);
        setLoaded(true);
        if (cacheIsStale(saved, Date.now())) await refresh();
      })();
      // Use my position only if I already allowed it; otherwise a button asks.
      Location.getForegroundPermissionsAsync().then(async (perm) => {
        if (!perm.granted || !active) return;
        const last = await Location.getLastKnownPositionAsync();
        if (active && last) setHere({ lat: last.coords.latitude, lng: last.coords.longitude });
      });
      return () => {
        active = false;
      };
    }, [db, refresh])
  );

  async function askLocation() {
    setLocationAsked(true);
    const perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) return;
    const pos = (await Location.getLastKnownPositionAsync()) ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
    if (pos) setHere({ lat: pos.coords.latitude, lng: pos.coords.longitude });
  }

  const categories = cache?.categories ?? [];
  const byId = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const items = useMemo(
    () => listPlaces(cache?.places ?? [], { categoryId, query, here, lang }).filter((p) => byId.has(p.category_id)),
    [cache, categoryId, query, here, lang, byId]
  );
  const open = (p: ListedPlace) => router.push({ pathname: '/explore/[id]', params: { id: p.id } });

  const header = (
    <View style={styles.header}>
      <View style={styles.segments}>
        {(['places', 'news'] as const).map((s) => (
          <Pressable key={s} onPress={() => setSegment(s)} style={[styles.segment, segment === s && styles.segmentOn]} accessibilityRole="tab" accessibilityState={{ selected: segment === s }}>
            <Text style={[styles.segmentText, segment === s && styles.segmentTextOn]} numberOfLines={1}>
              {t(s === 'places' ? 'explore.tab.places' : 'explore.tab.news')}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
  if (segment === 'news') {
    const articles = listArticles(cache?.articles ?? [], { kind: newsKind, now: Date.now() });
    const openArticle = (a: ExploreArticle) => router.push({ pathname: '/explore/article/[id]', params: { id: a.id } });
    return (
      <View style={styles.container}>
        {header}
        <View style={styles.controls}>
          <View style={styles.chipsRow}>
            {([null, 'news', 'idea'] as const).map((k) => {
              const on = newsKind === k;
              return (
                <Pressable key={k ?? 'all'} onPress={() => setNewsKind(k)} style={[styles.chip, on && styles.chipOn]}>
                  <Text style={[styles.chipText, on && styles.chipTextOn]}>{t(k === null ? 'news.all' : k === 'news' ? 'news.kind.news' : 'news.kind.idea')}</Text>
                </Pressable>
              );
            })}
          </View>
          {offline && (
            <View style={styles.notice}>
              <Icon name="wifi-off" size={16} color={colors.muted} />
              <Text style={styles.noticeText}>{cache ? t('explore.offline') : t('explore.neverLoaded')}</Text>
            </View>
          )}
        </View>
        <FlatList
          data={articles}
          keyExtractor={(a) => a.id}
          contentContainerStyle={styles.list}
          refreshing={refreshing}
          onRefresh={refresh}
          ListEmptyComponent={<Text style={styles.empty}>{!loaded || (refreshing && !cache) ? t('explore.loading') : t('news.empty')}</Text>}
          renderItem={({ item }) => {
            const cover = supabase ? coverUrl(supabase, item.cover_path) : null;
            return (
              <Pressable onPress={() => openArticle(item)} style={styles.card} accessibilityRole="button">
                {cover ? (
                  <Image source={{ uri: cover }} style={styles.cover} contentFit="cover" cachePolicy="disk" accessibilityIgnoresInvertColors />
                ) : (
                  <View style={[styles.cover, styles.coverEmpty]}>
                    <Icon name={item.kind === 'idea' ? 'compass' : 'newspaper'} size={36} color={colors.primary} />
                  </View>
                )}
                <View style={styles.cardBody}>
                  <View style={styles.badges}>
                    <Text style={styles.badge}>{t(item.kind === 'idea' ? 'news.kind.idea' : 'news.kind.news')}</Text>
                    {item.pinned && (
                      <View style={styles.pinned}>
                        <Icon name="pin" size={12} color={colors.primary} />
                        <Text style={styles.pinnedText}>{t('news.pinned')}</Text>
                      </View>
                    )}
                  </View>
                  <Text style={styles.cardTitle} numberOfLines={2}>{articleTitle(item, lang)}</Text>
                  <Text style={styles.cardText} numberOfLines={2}>{markdownToText(articleBody(item, lang))}</Text>
                  {item.published_at && <Text style={styles.itemSub}>{formatDateTime(Date.parse(item.published_at), lang)}</Text>}
                </View>
              </Pressable>
            );
          }}
        />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {header}
      <View style={styles.controls}>
        <View style={styles.searchBox}>
          <Icon name="search" size={18} color={colors.muted} />
          <TextInput style={styles.search} value={query} onChangeText={setQuery} placeholder={t('explore.search')} placeholderTextColor={colors.muted} returnKeyType="search" />
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} keyboardShouldPersistTaps="handled">
          <Pressable onPress={() => setCategoryId(null)} style={[styles.chip, categoryId === null && styles.chipOn]}>
            <Text style={[styles.chipText, categoryId === null && styles.chipTextOn]}>{t('explore.all')}</Text>
          </Pressable>
          {categories.map((c) => {
            const on = categoryId === c.id;
            return (
              <Pressable key={c.id} onPress={() => setCategoryId(on ? null : c.id)} style={[styles.chip, on && styles.chipOn]}>
                <Icon name={iconOf(c.icon)} size={15} color={on ? colors.onAccent : c.color} />
                <Text style={[styles.chipText, on && styles.chipTextOn]}>{categoryName(c, lang)}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
        <View style={styles.row}>
          <View style={styles.viewSwitch}>
            {(['list', 'map'] as const).map((v) => (
              <Pressable key={v} onPress={() => setView(v)} style={[styles.viewOption, view === v && styles.viewOptionOn]} accessibilityRole="tab" accessibilityState={{ selected: view === v }}>
                <Icon name={v} size={16} color={view === v ? colors.onPrimary : colors.primary} />
                <Text style={[styles.viewText, view === v && styles.viewTextOn]}>{t(v === 'list' ? 'explore.view.list' : 'explore.view.map')}</Text>
              </Pressable>
            ))}
          </View>
          {!here && !locationAsked && (
            <Pressable onPress={askLocation} style={styles.locate} accessibilityRole="button">
              <Icon name="locate" size={16} color={colors.primary} />
              <Text style={styles.locateText} numberOfLines={1}>
                {t('explore.useLocation')}
              </Text>
            </Pressable>
          )}
        </View>
        {offline && (
          <View style={styles.notice}>
            <Icon name="wifi-off" size={16} color={colors.muted} />
            <Text style={styles.noticeText}>{cache ? t('explore.offline') : t('explore.neverLoaded')}</Text>
          </View>
        )}
      </View>
      {view === 'map' ? (
        <View style={styles.flex}>
          <MapView
            style={styles.flex}
            provider={PROVIDER_GOOGLE}
            showsUserLocation
            customMapStyle={colors.mapStyle}
            initialRegion={here ? { latitude: here.lat, longitude: here.lng, latitudeDelta: 0.5, longitudeDelta: 0.5 } : { latitude: 13.75, longitude: 100.5, latitudeDelta: 8, longitudeDelta: 8 }}
          >
            {items.map((p) =>
              p.lat !== null && p.lng !== null ? (
                <Marker key={p.id} coordinate={{ latitude: p.lat, longitude: p.lng }} title={placeName(p, lang)} description={byId.get(p.category_id) ? categoryName(byId.get(p.category_id)!, lang) : undefined} onCalloutPress={() => open(p)}>
                  <View style={[styles.pin, { backgroundColor: byId.get(p.category_id)?.color ?? colors.primary }]}>
                    <Icon name={iconOf(byId.get(p.category_id)?.icon ?? '')} size={16} color="#fff" />
                  </View>
                </Marker>
              ) : null
            )}
          </MapView>
          <Text style={styles.mapNote}>{t('explore.noLocationOnMap')}</Text>
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(p) => p.id}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          refreshing={refreshing}
          onRefresh={refresh}
          ListEmptyComponent={
            <Text style={styles.empty}>{!loaded || (refreshing && !cache) ? t('explore.loading') : query ? t('explore.emptySearch') : t('explore.empty')}</Text>
          }
          ListFooterComponent={
            cache === null ? undefined : (
              <View style={styles.footer}>
                <Text style={styles.footerText}>{t('explore.updated', { time: formatDateTime(cache.fetchedAt, lang) })}</Text>
                {cache.places.some((p) => p.source === 'osm') && (
                  <Text style={[styles.footerText, styles.osmLink]} onPress={() => { const url = legalUrl('open-data', lang); if (url) WebBrowser.openBrowserAsync(url); }} accessibilityRole="link">
                    {t('explore.osm')}
                  </Text>
                )}
              </View>
            )
          }
          renderItem={({ item }) => {
            const cat = byId.get(item.category_id);
            return (
              <Pressable onPress={() => open(item)} style={styles.item} accessibilityRole="button">
                <View style={[styles.itemIcon, { backgroundColor: cat?.color ?? colors.primary }]}>
                  <Icon name={iconOf(cat?.icon ?? '')} size={20} color="#fff" />
                </View>
                <View style={styles.itemText}>
                  <Text style={styles.itemName} numberOfLines={2}>
                    {placeName(item, lang)}
                  </Text>
                  <Text style={styles.itemSub} numberOfLines={1}>
                    {[cat ? categoryName(cat, lang) : '', item.phones[0] ?? '', item.distance !== null ? distanceLabel(item.distance, t) : ''].filter(Boolean).join(' · ')}
                  </Text>
                </View>
                <Icon name="chevron-right" size={18} color={colors.muted} />
              </Pressable>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  osmLink: { textDecorationLine: 'underline' },
  container: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  header: { paddingHorizontal: 16, paddingTop: 12 },
  segments: { flexDirection: 'row', backgroundColor: colors.backgroundSoft, borderRadius: radius.md, padding: 4 },
  segment: { flex: 1, paddingVertical: 8, borderRadius: radius.sm, alignItems: 'center' },
  segmentOn: { backgroundColor: colors.primary },
  segmentText: { fontSize: 13, color: colors.primary },
  segmentTextOn: { color: colors.onPrimary, fontWeight: '600' },
  controls: { paddingHorizontal: 16, paddingTop: 12, gap: 10 },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: 12 },
  search: { flex: 1, paddingVertical: 10, fontSize: 15, color: colors.ink },
  chips: { gap: 8, paddingRight: 16 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { fontSize: 13, color: colors.ink },
  chipTextOn: { color: colors.onAccent, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  viewSwitch: { flexDirection: 'row', borderWidth: 1, borderColor: colors.primary, borderRadius: 999, overflow: 'hidden' },
  viewOption: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, paddingVertical: 6 },
  viewOptionOn: { backgroundColor: colors.primary },
  viewText: { fontSize: 13, color: colors.primary },
  viewTextOn: { color: colors.onPrimary, fontWeight: '600' },
  locate: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4 },
  locateText: { flex: 1, fontSize: 12, color: colors.primary, textDecorationLine: 'underline' },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.backgroundSoft, borderRadius: radius.sm, padding: 8 },
  noticeText: { flex: 1, fontSize: 12, color: colors.muted },
  list: { padding: 16, gap: 8, paddingBottom: 40 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  itemIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  itemText: { flex: 1, gap: 2 },
  itemName: { fontSize: 15, fontWeight: '600', color: colors.primary },
  itemSub: { fontSize: 12, color: colors.muted },
  empty: { textAlign: 'center', color: colors.muted, marginTop: 40, fontSize: 14 },
  footer: { paddingVertical: 12, gap: 4 },
  footerText: { fontSize: 11, color: colors.muted, textAlign: 'center' },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  card: { borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, overflow: 'hidden' },
  cover: { width: '100%', aspectRatio: 16 / 9, backgroundColor: colors.backgroundSoft },
  coverEmpty: { alignItems: 'center', justifyContent: 'center' },
  cardBody: { padding: 12, gap: 4 },
  badges: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  badge: { backgroundColor: colors.accent, color: colors.onAccent, fontSize: 11, fontWeight: '600', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: 'hidden' },
  pinned: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  pinnedText: { fontSize: 11, color: colors.primary },
  cardTitle: { fontSize: 16, fontWeight: '700', color: colors.primary },
  cardText: { fontSize: 13, color: colors.ink, lineHeight: 20 },
  pin: { width: 30, height: 30, borderRadius: 15, borderWidth: 2, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  mapNote: { fontSize: 11, color: colors.muted, textAlign: 'center', padding: 8 },
});
