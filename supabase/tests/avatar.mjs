// Profile picture: own folder in the private avatars bucket, and a path that cannot point at another person's file.
import assert from 'node:assert/strict';
import { A, B, run, val, count, fails, affected, test } from './lib.mjs';
const put = (who, name) => run(who, `insert into storage.objects (bucket_id, name, owner_id) values ('avatars', '${name}', '${who}')`);
test('avatar: a person uploads, sees, replaces and deletes a file in their own folder only', () => {
  assert.ok(put(A, `${A}/avatar.jpg`).ok);
  assert.ok(!put(A, `${B}/avatar.jpg`).ok, 'cannot write into another folder');
  assert.ok(put(B, `${B}/avatar.jpg`).ok);
  // Each sees their own file. (A and B also share a trip, so since 20270111 they see each other's too; see avatar_shared.mjs.)
  assert.equal(count(A, `select * from storage.objects where bucket_id = 'avatars' and name = '${A}/avatar.jpg'`), 1);
  assert.equal(count(B, `select * from storage.objects where bucket_id = 'avatars' and name = '${B}/avatar.jpg'`), 1);
  const anon = run('anon', `select count(*) from storage.objects where bucket_id = 'avatars'`); assert.ok(!anon.ok || anon.out === '0');
  assert.equal(affected(A, `update storage.objects set name = name where bucket_id = 'avatars' and name = '${A}/avatar.jpg'`), 1);
  assert.equal(affected(B, `update storage.objects set name = name where bucket_id = 'avatars' and name = '${A}/avatar.jpg'`), 0);
  assert.equal(affected(B, `delete from storage.objects where bucket_id = 'avatars' and name = '${A}/avatar.jpg'`), 0);
  assert.equal(affected(A, `delete from storage.objects where bucket_id = 'avatars' and name = '${A}/avatar.jpg'`), 1);
});
test('avatar: a person sets and clears their own picture path; a path into someone elses folder is refused', () => {
  assert.equal(affected(A, `update public.profiles set avatar_path = '${A}/avatar.jpg' where id = '${A}'`), 1);
  assert.equal(val(A, `select avatar_path from public.profiles where id = '${A}'`), `${A}/avatar.jpg`);
  fails(A, `update public.profiles set avatar_path = '${B}/avatar.jpg' where id = '${A}'`, /profiles_avatar_path_own_folder/);
  assert.equal(affected(B, `update public.profiles set avatar_path = '${B}/avatar.jpg' where id = '${A}'`), 0);
  assert.equal(affected(A, `update public.profiles set avatar_path = null where id = '${A}'`), 1);
});
test('avatar: only the picture path is writable; the Google picture url and other columns are not', () => {
  fails(A, `update public.profiles set avatar_url = 'https://x' where id = '${A}'`, /permission denied/);
});
