import { Image } from 'expo-image';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Text, TextInput } from '@/components/Text';
import { Button } from '@/components/ui';
import { deleteMedia, getMedia, updateMediaCaption } from '@/db/repo';
import type { Media } from '@/db/types';
import { useSync } from '@/sync/SyncProvider';
import { useI18n } from '@/i18n';
import { formatCoord, formatDateTime } from '@/lib/format';
import { mediaFileExists, resolveMediaUri } from '@/lib/media-files';
import { colors, radius } from '@/theme';

function VideoPlayerView({ uri, height }: { uri: string; height: number }) {
  const player = useVideoPlayer(uri);
  return (
    <VideoView
      player={player}
      style={{ width: '100%', height }}
      nativeControls
      contentFit="contain"
      fullscreenOptions={{ enable: true }}
    />
  );
}

export default function MediaScreen() {
  const { mediaId } = useLocalSearchParams<{ id: string; mediaId: string }>();
  const db = useSQLiteContext();
  const { syncNow } = useSync();
  const router = useRouter();
  const { t, lang } = useI18n();
  const { height } = useWindowDimensions();
  const [media, setMedia] = useState<Media | null>(null);
  const [caption, setCaption] = useState('');
  const [saving, setSaving] = useState(false);
  const [readOnlyBy, setReadOnlyBy] = useState<string | null>(null);

  useEffect(() => {
    getMedia(db, Number(mediaId)).then(async (m) => {
      setMedia(m);
      setCaption(m?.caption ?? '');
      if (m && m.author_id !== null) {
        const member = await db.getFirstAsync<{ display_name: string }>(
          'SELECT display_name FROM trip_members_local WHERE trip_id = ? AND user_id = ?',
          m.trip_id,
          m.author_id
        );
        setReadOnlyBy(member?.display_name || t('group.unknownMember'));
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, mediaId]);

  if (!media) return <Text style={styles.loading}>{t('common.loading')}</Text>;

  const exists = mediaFileExists(media.path);
  const uri = resolveMediaUri(media.path);
  const viewerHeight = Math.round(height * 0.45);

  async function saveCaption() {
    if (!media) return;
    setSaving(true);
    try {
      await updateMediaCaption(db, media.id, caption.trim());
      void syncNow();
      router.back();
    } catch {
      Alert.alert(t('common.error'));
      setSaving(false);
    }
  }

  function confirmDelete() {
    if (!media) return;
    Alert.alert(t('media.deleteConfirm'), undefined, [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: async () => {
          await deleteMedia(db, media.id);
          void syncNow();
      router.back();
        },
      },
    ]);
  }

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: t(media.kind === 'photo' ? 'trip.kind.photo' : 'trip.kind.video') }} />
      {!exists ? (
        <Text style={styles.missing}>{t('media.missing')}</Text>
      ) : media.kind === 'photo' ? (
        <Image source={{ uri }} style={{ width: '100%', height: viewerHeight }} contentFit="contain" />
      ) : (
        <VideoPlayerView uri={uri} height={viewerHeight} />
      )}

      <View style={styles.meta}>
        <Text style={styles.metaText}>
          {t('media.takenAt')}: {formatDateTime(media.taken_at, lang)}
        </Text>
        <Text style={styles.metaText}>
          {media.lat !== null && media.lng !== null ? formatCoord(media.lat, media.lng) : t('trip.noLocation')}
        </Text>
      </View>

      {readOnlyBy !== null && <Text style={styles.readOnly}>{t('group.readOnly', { name: readOnlyBy })}</Text>}
      <Text style={styles.label}>{t('media.caption')}</Text>
      <TextInput
        style={styles.input}
        value={caption}
        onChangeText={setCaption}
        editable={readOnlyBy === null}
        placeholder={t('media.captionPlaceholder')}
        placeholderTextColor={colors.muted}
        multiline
        textAlignVertical="top"
        maxLength={1000}
      />
      {readOnlyBy === null && (
        <>
          <Button label={t('common.save')} onPress={saveCaption} loading={saving} />
          <Button label={t('common.delete')} variant="danger" onPress={confirmDelete} />
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 10 },
  loading: { padding: 24, color: colors.muted },
  missing: { padding: 40, textAlign: 'center', color: colors.muted },
  meta: { gap: 2 },
  readOnly: { fontSize: 13, color: colors.muted, backgroundColor: colors.background, padding: 10, borderRadius: radius.md },
  metaText: { fontSize: 13, color: colors.muted },
  label: { fontSize: 13, fontWeight: '700', color: colors.muted, marginTop: 6 },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    color: colors.ink,
    minHeight: 80,
  },
});
