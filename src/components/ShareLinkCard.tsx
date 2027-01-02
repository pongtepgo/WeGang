import { useCallback, useEffect, useState } from 'react';
import { Alert, Share, StyleSheet, Switch, View } from 'react-native';
import { Text } from '@/components/Text';
import type { Trip } from '@/db/types';
import { useI18n } from '@/i18n';
import { groupErrorKey } from '@/lib/group-errors';
import { supabase } from '@/lib/supabase';
import { createShareLink, getShareLink, revokeShareLink, shareUrl, type ShareLink } from '@/sync/groups';
import { colors } from '@/theme';
import { Button, Card } from './ui';

/**
 * Owner-only: a public, read-only web link to the trip. Anyone with the link sees the trip's places,
 * photos, videos and (optionally) routes; never live locations.
 * `ensureUploaded` backs the trip up first if it is not on the server yet; it returns the trip uuid or null.
 */
export function ShareLinkCard({ trip, ensureUploaded }: { trip: Trip; ensureUploaded: () => Promise<string | null> }) {
  const { t } = useI18n();
  const [link, setLink] = useState<ShareLink | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [showRoutes, setShowRoutes] = useState(true);
  const [trimEnds, setTrimEnds] = useState(true);
  const [showPlan, setShowPlan] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!supabase || trip.on_server !== 1) {
      setLoaded(true);
      return;
    }
    try {
      setLink(await getShareLink(supabase, trip.uuid));
      setError(null);
    } catch {
      // Offline: keep what we have.
    } finally {
      setLoaded(true);
    }
  }, [trip.uuid, trip.on_server]);

  useEffect(() => {
    load();
  }, [load]);

  async function create() {
    if (!supabase) return;
    setBusy(true);
    setError(null);
    try {
      const uuid = await ensureUploaded();
      if (!uuid) {
        setError(t('group.backupFailed'));
        return;
      }
      const token = await createShareLink(supabase, uuid, showRoutes, showRoutes && trimEnds, showPlan);
      setLink({ token, show_routes: showRoutes, trim_route_ends: showRoutes && trimEnds, show_plan: showPlan, created_at: new Date().toISOString() });
    } catch (e) {
      setError(t(groupErrorKey(e)));
    } finally {
      setBusy(false);
    }
  }

  function confirmReplace() {
    Alert.alert(t('share.replaceTitle'), t('share.replaceBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('share.replace'), style: 'destructive', onPress: () => setLink(null) },
    ]);
  }

  function confirmRevoke() {
    Alert.alert(t('share.revokeTitle'), t('share.revokeBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('share.revoke'),
        style: 'destructive',
        onPress: async () => {
          if (!supabase) return;
          setBusy(true);
          try {
            await revokeShareLink(supabase, trip.uuid);
            setLink(null);
          } catch (e) {
            setError(t(groupErrorKey(e)));
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  }

  const url = link ? shareUrl(link.token) : null;
  return (
    <Card style={styles.card}>
      <Text style={styles.body}>{t('share.explain')}</Text>
      {!loaded ? (
        <Text style={styles.muted}>{t('common.loading')}</Text>
      ) : link ? (
        <>
          {url ? (
            <Text selectable style={styles.url}>
              {url}
            </Text>
          ) : (
            <Text style={styles.error}>{t('share.noWebUrl')}</Text>
          )}
          <Text style={styles.muted}>
            {link.show_routes ? (link.trim_route_ends ? t('share.optRoutesTrimmed') : t('share.optRoutes')) : t('share.optNoRoutes')}
            {link.show_plan ? ` · ${t('share.optPlan')}` : ''}
          </Text>
          {url && <Button label={t('share.send')} onPress={() => Share.share({ message: t('share.message', { trip: trip.name, url }) })} />}
          <View style={styles.row}>
            <Button label={t('share.newLink')} variant="secondary" onPress={confirmReplace} style={styles.flex} disabled={busy} />
            <Button label={t('share.revoke')} variant="secondary" onPress={confirmRevoke} style={styles.flex} loading={busy} />
          </View>
        </>
      ) : (
        <>
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>{t('share.showRoutes')}</Text>
            <Switch value={showRoutes} onValueChange={setShowRoutes} />
          </View>
          <View style={styles.switchRow}>
            <Text style={[styles.switchLabel, !showRoutes && styles.disabled]}>{t('share.trimEnds')}</Text>
            <Switch value={showRoutes && trimEnds} onValueChange={setTrimEnds} disabled={!showRoutes} />
          </View>
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>{t('share.showPlan')}</Text>
            <Switch value={showPlan} onValueChange={setShowPlan} />
          </View>
          <Button label={t('share.create')} onPress={create} loading={busy} />
        </>
      )}
      {error && <Text style={styles.error}>{error}</Text>}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: 10 },
  body: { fontSize: 14, color: colors.ink, lineHeight: 20 },
  muted: { fontSize: 13, color: colors.muted },
  error: { fontSize: 13, color: colors.danger },
  url: { fontSize: 13, color: colors.primary, fontWeight: '600' },
  row: { flexDirection: 'row', gap: 8 },
  flex: { flex: 1 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  switchLabel: { flex: 1, fontSize: 14, color: colors.ink },
  disabled: { color: colors.muted },
});
