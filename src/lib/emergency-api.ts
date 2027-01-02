import type { SupabaseClient } from '@supabase/supabase-js';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { type AlertRow, type EmergencyKind, type SendErrorKind, sendErrorKind } from './emergency';

export type SendResult = { alertId: string; members: number; sent: number; failed: number; noDevice: number };
export class SendFailure extends Error {
  constructor(public kind: SendErrorKind) {
    super(kind);
  }
}

/** Asks the server to save the alert and notify the trip. Throws SendFailure with the reason. */
export async function sendEmergency(
  client: SupabaseClient,
  input: { tripId: string; kind: EmergencyKind; message: string; lat: number | null; lng: number | null }
): Promise<SendResult> {
  const { data, error } = await client.functions.invoke('send-emergency', { body: input });
  if (error) {
    if (error instanceof FunctionsHttpError) {
      const body = await error.context.json().catch(() => null);
      throw new SendFailure(sendErrorKind(body));
    }
    throw new SendFailure('offline');
  }
  return data as SendResult;
}

export async function fetchActiveAlerts(client: SupabaseClient, tripId: string): Promise<AlertRow[]> {
  const { data, error } = await client
    .from('emergency_alerts')
    .select('*')
    .eq('trip_id', tripId)
    .is('closed_at', null)
    .order('created_at', { ascending: false })
    .limit(5);
  if (error) throw error;
  return (data ?? []) as AlertRow[];
}

export type AlertDetail = {
  alert: AlertRow;
  ackedBy: string[];
  members: string[];
  names: Record<string, string>;
  tripName: string;
};

export async function fetchAlertDetail(client: SupabaseClient, alertId: string): Promise<AlertDetail | null> {
  const { data: alert, error } = await client.from('emergency_alerts').select('*').eq('id', alertId).maybeSingle();
  if (error) throw error;
  if (!alert) return null;
  const [acks, members, trip] = await Promise.all([
    client.from('emergency_acks').select('user_id').eq('alert_id', alertId),
    client.from('trip_members').select('user_id').eq('trip_id', alert.trip_id),
    client.from('trips').select('name').eq('id', alert.trip_id).maybeSingle(),
  ]);
  const memberIds = ((members.data ?? []) as { user_id: string }[]).map((m) => m.user_id);
  const profiles = memberIds.length
    ? await client.from('profiles').select('id, display_name').in('id', [...new Set([...memberIds, alert.sender_id as string])])
    : { data: [] as { id: string; display_name: string }[] };
  const names: Record<string, string> = {};
  for (const p of (profiles.data ?? []) as { id: string; display_name: string }[]) names[p.id] = p.display_name;
  return {
    alert: alert as AlertRow,
    ackedBy: ((acks.data ?? []) as { user_id: string }[]).map((a) => a.user_id),
    members: memberIds,
    names,
    tripName: (trip.data?.name as string) ?? '',
  };
}

export async function ackEmergency(client: SupabaseClient, alertId: string): Promise<void> {
  const { error } = await client.rpc('ack_emergency', { p_alert: alertId });
  if (error) throw error;
}

export async function closeEmergency(client: SupabaseClient, alertId: string): Promise<void> {
  const { error } = await client.rpc('close_emergency', { p_alert: alertId });
  if (error) throw error;
}
