// Drift ratchet (Atomix v0.31 polish): devtools/drift-lint.mjs counts font-size, spacing, radius, raw-colour and :hover
// drift (S00-01..05) and the Settings-copy heuristics (S04-02, -05, -06). Today's counts per rule and file are in
// test/fixtures/drift-baseline.json; a count may fall but never rise, and a file with no entry may not gain a hit.
// A task that fixes some drift lowers the baseline in the same commit: UPDATE_DRIFT_BASELINE=1 node --test test/drift.test.js
// (only ever lowers entries; it writes the whole file when there is none yet).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { lint, lintFile, summarise, collect, spaceOk, radiusOk, fontSizeOk, RULES } from '../devtools/drift-lint.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const FIXTURE = path.join(ROOT, 'test/fixtures/drift-baseline.json');
const css = (text, file = 'public/css/app.css') => lintFile(file, text).map((h) => `${h.rule}:${h.line}:${h.value}`);
const js = (text) => lintFile('public/js/x.js', text).map((h) => `${h.rule}:${h.line}`);

test('the lint rules classify values as the spec says', () => {
  for (const v of ['0', '0px', '1px', '3px', 'auto', 'var(--space-3)', 'var(--gutter)', '50%', '-2px', 'calc(var(--gutter) / 2)', 'calc(-1 * var(--gutter))',
    'calc(16 * var(--px))', 'clamp(var(--space-2), 4%, var(--gutter))', 'env(safe-area-inset-top)', 'calc(env(safe-area-inset-top) + var(--row-gap))']) assert.ok(spaceOk(v), v);
  for (const v of ['4px', '12px', '0.5rem', '1rem', '2em', 'calc(100% - 12px)', 'clamp(8px, 2vw, 16px)', 'calc(var(--gutter) + 5px)']) assert.ok(!spaceOk(v), v);
  for (const v of ['0', '50%', '100%', 'inherit', 'var(--radius)', 'var(--radius, 12px)', 'calc(44 * var(--px))']) assert.ok(radiusOk(v), v);
  for (const v of ['4px', '999px', '0.5rem', '30%']) assert.ok(!radiusOk(v), v);
  for (const v of ['var(--fs-body)', 'var(--t-page, 2.6rem)', 'inherit', '90%', '1.2em']) assert.ok(fontSizeOk(v, 'public/css/app.css'), v);
  for (const v of ['1rem', '14px', 'clamp(1rem, 2vw, 2rem)', 'max(14px, calc(30 * var(--px)))']) assert.ok(!fontSizeOk(v, 'public/css/app.css'), v);
});

test('CSS hits: S00-01..05 on small samples', () => {
  assert.deepEqual(css('.a { font-size: 0.9rem; padding: 0 12px; border-radius: 6px; }'), ['S00-01:1:0.9rem', 'S00-02:1:padding: 0 12px', 'S00-03:1:6px']);
  assert.deepEqual(css('.a { font-size: var(--t-body); padding: 0 var(--gutter); gap: 2px; border-radius: 50%; --x-padding: 9px; }'), []);
  assert.deepEqual(css('.a {\n  color: #fff; /* raw: on a photo */\n  background: rgba(0,0,0,.5);\n}'), ['S00-04:3:rgba(0,0,0,.5)']);
  assert.deepEqual(css('.a { /* color: #fff; */ }'), []);
  assert.deepEqual(css('.a:hover { color: red; }'), ['S00-05:1:.a:hover']);
  assert.deepEqual(css('@media (hover: hover) and (pointer: fine) { .a:hover { color: red; } }'), []);
  assert.deepEqual(css('@media (min-width: 1px) { .a:hover { color: red; } }'), ['S00-05:1:.a:hover']);
  assert.deepEqual(css('.a:not(:hover) { color: red; }'), []);
});

test('an off-scale marker with a reason excuses the size, spacing and radius on its line (S00-01, S00-02, S00-03), not the other rules', () => {
  assert.deepEqual(css('.a { font-size: 3rem; } /* off-scale: hero title over art */'), []);
  assert.deepEqual(css('.a {\n  font-size: 3rem; /* off-scale: hero title */\n  font-size: 2rem;\n}'), ['S00-01:3:2rem']);
  assert.deepEqual(css('.a { font-size: 3rem; } /* off-scale: */'), ['S00-01:1:3rem']); // an empty reason still counts
  assert.deepEqual(css('.a { font-size: 3rem; } /* off-scale:   */'), ['S00-01:1:3rem']);
  assert.deepEqual(css('.a { font-size: calc(9 * var(--px)); } /* off-scale: Orbit\'s calc(N * --px) and --t-* scale */'), []);
  assert.deepEqual(css('.a { font-size: 3rem; padding: 5px; } /* off-scale: hero */'), []);
  assert.deepEqual(css('.a { margin: -4.5px 0 0; border-radius: 6px; color: #fff; } /* off-scale: centres the tick */'), ['S00-04:1:#fff']); // a colour needs /* raw: */
  assert.deepEqual(css('.a { border-radius: 28%; } /* off-scale: geometry: a fraction of its size */'), []);
  assert.deepEqual(css('.a {\n  border-radius: 26px; /* off-scale: Orbit\'s own radius */\n  border-radius: 10px;\n}'), ['S00-03:3:10px']); // the next line is not covered
  assert.deepEqual(css('.a { border-radius: 26px; } /* off-scale: */'), ['S00-03:1:26px']); // an empty reason still counts
  assert.deepEqual(css('.a { border-radius: 26px; } /* raw: not the radius marker */'), ['S00-03:1:26px']);
  assert.deepEqual(css('.a {\n  gap: 0.5em; /* off-scale: em: follows its text */\n  padding: 10px;\n}'), ['S00-02:3:padding: 10px']);
  assert.deepEqual(css('.a { gap: 10vh; } /* off-scale: */'), ['S00-02:1:gap: 10vh']); // an empty reason still counts
});

test('JS hits: S04-02, S04-05, S04-06 on small samples', () => {
  assert.deepEqual(js("toast(err.message, { type: 'error' });"), ['S04-02:1']);
  assert.deepEqual(js("const t = \"Couldn't save\";\ntoast(err.message);"), []);
  assert.deepEqual(js('if (/fetch/i.test(err.message)) return;'), []);
  assert.deepEqual(js("toast('Saved');\ntoast('Settings saved');"), ['S04-05:1']);
  assert.deepEqual(js('const a = html`<${Panel} title="Playback & transcoding">`;'), ['S04-06:1']);
  assert.deepEqual(js("const a = html`<p>Fish &amp; chips</p>`;\nif (a && b) {}"), []);
});

test('no new design drift (baseline test/fixtures/drift-baseline.json)', () => {
  const now = summarise(lint(collect(ROOT))).files;
  const update = process.env.UPDATE_DRIFT_BASELINE === '1';
  if (update && !fs.existsSync(FIXTURE)) { fs.writeFileSync(FIXTURE, JSON.stringify(now, null, 1) + '\n'); return; }
  const was = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
  if (update) { // only ever lowers entries
    const next = {};
    for (const r of RULES) {
      next[r] = {};
      for (const [f, n] of Object.entries(was[r] || {})) { const m = Math.min(n, now[r]?.[f] || 0); if (m) next[r][f] = m; }
    }
    fs.writeFileSync(FIXTURE, JSON.stringify(next, null, 1) + '\n');
    return;
  }
  const rose = [];
  for (const r of RULES) for (const [f, n] of Object.entries(now[r] || {})) {
    const base = was[r]?.[f] || 0;
    if (n > base) rose.push(`${r} ${f}: ${n} hits, the baseline is ${base} (run node devtools/drift-lint.mjs --rule ${r} to see them; use a token)`);
  }
  assert.deepEqual(rose, [], 'design drift went up: fix the new hits (a raw colour needs /* raw: why */)');
  const fell = [];
  for (const r of RULES) for (const [f, base] of Object.entries(was[r] || {})) {
    const n = now[r]?.[f] || 0;
    if (n < base) fell.push(`${r} ${f}: ${n} hits, the baseline is ${base}`);
  }
  assert.deepEqual(fell, [], 'lowered — run UPDATE_DRIFT_BASELINE=1 node --test test/drift.test.js to record the new baseline');
});
