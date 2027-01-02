import { Image } from 'expo-image';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, Linking, ScrollView, Share, StyleSheet, View } from 'react-native';
import { ActionSheet, type SheetAction } from '@/components/ActionSheet';
import { Icon } from '@/components/Icon';
import { MarkdownView } from '@/components/MarkdownView';
import { Text } from '@/components/Text';
import { Button } from '@/components/ui';
import { createPlanStop, listTrips, PlanError } from '@/db/repo';
import { useI18n } from '@/i18n';
import { articleBody, articleTitle, type ExploreArticle } from '@/lib/explore';
import { coverUrl, readExploreCache } from '@/lib/explore-data';
import { formatDateTime } from '@/lib/format';
import { markdownToText } from '@/lib/markdown';
import { directionsUrl, MAX_NOTE, MAX_TITLE } from '@/lib/plan';
import { supabase } from '@/lib/supabase';
import { colors, radius } from '@/theme';

const hostOf = (url: string) => {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return url;
  }
};

export default function ArticleScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const { t, lang } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [article, setArticle] = useState<ExploreArticle | null | undefined>(undefined);
  const [tripChoices, setTripChoices] = useState<SheetAction[] | null>(null);

  useEffect(() => {
    readExploreCache(db).then((cache) => setArticle(cache?.articles.find((a) => a.id === id) ?? null));
  }, [db, id]);

  if (article === undefined) return <Text style={styles.muted}>{t('common.loading')}</Text>;
  if (article === null) return <Text style={[styles.muted, styles.pad]}>{t('news.notFound')}</Text>;
  const title = articleTitle(article, lang);
  const cover = supabase ? coverUrl(supabase, article.cover_path) : null;
  const located = article.lat !== null && article.lng !== null;

  async function addToPlan(a: ExploreArticle) {
    const mine = (await listTrips(db)).filter((trip) => trip.owner_id === null && trip.access_lost === 0).slice(0, 8);
    if (mine.length === 0) {
      Alert.alert(t('explore.noOwnTrips'));
      return;
    }
    setTripChoices(
      mine.map((trip) => ({
        label: trip.name,
        onPress: async () => {
          try {
            await createPlanStop(db, trip.id, { kind: 'poi', title: title.slice(0, MAX_TITLE), note: (a.source_url ?? '').slice(0, MAX_NOTE), lat: a.lat!, lng: a.lng!, plannedAt: null });
            Alert.alert(t('explore.added', { trip: trip.name }), undefined, [
              { text: t('common.close'), style: 'cancel' },
              { text: t('plan.title'), onPress: () => router.push({ pathname: '/trip/[id]/plan', params: { id: String(trip.id) } }) },
            ]);
          } catch (e) {
            Alert.alert(e instanceof PlanError && e.reason === 'too_many' ? t('explore.planFull') : t('explore.addFailed'));
          }
        },
      }))
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Stack.Screen options={{ title: t(article.kind === 'idea' ? 'news.kind.idea' : 'news.kind.news') }} />
      {cover && <Image source={{ uri: cover }} style={styles.cover} contentFit="cover" cachePolicy="disk" accessibilityIgnoresInvertColors />}
      <View style={styles.body}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.muted}>
          {[article.published_at ? t('news.published', { time: formatDateTime(Date.parse(article.published_at), lang) }) : '', article.expires_at ? t('news.expires', { time: formatDateTime(Date.parse(article.expires_at), lang) }) : ''].filter(Boolean).join(' · ')}
        </Text>
        <MarkdownView source={articleBody(article, lang)} />
        {article.source_url && (
          <View style={styles.source}>
            <Text style={styles.muted}>{t('news.source', { host: hostOf(article.source_url) })}</Text>
            <Button label={t('news.readSource')} icon="external-link" variant="secondary" onPress={() => Linking.openURL(article.source_url!)} />
          </View>
        )}
        {located && (
          <View style={styles.actions}>
            <Button label={t('explore.navigate')} icon="navigation" variant="secondary" compact onPress={() => Linking.openURL(directionsUrl(article.lat!, article.lng!))} style={styles.action} />
            <Button label={t('explore.addToPlan')} icon="list-checks" variant="accent" compact onPress={() => addToPlan(article)} style={styles.action} />
          </View>
        )}
        <Button
          label={t('explore.share')}
          icon="share-2"
          variant="secondary"
          onPress={() => Share.share({ message: [title, markdownToText(articleBody(article, lang)).slice(0, 300), article.source_url ?? ''].filter(Boolean).join('\n\n') })}
        />
      </View>
      <ActionSheet visible={tripChoices !== null} title={t('explore.chooseTrip')} actions={tripChoices ?? []} onClose={() => setTripChoices(null)} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { paddingBottom: 40 },
  pad: { padding: 24 },
  cover: { width: '100%', aspectRatio: 16 / 9, backgroundColor: colors.backgroundSoft },
  body: { padding: 16, gap: 12 },
  title: { fontSize: 22, lineHeight: 32, fontWeight: '700', color: colors.primary },
  muted: { fontSize: 12, color: colors.muted },
  source: { gap: 6, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 12 },
  actions: { flexDirection: 'row', gap: 8 },
  action: { flex: 1 },
  card: { borderRadius: radius.lg },
});
