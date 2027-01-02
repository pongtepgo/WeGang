// Article Markdown subset (src/lib/markdown.ts).
import assert from 'node:assert/strict';
const M = await import('../../src/lib/markdown.ts');
let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FAIL', name, '\n    ', e.message.split('\n').slice(0, 4).join('\n     ')); process.exitCode = 1; } };
const t = (text) => ({ type: 'text', text }), b = (text) => ({ type: 'bold', text }), l = (text, url) => ({ type: 'link', text, url });
test('headings, paragraphs (line breaks kept) and lists', () => {
  assert.deepEqual(M.parseMarkdown('# ปิดถนน\n\nบรรทัดหนึ่ง\nบรรทัดสอง\n\n- ข้อแรก\n* ข้อสอง\n\n### เล็ก'), [
    { type: 'heading', level: 1, content: [t('ปิดถนน')] },
    { type: 'paragraph', content: [t('บรรทัดหนึ่ง\nบรรทัดสอง')] },
    { type: 'list', items: [[t('ข้อแรก')], [t('ข้อสอง')]] },
    { type: 'heading', level: 3, content: [t('เล็ก')] },
  ]);
  assert.deepEqual(M.parseMarkdown('#ไม่ใช่หัวข้อ\n#### สี่'), [{ type: 'paragraph', content: [t('#ไม่ใช่หัวข้อ\n#### สี่')] }]);
  assert.deepEqual(M.parseMarkdown('\r\n\r\n'), []);
});
test('bold, links with text, and bare https links; a full stop after a link is not part of it', () => {
  assert.deepEqual(M.parseInline('ถนน **ปิด** ดู [ประกาศ](https://www.example.go.th/a?b=1) หรือ https://x.org/p.'), [
    t('ถนน '), b('ปิด'), t(' ดู '), l('ประกาศ', 'https://www.example.go.th/a?b=1'), t(' หรือ '), l('https://x.org/p', 'https://x.org/p'), t('.'),
  ]);
  assert.deepEqual(M.parseMarkdown('- **ด่วน** ข้อ'), [{ type: 'list', items: [[b('ด่วน'), t(' ข้อ')]] }]);
  assert.deepEqual(M.parseMarkdown('**หนา** ต้นบรรทัด'), [{ type: 'paragraph', content: [b('หนา'), t(' ต้นบรรทัด')] }]);
});
test('nothing can run: http, javascript and HTML stay plain text', () => {
  assert.deepEqual(M.parseInline('[x](javascript:alert(1))'), [t('[x](javascript:alert(1))')]);
  assert.deepEqual(M.parseInline('[x](http://a.org)'), [t('[x](http://a.org)')]);
  assert.deepEqual(M.parseInline('<script>alert(1)</script> <b>x</b>'), [t('<script>alert(1)</script> <b>x</b>')]);
  assert.deepEqual(M.parseInline('**ไม่ปิด'), [t('**ไม่ปิด')]);
  assert.deepEqual(M.parseInline('abchttps://x.org'), [t('abchttps://x.org')], 'a link glued to a word is not made');
});
test('plain text for previews drops the symbols', () => {
  assert.equal(M.markdownToText('# หัว\n\n**ถนน** ปิด [ลิงก์](https://a.org)\n- หนึ่ง\n- สอง'), 'หัว ถนน ปิด ลิงก์ หนึ่ง · สอง');
});
console.log(`\n${passed} passed`);
