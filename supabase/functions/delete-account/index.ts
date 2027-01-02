// Deletes the calling user's account and all their data.
// Steps:
//   1. Delete all files from the "media" bucket that belong to this user (sub-paths under <user_id>/).
//   2. Delete the auth.users row; the database cascades and removes all table rows.
//
// Requires a valid JWT (the caller must be signed in). Service role is never exposed to the client.
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
};

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function secretKey(): string | undefined {
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>;
    return keys.default ?? Object.values(keys)[0];
  } catch {
    return undefined;
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });

  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || secretKey();
  if (!url || !serviceKey) return json(500, { error: 'not_configured' });

  // Verify the caller is signed in and get their user id.
  const authHeader = req.headers.get('authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) return json(401, { error: 'not_authenticated' });

  // Verify the JWT directly with the auth endpoint instead of creating a second client.
  const verifyRes = await fetch(`${url}/auth/v1/user`, {
    headers: { authorization: authHeader, apikey: serviceKey },
  });
  if (!verifyRes.ok) return json(401, { error: 'not_authenticated', detail: `auth ${verifyRes.status}` });
  const { id: userId } = await verifyRes.json() as { id: string };

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  // 1. Delete all storage files in this user's folder.
  let storageErrors = 0;
  const { data: objects, error: listErr } = await admin.storage.from('media').list(userId);
  if (listErr) {
    console.warn('list failed', listErr.message);
  } else if (objects && objects.length > 0) {
    // The list returns immediate children; files are stored as <user_id>/<trip_id>/<file>.
    // List each sub-folder and delete its files.
    for (const obj of objects) {
      const folder = `${userId}/${obj.name}`;
      const { data: files, error: subErr } = await admin.storage.from('media').list(folder);
      if (subErr || !files?.length) continue;
      const paths = files.map((f) => `${folder}/${f.name}`);
      const { error: delErr } = await admin.storage.from('media').remove(paths);
      if (delErr) {
        console.warn('delete files failed', delErr.message);
        storageErrors++;
      }
    }
    // Also try deleting the folder itself (top-level placeholder if any).
    await admin.storage.from('media').remove([`${userId}/`]).catch(() => undefined);
  }

  // The profile picture (private avatars bucket, <user_id>/avatar.jpg).
  const { error: avatarErr } = await admin.storage.from('avatars').remove([`${userId}/avatar.jpg`]);
  if (avatarErr) {
    console.warn('delete avatar failed', avatarErr.message);
    storageErrors++;
  }
  // 2. Delete the auth.users row (cascades to all table rows).
  const { error: deleteErr } = await admin.auth.admin.deleteUser(userId);
  if (deleteErr) {
    console.error('deleteUser failed', deleteErr.message);
    return json(500, { error: 'delete_failed', message: deleteErr.message });
  }

  return json(200, { ok: true, storageErrors });
});
