import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { Text, TextInput } from '@/components/Text';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/ui';
import { useI18n } from '@/i18n';
import { groupErrorKey } from '@/lib/group-errors';
import { supabase } from '@/lib/supabase';
import { formatInviteCode, joinTrip } from '@/sync/groups';
import { useSync } from '@/sync/SyncProvider';
import { colors, radius } from '@/theme';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Keeps only valid code characters, upper-cased, and shows them as ABCDE-FGHJK while typing. */
function formatTyping(raw: string): string {
  const clean = raw.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 10);
  return clean.length > 5 ? `${clean.slice(0, 5)}-${clean.slice(5)}` : clean;
}

export default function JoinScreen() {
  const params = useLocalSearchParams<{ code?: string }>();
  const router = useRouter();
  const db = useSQLiteContext();
  const { t } = useI18n();
  const auth = useAuth();
  const sync = useSync();

  const [code, setCode] = useState(params.code ? formatInviteCode(params.code) : '');
  const [busy, setBusy] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const clean = code.replace(/[^A-Za-z0-9]/g, '');

  async function signIn() {
    setSigningIn(true);
    setMessage(null);
    try {
      await auth.signInWithGoogle();
    } catch {
      setMessage(t('account.signInFailed'));
    } finally {
      setSigningIn(false);
    }
  }

  async function join() {
    if (!supabase || clean.length !== 10) return;
    setBusy(true);
    setMessage(null);
    try {
      const tripUuid = (await joinTrip(supabase, clean)).replace(/-/g, '').toLowerCase();
      // Download the trip now. A background sync may already be running, so retry until the trip shows up.
      let localId: number | null = null;
      for (let attempt = 0; attempt < 6 && localId === null; attempt++) {
        await sync.syncNow();
        const row = await db.getFirstAsync<{ id: number }>('SELECT id FROM trips WHERE uuid = ?', tripUuid);
        localId = row?.id ?? null;
        if (localId === null) await sleep(1500);
      }
      if (localId === null) {
        // Joined on the server; the trip arrives with the next sync.
        router.replace('/');
      } else {
        router.replace({ pathname: '/trip/[id]', params: { id: String(localId) } });
      }
    } catch (e) {
      setMessage(t(groupErrorKey(e, 'group.joinFailed')));
      setBusy(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      {!auth.configured ? (
        <Text style={styles.hint}>{t('account.notConfigured')}</Text>
      ) : !auth.user ? (
        <>
          <Text style={styles.hint}>{t('group.joinSignIn')}</Text>
          <Button label={t('account.signInGoogle')} onPress={signIn} loading={signingIn || auth.loading} />
        </>
      ) : (
        <>
          <Text style={styles.hint}>{t('group.joinHint')}</Text>
          <Text style={styles.label}>{t('group.joinCode')}</Text>
          <TextInput
            style={styles.input}
            value={code}
            onChangeText={(v) => setCode(formatTyping(v))}
            placeholder="ABCDE-FGHJK"
            placeholderTextColor={colors.muted}
            autoCapitalize="characters"
            autoCorrect={false}
            autoFocus
            maxLength={11}
          />
          <Button label={t('group.joinButton')} onPress={join} loading={busy} disabled={clean.length !== 10} />
        </>
      )}
      {message && <Text style={styles.error}>{message}</Text>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 10 },
  hint: { fontSize: 14, color: colors.ink, lineHeight: 20 },
  label: { fontSize: 13, fontWeight: '700', color: colors.muted, marginTop: 6 },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: 3,
    textAlign: 'center',
    color: colors.ink,
  },
  error: { fontSize: 13, color: colors.danger, lineHeight: 18 },
});
