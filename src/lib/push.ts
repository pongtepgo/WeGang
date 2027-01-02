import type { SupabaseClient } from '@supabase/supabase-js';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { hasNotificationPermission } from './notifications';

/**
 * Tells the server which phone to notify for this signed-in person (used for emergency alerts).
 * Does nothing when notifications are not allowed; safe to call again and again.
 */
export async function registerPushToken(client: SupabaseClient): Promise<void> {
  if (!(await hasNotificationPermission())) return;
  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) return;
  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
  const { error } = await client.rpc('register_push_token', { p_token: token, p_platform: Platform.OS });
  if (error) throw error;
}

/** Before signing out: this phone should stop getting this person's alerts. */
export async function unregisterPushToken(client: SupabaseClient): Promise<void> {
  try {
    if (!(await hasNotificationPermission())) return;
    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    if (!projectId) return;
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    await client.rpc('unregister_push_token', { p_token: token });
  } catch {
    // Signing out must never fail because of this.
  }
}
