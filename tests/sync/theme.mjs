// Light and dark palettes (src/theme/palettes.ts): same tokens, readable contrast (WCAG AA) for the pairs the app uses.
import assert from 'node:assert/strict';
const P = await import('../../src/theme/palettes.ts');
let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FAIL', name, '\n    ', e.message.split('\n').slice(0, 6).join('\n     ')); process.exitCode = 1; } };
const lum = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
// [text, background, minimum]: 4.5 for body text, 3 for large text and icons.
const PAIRS = [
  ['ink', 'background', 4.5], ['ink', 'surface', 4.5], ['ink', 'backgroundSoft', 4.5],
  ['muted', 'background', 4.5], ['muted', 'surface', 4.5],
  ['primary', 'background', 4.5], ['primary', 'surface', 4.5], ['primary', 'backgroundSoft', 4.5],
  ['onPrimary', 'primary', 4.5], ['onAccent', 'accent', 4.5],
  ['danger', 'surface', 4.5], ['success', 'surface', 3], ['warnText', 'warnSoft', 4.5],
];
test('both palettes have the same tokens', () => {
  assert.deepEqual(Object.keys(P.dark).sort(), Object.keys(P.light).sort());
  assert.equal(P.light.statusBar, 'dark'); assert.equal(P.dark.statusBar, 'light');
  assert.equal(P.light.mapStyle.length, 0); assert.ok(P.dark.mapStyle.length > 5, 'the dark theme darkens the map');
});
for (const theme of ['light', 'dark']) {
  test(`${theme}: text and icon colours are readable on their backgrounds`, () => {
    const bad = PAIRS.map(([fg, bg, min]) => [fg, bg, min, ratio(P[theme][fg], P[theme][bg])]).filter(([, , min, r]) => r < min).map(([fg, bg, min, r]) => `${fg} on ${bg}: ${r.toFixed(2)} < ${min}`);
    assert.deepEqual(bad, []);
  });
}
test('gold is never used as text on white: the rule from the brand note still holds', () => {
  assert.ok(ratio(P.light.accent, P.light.background) < 3, 'gold on white is too weak for text (so text on gold is navy)');
});
console.log(`\n${passed} passed`);
