// Profile picture rules (src/lib/avatar.ts).
import assert from 'node:assert/strict';
const V = await import('../../src/lib/avatar.ts');
let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FAIL', name, '\n    ', e.message.split('\n').slice(0, 4).join('\n     ')); process.exitCode = 1; } };
test('an uploaded picture wins over the Google one; Google is used when nothing is uploaded; otherwise none', () => {
  assert.equal(V.avatarSource({ avatar_path: 'u/avatar.jpg', avatar_url: 'https://lh3.googleusercontent.com/a' }), 'custom');
  assert.equal(V.avatarSource({ avatar_path: null, avatar_url: 'https://lh3.googleusercontent.com/a' }), 'google');
  for (const none of [null, undefined, {}, { avatar_url: '' }, { avatar_url: 'http://insecure' }, { avatar_url: 'javascript:alert(1)' }]) assert.equal(V.avatarSource(none), 'none', JSON.stringify(none));
});
test('the placeholder shows the first letter of the name, else the email, else a question mark', () => {
  assert.equal(V.avatarInitial('pong', null), 'P');
  assert.equal(V.avatarInitial('  ปอนด์', 'a@b.c'), 'ป');
  assert.equal(V.avatarInitial('', 'zed@x.com'), 'Z');
  assert.equal(V.avatarInitial(null, null), '?');
  assert.equal(V.avatarInitial('😀 fun', null), '😀');
});
test('the avatar path is inside the person own folder and the size limit matches the bucket', () => {
  assert.equal(V.avatarPathFor('abc'), 'abc/avatar.jpg');
  assert.equal(V.MAX_AVATAR_BYTES, 5242880);
});
console.log(`\n${passed} passed`);
