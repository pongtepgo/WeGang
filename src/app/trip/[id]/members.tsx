import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Linking, ScrollView, Share, StyleSheet, View } from 'react-native';
import { Avatar } from '@/components/Avatar';
import { Text } from '@/components/Text';
import { useAuth } from '@/auth/AuthProvider';
import { ShareLinkCard } from '@/components/ShareLinkCard';
import { Button, Card } from '@/components/ui';
import { deleteTrip, getTrip, listMembers } from '@/db/repo';
import type { Trip, TripMember } from '@/db/types';
import { useI18n } from '@/i18n';
import { avatarInitial } from '@/lib/avatar';
import { useMemberAvatars } from '@/lib/member-avatars';
import { formatDateTime } from '@/lib/format';
import { groupErrorKey } from '@/lib/group-errors';
import { buildMemberViews, normalizeUserId, viewFor } from '@/lib/members';
import { supabase } from '@/lib/supabase';
import { createInvite, formatInviteCode, listInvites, memberWebUrl, removeMember, revokeInvite, type Invite } from '@/sync/groups';
import { useSync } from '@/sync/SyncProvider';
import { colors } from '@/theme';

const INVITE_DAYS = 7;

export default function MembersScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const tripId = Number(id);
  const db = useSQLiteContext();
  const router = useRouter();
  const { t, lang } = useI18n();
  const auth = useAuth();
  const sync = useSync();

  const [trip, setTrip] = useState<Trip | null>(null);
  const [members, setMembers] = useState<TripMember[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [newCode, setNewCode] = useState<string | null>(null);
  const [busy, setBusy] = useState<'invite' | 'leave' | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const isOwner = trip != null && trip.owner_id === null;
  const signedIn = auth.user !== null;

  const reload = useCallback(async () => {
    const [tr, mem] = await Promise.all([getTrip(db, tripId), listMembers(db, tripId)]);
    setTrip(tr);
    setMembers(mem);
    if (tr && tr.owner_id === null && tr.on_server === 1 && supabase) {
      try {
        const all = await listInvites(supabase, tr.uuid);
        const now = Date.now();
        setInvites(all.filter((i) => !i.revoked_at && Date.parse(i.expires_at) > now && i.uses < i.max_uses));
      } catch {
        // Offline: the list simply stays as it was.
      }
    }
  }, [db, tripId]);

  useEffect(() => {
    reload();
  }, [reload, sync.dataVersion]);
  // Keep the list current while this screen is open (people joining, leaving or being removed).
  const { requestSync } = sync;
  useFocusEffect(
    useCallback(() => {
      requestSync(true);
      const timer = setInterval(() => requestSync(true), 30_000);
      return () => clearInterval(timer);
    }, [requestSync])
  );

  const pictures = useMemberAvatars(members);
  const views = useMemo(
    () => buildMemberViews(members, auth.user?.id, { you: t('group.you'), unknown: t('group.unknownMember') }),
    [members, auth.user?.id, t]
  );

  /** Backs the trip up first if needed (links and invites need it on the server). Returns its uuid or null. */
  async function ensureUploaded(): Promise<string | null> {
    if (trip?.on_server === 1) return trip.uuid;
    await sync.syncNow();
    const refreshed = await getTrip(db, tripId);
    if (refreshed) setTrip(refreshed);
    return refreshed?.on_server === 1 ? refreshed.uuid : null;
  }
  async function createCode() {
    if (!supabase || !trip) return;
    setBusy('invite');
    setStatus(null);
    try {
      // The trip has to exist on the server before it can have members.
      let current = trip;
      if (current.on_server !== 1) {
        setStatus(t('group.backingUp'));
        const summary = await sync.syncNow();
        const refreshed = await getTrip(db, tripId);
        if (!refreshed || refreshed.on_server !== 1) {
          setStatus(`${t('group.backupFailed')}${detail(summary?.errors[0])}`);
          return;
        }
        current = refreshed;
        setTrip(refreshed);
      }
      const code = await createInvite(supabase, current.uuid, INVITE_DAYS);
      setNewCode(code);
      setStatus(null);
      await reload();
    } catch (e) {
      setStatus(`${t(groupErrorKey(e))}${detail(e instanceof Error ? e.message : String(e))}`);
    } finally {
      setBusy(null);
    }
  }

  /** Technical detail line under a friendly message, to make problems easy to report. */
  function detail(message: string | undefined): string {
    return message ? `\n${t('group.details', { message: message.slice(0, 160) })}` : '';
  }

  async function sendCode(code: string) {
    await Share.share({
      message: t('group.inviteShareMessage', { trip: trip?.name ?? '', code: formatInviteCode(code), days: INVITE_DAYS }),
    });
  }

  function revoke(invite: Invite) {
    Alert.alert(t('group.inviteRevoke'), formatInviteCode(invite.code), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('group.inviteRevoke'),
        style: 'destructive',
        onPress: async () => {
          if (!supabase) return;
          try {
            await revokeInvite(supabase, invite.id);
            if (newCode === invite.code) setNewCode(null);
            await reload();
          } catch (e) {
            Alert.alert(t(groupErrorKey(e)));
          }
        },
      },
    ]);
  }

  function remove(member: TripMember) {
    const name = member.display_name || t('group.unknownMember');
    Alert.alert(t('group.removeMember'), t('group.removeConfirm', { name }), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('group.removeMember'),
        style: 'destructive',
        onPress: async () => {
          if (!supabase || !trip) return;
          try {
            await removeMember(supabase, trip.uuid, member.user_id);
            await sync.syncNow();
            await reload();
          } catch (e) {
            Alert.alert(t(groupErrorKey(e)));
          }
        },
      },
    ]);
  }

  function leave() {
    Alert.alert(t('group.leaveConfirmTitle'), t('group.leaveConfirmBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('group.leave'),
        style: 'destructive',
        onPress: async () => {
          setBusy('leave');
          try {
            await deleteTrip(db, tripId); // queues the server-side leave
            void sync.syncNow();
            router.dismissAll();
            router.replace('/');
          } catch {
            Alert.alert(t('common.error'));
            setBusy(null);
          }
        },
      },
    ]);
  }

  if (!trip) return <Text style={styles.muted}>{t('common.loading')}</Text>;

  const roleLabel = (m: TripMember) =>
    m.role === 'owner' ? t('group.owner') : m.role === 'former' ? t('group.former') : t('group.member');

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Stack.Screen options={{ title: t('group.members') }} />

      <Card style={styles.card}>
        {members.length === 0 ? (
          <Text style={styles.muted}>{t('group.people', { n: 1 })}</Text>
        ) : (
          members.map((m) => {
            const isMe = m.user_id === normalizeUserId(auth.user?.id);
            const v = viewFor(views, isMe ? null : m.user_id, t('group.unknownMember'));
            return (
              <View key={m.user_id} style={styles.memberRow}>
                <Avatar uri={pictures.get(m.user_id)?.uri ?? null} cacheKey={pictures.get(m.user_id)?.cacheKey} initial={avatarInitial(m.display_name, null)} size={40} ringColor={v.color} color={v.color} />
                <View style={styles.memberText}>
                  <Text style={[styles.memberName, m.role === 'former' && styles.faded]}>{v.name}</Text>
                  <Text style={styles.memberRole}>{roleLabel(m)}</Text>
                </View>
                {isOwner && m.role === 'member' && (
                  <Button label={t('group.removeMember')} variant="secondary" onPress={() => remove(m)} style={styles.small} />
                )}
              </View>
            );
          })
        )}
      </Card>

      {isOwner && (
        <>
          <Text style={styles.section}>{t('group.invite')}</Text>
          {!signedIn ? (
            <Card style={styles.card}>
              <Text style={styles.body}>{t('group.needSignIn')}</Text>
              <Button label={t('group.goToSettings')} variant="secondary" onPress={() => router.push('/me')} />
            </Card>
          ) : (
            <Card style={styles.card}>
              <Button
                label={busy === 'invite' ? t('group.inviteCreating') : t('group.inviteCreate')}
                onPress={createCode}
                loading={busy === 'invite'}
              />
              {status && <Text style={styles.status}>{status}</Text>}
              {newCode && (
                <View style={styles.codeBox}>
                  <Text style={styles.codeLabel}>{t('group.inviteCode')}</Text>
                  <Text selectable style={styles.code}>
                    {formatInviteCode(newCode)}
                  </Text>
                  <Button label={t('group.inviteSend')} onPress={() => sendCode(newCode)} />
                </View>
              )}
              <Text style={styles.sub}>{t('group.inviteActive')}</Text>
              {invites.length === 0 ? (
                <Text style={styles.muted}>{t('group.inviteNone')}</Text>
              ) : (
                invites.map((inv) => (
                  <View key={inv.id} style={styles.inviteRow}>
                    <View style={styles.memberText}>
                      <Text selectable style={styles.inviteCode}>
                        {formatInviteCode(inv.code)}
                      </Text>
                      <Text style={styles.memberRole}>
                        {t('group.inviteDetails', {
                          date: formatDateTime(Date.parse(inv.expires_at), lang),
                          uses: inv.uses,
                          max: inv.max_uses,
                        })}
                      </Text>
                    </View>
                    <Button label={t('group.inviteRevoke')} variant="secondary" onPress={() => revoke(inv)} style={styles.small} />
                  </View>
                ))
              )}
            </Card>
          )}
        </>
      )}

      {isOwner && signedIn && (
        <>
          <Text style={styles.section}>{t('share.title')}</Text>
          <ShareLinkCard trip={trip} ensureUploaded={ensureUploaded} />
        </>
      )}
      {signedIn && trip.on_server === 1 && trip.access_lost === 0 && memberWebUrl(trip.uuid) && (
        <Button label={t('share.openWeb')} variant="secondary" onPress={() => Linking.openURL(memberWebUrl(trip.uuid)!)} />
      )}
      {!isOwner && trip.access_lost === 0 && (
        <Button label={t('group.leave')} variant="danger" onPress={leave} loading={busy === 'leave'} />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 12, paddingBottom: 40 },
  card: { gap: 10 },
  section: { fontSize: 13, fontWeight: '800', color: colors.muted, textTransform: 'uppercase', marginTop: 6 },
  sub: { fontSize: 13, fontWeight: '800', color: colors.muted, marginTop: 8 },
  body: { fontSize: 14, color: colors.ink, lineHeight: 20 },
  muted: { fontSize: 13, color: colors.muted, padding: 4 },
  status: { fontSize: 13, color: colors.danger },
  memberRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 },
  dot: { width: 14, height: 14, borderRadius: 7 },
  memberText: { flex: 1 },
  memberName: { fontSize: 15, fontWeight: '700', color: colors.ink },
  faded: { color: colors.muted },
  memberRole: { fontSize: 12, color: colors.muted, marginTop: 2 },
  small: { minHeight: 34, paddingHorizontal: 10 },
  codeBox: { backgroundColor: colors.background, borderRadius: 12, padding: 14, gap: 8, alignItems: 'stretch' },
  codeLabel: { fontSize: 12, color: colors.muted, textAlign: 'center' },
  code: { fontSize: 28, fontWeight: '800', letterSpacing: 3, color: colors.ink, textAlign: 'center' },
  inviteRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  inviteCode: { fontSize: 16, fontWeight: '800', letterSpacing: 1, color: colors.ink },
});
