// Phase 8 B: news and place ideas. Runs after admin_explore.mjs (A is super, B is a places admin).
import assert from 'node:assert/strict';
import { A, B, C, run, val, count, fails, affected, test } from './lib.mjs';
const art = (who, extra = '', values = '') => `insert into public.explore_articles (kind, title_th, body_th${extra}) values ('news', 'ข่าวทดสอบ', '**ถนนปิด** ช่วงสงกรานต์'${values}) returning id`;
let id;
test('news: a news admin writes a draft; the public sees it only once published; it gets its date then', () => {
  val(A, `select public.admin_grant('carol@example.com', 'news')`);
  id = val(C, art(C)).split('\n')[0];
  assert.equal(count('anon', `select * from public.explore_articles`), 0);
  assert.equal(val('admin', `select coalesce(published_at::text, 'none') from public.explore_articles where id = '${id}'`), 'none');
  assert.equal(affected(C, `update public.explore_articles set published = true where id = '${id}'`), 1);
  assert.equal(count('anon', `select * from public.explore_articles`), 1);
  const first = val('admin', `select published_at from public.explore_articles where id = '${id}'`);
  val(C, `update public.explore_articles set published = false where id = '${id}'`); val(C, `update public.explore_articles set published = true where id = '${id}'`);
  assert.equal(val('admin', `select published_at from public.explore_articles where id = '${id}'`), first, 'publishing again keeps the first date');
});
test('news: places admins, ordinary people and signed-out visitors cannot write articles', () => {
  for (const who of [B, 'anon']) assert.ok(!run(who, art(who)).ok, String(who));
  assert.equal(affected(B, `update public.explore_articles set title_th = 'x' where id = '${id}'`), 0);
  assert.equal(affected(B, `delete from public.explore_articles where id = '${id}'`), 0);
  assert.ok(run(A, art(A)).ok, 'a super admin can');
});
test('news: an expired article disappears for the public but not for news admins', () => {
  val(C, `update public.explore_articles set expires_at = now() - interval '1 minute' where id = '${id}'`);
  assert.equal(count('anon', `select * from public.explore_articles where id = '${id}'`), 0);
  assert.equal(count(C, `select * from public.explore_articles where id = '${id}'`), 1);
  val(C, `update public.explore_articles set expires_at = now() + interval '1 day' where id = '${id}'`);
  assert.equal(count('anon', `select * from public.explore_articles where id = '${id}'`), 1);
});
test('news: Thai title and body are required; English is optional; kind, lengths, link, location and cover path are checked', () => {
  fails(C, `insert into public.explore_articles (kind, title_en, body_th) values ('news', 'x', 'y')`, /null value/);
  fails(C, `insert into public.explore_articles (kind, title_th, body_th) values ('blog', 'x', 'y')`, /kind_check/);
  fails(C, art(C, ', source_url', ", 'http://insecure'"), /source_url_check/);
  assert.ok(run(C, art(C, ', source_url, title_en, body_en', ", 'https://www.example.org/a', 'Road closed', 'Closed'")).ok);
  fails(C, art(C, ', lat', ', 13'), /location_pair/);
  fails(C, `insert into public.explore_articles (kind, title_th, body_th) values ('news', 'x', '${'y'.repeat(10001)}')`, /body_th_check/);
  fails(C, art(C, ', cover_path', ", '../etc/passwd'"), /cover_path_check/);
  assert.ok(run(C, art(C, ', cover_path', ", 'articles/aaaaaaaa-0000-0000-0000-000000000001-1798900000000.jpg'")).ok);
});
test('covers: news admins upload only under articles/ in the public bucket; others cannot', () => {
  const put = (who, name) => run(who, `insert into storage.objects (bucket_id, name, owner_id) values ('explore-media', '${name}', '${who}')`);
  assert.ok(put(C, 'articles/x-1.jpg').ok);
  assert.ok(!put(C, 'other/x.jpg').ok, 'not outside articles/');
  assert.ok(!put(B, 'articles/y-1.jpg').ok, 'a places admin cannot');
  assert.equal(affected(B, `delete from storage.objects where bucket_id = 'explore-media'`), 0);
  assert.equal(affected(C, `delete from storage.objects where bucket_id = 'explore-media' and name = 'articles/x-1.jpg'`), 1);
  assert.equal(val('admin', `select public from storage.buckets where id = 'explore-media'`), 't');
});
