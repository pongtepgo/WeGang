import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '@/components/Text';
import { useAuth } from '@/auth/AuthProvider';
import { ActionSheet } from '@/components/ActionSheet';
import { Avatar } from '@/components/Avatar';
import { Icon } from '@/components/Icon';
import { Button, Card } from '@/components/ui';
import { getKv, setKv } from '@/db/repo';
import { useI18n, type LangPreference } from '@/i18n';
import { avatarInitial, type AvatarProfile } from '@/lib/avatar';
import { avatarUrl, pickAndUploadAvatar, removeAvatar } from '@/lib/avatar-upload';
import { buildDiagnostics } from '@/lib/diagnostics';
import { formatDateTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { switchTheme } from '@/lib/theme-choice';
import { legalUrl } from '@/lib/web-links';
import { DEFAULT_QUALITY, KV_QUALITY, type QualityPreset } from '@/location/presets';
import { useSync } from '@/sync/SyncProvider';
import { colors, themeName, type ThemeName } from '@/theme';
import type { IconName } from '@/theme/icon-glyphs';

const LANGUAGES: LangPreference[] = ['system', 'th', 'en'];
const QUALITIES: QualityPreset[] = ['saver', 'balanced', 'detailed'];

function Option({ label, desc, selected, onPress }: { label: string; desc?: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.option} accessibilityRole="radio" accessibilityState={{ selected }}>
      <View style={[styles.radio, selected && styles.radioOn]}>{selected && <View style={styles.radioDot} />}</View>
      <View style={styles.optionText}>
        <Text style={styles.optionLabel}>{label}</Text>
        {desc ? <Text style={styles.optionDesc}>{desc}</Text> : null}
      </View>
    </Pressable>
  );
}

function LinkRow({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.linkRow} accessibilityRole="link">
      <Icon name={icon} size={20} color={colors.primary} />
      <Text style={styles.linkLabel}>{label}</Text>
      <Icon name="chevron-right" size={18} color={colors.muted} />
    </Pressable>
  );
}
function openLegal(page: 'terms' | 'privacy', lang: 'th' | 'en') {
  const url = legalUrl(page, lang);
  if (url) WebBrowser.openBrowserAsync(url);
}
export default function SettingsScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const { t, lang, preference, setPreference } = useI18n();
  const auth = useAuth();
  const sync = useSync();
  const [quality, setQuality] = useState<QualityPreset>(DEFAULT_QUALITY);
  const [signingIn, setSigningIn] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [nameSaved, setNameSaved] = useState(false);
  const userId = auth.user?.id ?? null;

  // The name friends see in shared trips (starts as the Google account name) and the profile picture.
  const [profile, setProfile] = useState<AvatarProfile | null>(null);
  const [pictureUrl, setPictureUrl] = useState<string | null>(null);
  const [pictureMenu, setPictureMenu] = useState(false);
  const [pictureBusy, setPictureBusy] = useState(false);
  const [profileVersion, setProfileVersion] = useState(0);
  useEffect(() => {
    if (!supabase || !userId) {
      setProfile(null);
      setPictureUrl(null);
      return;
    }
    let active = true;
    supabase
      .from('profiles')
      .select('display_name, avatar_url, avatar_path')
      .eq('id', userId)
      .maybeSingle()
      .then(async ({ data }) => {
        if (!active || !data) return;
        setDisplayName(data.display_name ?? '');
        setProfile(data);
        const url = supabase ? await avatarUrl(supabase, data) : null;
        if (active) setPictureUrl(url);
      });
    return () => {
      active = false;
    };
  }, [userId, profileVersion]);
  async function changePicture() {
    if (!supabase || !userId) return;
    setPictureBusy(true);
    try {
      const result = await pickAndUploadAvatar(supabase, userId);
      if (result === 'done') setProfileVersion((v) => v + 1);
      else if (result === 'too-large') Alert.alert(t('avatar.tooLarge'));
      else if (result === 'denied') Alert.alert(t('avatar.denied'));
    } catch {
      Alert.alert(t('avatar.failed'));
    } finally {
      setPictureBusy(false);
    }
  }
  async function clearPicture() {
    if (!supabase || !userId) return;
    setPictureBusy(true);
    try {
      await removeAvatar(supabase, userId);
      setProfileVersion((v) => v + 1);
    } catch {
      Alert.alert(t('avatar.failed'));
    } finally {
      setPictureBusy(false);
    }
  }
  async function shareDiagnostics() {
    try {
      const report = await buildDiagnostics(db, {
        client: supabase,
        userId,
        lastErrors: sync.lastSummary?.errors ?? [],
      });
      await Share.share({ message: report });
    } catch (e) {
      Alert.alert(t('common.error'), e instanceof Error ? e.message : undefined);
    }
  }

  async function saveDisplayName() {
    const name = displayName.trim().slice(0, 40);
    if (!supabase || !userId || !name) return;
    const { error } = await supabase.from('profiles').update({ display_name: name }).eq('id', userId);
    if (error) {
      Alert.alert(t('group.actionFailed'));
      return;
    }
    setDisplayName(name);
    setNameSaved(true);
    setTimeout(() => setNameSaved(false), 2000);
  }

  useEffect(() => {
    getKv(db, KV_QUALITY).then((v) => {
      if (v === 'saver' || v === 'balanced' || v === 'detailed') setQuality(v);
    });
  }, [db]);

  function chooseQuality(q: QualityPreset) {
    setQuality(q);
    setKv(db, KV_QUALITY, q);
  }

  async function signIn() {
    setSigningIn(true);
    try {
      await auth.signInWithGoogle();
    } catch {
      Alert.alert(t('account.signInFailed'));
    } finally {
      setSigningIn(false);
    }
  }

  async function restore() {
    const result = await sync.restoreNow();
    if (!result) return;
    if (result.errors.length > 0) {
      Alert.alert(t('account.restoreProblem', { message: result.errors[0] }));
    } else if (result.trips === 0 && result.files === 0) {
      Alert.alert(t('account.restoreNothing'));
    } else {
      Alert.alert(t('account.restoreDone', { trips: result.trips, points: result.points, files: result.files }));
    }
  }

  const pending = sync.pending;
  const hasPending = !!pending && pending.records + pending.points + pending.deletes > 0;
  const [deleting, setDeleting] = useState(false);

  function confirmDelete() {
    Alert.alert(t('account.deleteAccountTitle'), t('account.deleteAccountBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('account.deleteAccountConfirm'),
        style: 'destructive',
        onPress: async () => {
          setDeleting(true);
          const result = await auth.deleteAccount();
          setDeleting(false);
          if (!result.ok) Alert.alert(t('account.deleteFailed'), result.message ?? '');
        },
      },
    ]);
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.profileHeader}>
        <Pressable
          onPress={() => setPictureMenu(true)}
          disabled={!auth.user || pictureBusy}
          accessibilityRole="button"
          accessibilityLabel={t('avatar.change')}
        >
          <Avatar uri={pictureUrl} initial={avatarInitial(displayName, auth.user?.email)} size={84} />
          {auth.user && (
            <View style={styles.cameraBadge}>
              <Icon name="camera" size={14} color={colors.onAccent} />
            </View>
          )}
        </Pressable>
        <Text style={styles.profileName} numberOfLines={1}>
          {auth.user ? displayName || auth.user.email || '' : t('me.signedOutName')}
        </Text>
        <Text style={styles.profileSub} numberOfLines={1}>
          {auth.user ? auth.user.email ?? '' : t('me.signedOutHint')}
        </Text>
      </View>
      <ActionSheet
        visible={pictureMenu}
        title={t('avatar.change')}
        onClose={() => setPictureMenu(false)}
        actions={[
          { label: t('avatar.choose'), onPress: changePicture },
          ...(profile?.avatar_path ? [{ label: t('avatar.remove'), onPress: clearPicture, destructive: true }] : []),
        ]}
      />
      <Text style={styles.section}>{t('account.title')}</Text>
      <Card style={styles.guide}>
        {!auth.configured ? (
          <Text style={styles.guideText}>{t('account.notConfigured')}</Text>
        ) : !auth.user ? (
          <>
            <Text style={styles.guideText}>{t('account.signedOut')}</Text>
            <Button label={t('account.signInGoogle')} onPress={signIn} loading={signingIn || auth.loading} />
          </>
        ) : (
          <>
            <Text style={styles.guideText}>{t('account.signedInAs', { email: auth.user.email ?? '' })}</Text>
            <Text style={styles.fieldLabel}>{t('account.displayName')}</Text>
            <TextInput
              style={styles.input}
              value={displayName}
              onChangeText={(v) => {
                setDisplayName(v);
                setNameSaved(false);
              }}
              onEndEditing={saveDisplayName}
              maxLength={40}
              placeholder={t('account.displayName')}
              placeholderTextColor={colors.muted}
              returnKeyType="done"
            />
            <Text style={styles.note}>{nameSaved ? t('account.displayNameSaved') : t('account.displayNameHint')}</Text>
            <Text style={styles.guideText}>
              {sync.lastSyncAt
                ? t('account.lastSync', { time: formatDateTime(sync.lastSyncAt, lang) })
                : t('account.neverSynced')}
            </Text>
            {pending && (
              <Text style={styles.guideText}>
                {hasPending
                  ? t('account.waiting', { records: pending.records, points: pending.points, files: pending.files })
                  : t('account.upToDate')}
              </Text>
            )}
            {sync.lastSummary && sync.lastSummary.skippedLarge > 0 && (
              <Text style={styles.guideText}>{t('account.skippedLarge', { n: sync.lastSummary.skippedLarge })}</Text>
            )}
            {sync.lastSummary && sync.lastSummary.reidentified > 0 && (
              <Text style={styles.guideText}>{t('account.reidentified', { n: sync.lastSummary.reidentified })}</Text>
            )}
            {sync.lastSummary?.errors.slice(0, 3).map((message) => (
              <Text key={message} style={styles.error}>
                {t('account.syncProblem', { message })}
              </Text>
            ))}
            <Button
              label={sync.syncing && !sync.step?.startsWith('restore') ? t('account.syncing') : t('account.syncNow')}
              onPress={sync.syncNow}
              loading={sync.syncing}
            />
            <Button label={sync.step?.startsWith('restore') ? t('account.restoring') : t('account.restore')} variant="secondary" onPress={restore} disabled={sync.syncing} />
            <Text style={styles.note}>{t('account.restoreHint')}</Text>
            <Button label={t('account.signOut')} variant="secondary" onPress={auth.signOut} />
            <Text style={styles.note}>{t('account.signOutNote')}</Text>
            <Button label={t('account.deleteAccount')} variant="danger" onPress={confirmDelete} loading={deleting} />
          </>
        )}
      </Card>

      <Text style={styles.section}>{t('settings.types')}</Text>
      <Card>
        <Button label={t('poi.typeManage')} variant="secondary" onPress={() => router.push('/poi-types')} />
      </Card>

      <Text style={styles.section}>{t('settings.language')}</Text>
      <Card>
        {LANGUAGES.map((l) => (
          <Option key={l} label={t(`settings.language.${l}`)} selected={preference === l} onPress={() => setPreference(l)} />
        ))}
      </Card>

      <Text style={styles.section}>{t('settings.theme')}</Text>
      <Card>
        {(['light', 'dark'] as ThemeName[]).map((name) => (
          <Option
            key={name}
            label={t(name === 'light' ? 'settings.theme.light' : 'settings.theme.dark')}
            selected={themeName === name}
            onPress={() => {
              if (name !== themeName) void switchTheme(db, name);
            }}
          />
        ))}
        <Text style={styles.note}>{t('settings.theme.hint')}</Text>
      </Card>
      <Text style={styles.section}>{t('settings.quality')}</Text>
      <Card>
        {QUALITIES.map((q) => (
          <Option
            key={q}
            label={t(`settings.quality.${q}`)}
            desc={t(`settings.quality.${q}.desc`)}
            selected={quality === q}
            onPress={() => chooseQuality(q)}
          />
        ))}
      </Card>

      <Text style={styles.section}>{t('settings.battery.title')}</Text>
      <Card style={styles.guide}>
        <Text style={styles.guideText}>{t('settings.battery.intro')}</Text>
        <Text style={styles.guideText}>1. {t('settings.battery.step1')}</Text>
        <Text style={styles.guideText}>2. {t('settings.battery.step2')}</Text>
        <Text style={styles.guideText}>3. {t('settings.battery.step3')}</Text>
        <Text style={styles.guideText}>4. {t('settings.battery.step4')}</Text>
      </Card>

      <Text style={styles.section}>{t('me.about')}</Text>
      <Card style={styles.links}>
        <LinkRow icon="file-text" label={t('me.terms')} onPress={() => openLegal('terms', lang)} />
        <LinkRow icon="shield-check" label={t('me.privacy')} onPress={() => openLegal('privacy', lang)} />
        <LinkRow
          icon="sparkles"
          label={t('me.welcome')}
          onPress={async () => {
            await setKv(db, 'welcome_seen', '0');
            router.push('/welcome');
          }}
        />
      </Card>
      <Button label={t('diag.button')} variant="secondary" onPress={shareDiagnostics} />
      <Text style={styles.note}>{t('diag.hint')}</Text>
      <Text style={styles.about}>{t('settings.about')}</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  profileHeader: { alignItems: 'center', gap: 4, paddingVertical: 12 },
  cameraBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.accent,
    borderWidth: 2,
    borderColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileName: { fontSize: 20, fontWeight: '700', color: colors.primary, marginTop: 8 },
  profileSub: { fontSize: 13, color: colors.muted },
  links: { paddingVertical: 4 },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  linkLabel: { flex: 1, fontSize: 15, color: colors.ink },
  container: { padding: 16, gap: 10, paddingBottom: 40 },
  section: { fontSize: 13, fontWeight: '800', color: colors.muted, marginTop: 10, textTransform: 'uppercase' },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  optionText: { flex: 1 },
  optionLabel: { fontSize: 16, color: colors.ink, fontWeight: '600' },
  optionDesc: { fontSize: 12, color: colors.muted, marginTop: 2 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: colors.primary },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary },
  guide: { gap: 8 },
  guideText: { fontSize: 14, color: colors.ink, lineHeight: 20 },
  error: { fontSize: 13, color: colors.danger, lineHeight: 18 },
  note: { fontSize: 12, color: colors.muted },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: colors.muted, marginTop: 4 },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 15,
    color: colors.ink,
    backgroundColor: colors.surface,
  },
  about: { textAlign: 'center', color: colors.muted, fontSize: 12, marginTop: 20 },
});
