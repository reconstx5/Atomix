// Drift ratchet (Atomix v0.31 polish): devtools/drift-lint.mjs counts font-size, spacing, radius, raw-colour and :hover
// drift (S00-01..05), confirmDialog calls without a label (S00-10), spinners without a label (S00-11) and the Settings-copy heuristics (S04-02, -05, -06). Today's counts per rule and file are in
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
  assert.deepEqual(js("const t = \"Couldn't save\";\ntoast(err.message);"), ['S04-02:2']); // a Couldn't nearby does not excuse a raw message
  assert.deepEqual(js("toast(failedToast(\"Couldn't save\", err.message));"), ['S04-02:1']); // pass the error: whyText reads it
  assert.deepEqual(js("toast(failedToast(\"Couldn't save\", err));"), []);
  assert.deepEqual(js("setError(e.message);\ntoast(ex.message);\ntoast(problem.message);\ntoast(settled.error?.message);\nx.catch((err) => setShown({ error: err.message }));"), ['S04-02:1', 'S04-02:2', 'S04-02:3', 'S04-02:4', 'S04-02:5']);
  assert.deepEqual(js("toast(err.message); // message: logged only"), []); // the end-of-line marker, with its reason
  assert.deepEqual(js("toast(err.message); // message:"), ['S04-02:1']); // an empty reason still counts
  assert.deepEqual(js("toast(err.message); // message:   "), ['S04-02:1']);
  assert.deepEqual(js("toast(err.message);\n// message: not at the end of the line"), ['S04-02:1']);
  // What is not display is taken out one use at a time; a line that also shows the message stays a hit.
  assert.deepEqual(js("if (err.message.startsWith('Couldn')) return;\nif (err.message.endsWith('x') || err.message.includes('y')) return;\nif (err.message === 'stopped') return;"), []);
  assert.deepEqual(js("toast(err.message.trim());\ntoast(err.message.slice(0, 80));\ntoast(err.message.replace('a', 'b'));"), ['S04-02:1', 'S04-02:2', 'S04-02:3']); // only startsWith / endsWith / includes / test excuse
  assert.deepEqual(js("fetch(u, { method: 'POST', body: e.message });\nself.postMessage({ message: err.message });\nconst t = err.message ?? err;"), []);
  assert.deepEqual(js("fetch(u, { body: e.message }); toast(e.message);"), ['S04-02:1']); // a body does not excuse a toast on the same line
  assert.deepEqual(js("self.postMessage({ message: err.message }); toast(err.message);"), ['S04-02:1']);
  assert.deepEqual(js("toast(err.message ?? err, err.message);"), ['S04-02:1']);
  assert.deepEqual(js("const { message } = err;\ntoast(message);"), ['S04-02:1']);
  assert.deepEqual(js("const { status, message: why } = error;"), ['S04-02:1']);
  assert.deepEqual(js("console.error(err.message);"), []);
  assert.deepEqual(js('if (/fetch/i.test(err.message)) return;'), []);
  assert.deepEqual(js("toast('Saved');\ntoast('Settings saved');"), ['S04-05:1']);
  assert.deepEqual(js('const a = html`<${Panel} title="Playback & transcoding">`;'), ['S04-06:1']);
  assert.deepEqual(js("const a = html`<p>Fish &amp; chips</p>`;\nif (a && b) {}"), []);
});

test('S04-05: a toast that says only Saved or Updated, and a save() call without a message', () => {
  const lines = (...l) => l.join('\n');
  assert.deepEqual(js("toast('Saved.');"), ['S04-05:1']);
  assert.deepEqual(js(`toast("Updated", { type: 'success' });`), ['S04-05:1']);
  assert.deepEqual(js(lines("toast('Saved: no intro');", "toast('Intro saved');", "toast('Updated the list');")), []);
  assert.deepEqual(js("async function save(fn, message = 'Saved') {}"), ['S04-05:1']); // a default that yields only that
  const imp = "import { save } from './settings-save.js';\n";
  assert.deepEqual(js(imp + 'await save(() => api.put(url, body));'), ['S04-05:2']);
  assert.deepEqual(js(imp + 'await save(() => api.put(url, body), `${p.name} settings saved`);'), ['S04-05:2']); // no failed sentence either
  assert.deepEqual(js(imp + 'await save(() => api.put(url, body), `${p.name} settings saved`, `Could not save ${p.name} settings`);'), []);
  assert.deepEqual(js(lines("toast('Saved');", "said('Saved');", 'announce(`Updated`);', 'said(`${rule.title} saved`);')), ['S04-05:1', 'S04-05:2', 'S04-05:3']);
  assert.deepEqual(js(imp + "await save(() => api.put(url, body), 'Server settings saved', \"Couldn't save server settings\");"), []);
  assert.deepEqual(js(lines(imp.trim(), 'await save(', '  async () => {', '    await api.put(a, fn(b, c));', '  },', ');')), ['S04-05:2']); // multi-line, only one argument
  assert.deepEqual(js(lines(imp.trim(), 'await save(', '  async () => {', '    await api.put(a, fn(b, c));', '  },', "  'Server settings saved',", ');')), ['S04-05:2']); // message but no failed
  assert.deepEqual(js(lines(imp.trim(), 'await save(', '  async () => {', '    await api.put(a, fn(b, c));', '  },', "  'Server settings saved',", `  "Could not save server settings",`, ');')), []);
  assert.deepEqual(js(imp + 'savePrefs({ glass: v });'), ['S04-05:2']);
  assert.deepEqual(js(imp + "savePrefs({ glass: v }, 'Glass saved');"), []);
  assert.deepEqual(js(imp + 'return; // save() has said what went wrong'), []); // a trailing comment is not a call
  assert.deepEqual(js(lines('function save() { api.put(x); }', 'save();', 'save(true);')), []); // a local save(), not settings-save's
});

test('S00-10: a confirmDialog( call without a confirm: label', () => {
  assert.deepEqual(js("await confirmDialog('Delete this?', 'Gone.');"), ['S00-10:1']);
  assert.deepEqual(js("await confirmDialog('Delete this?', 'Gone.', { danger: true });"), ['S00-10:1']);
  assert.deepEqual(js("await confirmDialog('Delete this?', 'Gone.', { confirm: 'Delete playlist', danger: true });"), []);
  assert.deepEqual(js("await confirmDialog(title, text, { confirm, danger: true });"), []); // shorthand
  assert.deepEqual(js("await confirmDialog(title, text, { danger: true, confirm });"), []);
  const lines = (...l) => l.join('\n');
  assert.deepEqual(js(lines('await confirmDialog(', '  `Delete ${p.name} (and its "things")?`,', '  fn(a, b),', "  { confirm: 'Delete profile', danger: true },", ');')), []); // multi-line, nested parens, parens in strings
  assert.deepEqual(js(lines('x();', 'await confirmDialog(', "  'Remove (it)?',", "  { note: 'confirm: yes' },", ');')), ['S00-10:2']); // 'confirm:' inside a string is not an option
  assert.deepEqual(js(lines('export async function confirmDialog(title, text, { confirm, danger = false } = {}) {}', "import { confirmDialog } from './c.js';")), []); // the definition and imports
  assert.deepEqual(js(lines("// confirmDialog('x', 'y')", "/* confirmDialog('x') */")), []);
});

test('S00-11: a spinner( call or <${Spinner}> without a label', () => {
  const lines = (...l) => l.join('\n');
  assert.deepEqual(js('a.append(spinner());'), ['S00-11:1']);
  assert.deepEqual(js('a.append(spinner({ inline: true }));'), ['S00-11:1']); // only the options
  assert.deepEqual(js("a.append(spinner('Loading episodes'));"), []);
  assert.deepEqual(js("a.append(spinner('Searching', { inline: true, size: 14 }));"), []);
  assert.deepEqual(js('a.append(spinner(label));'), []);
  assert.deepEqual(js(lines('a.append(spinner(', "  'Looking up matches…',", "  { note: 'A few seconds.' },", '));')), []);
  assert.deepEqual(js('html`<${Spinner} />`'), ['S00-11:1']);
  assert.deepEqual(js('html`<${Spinner} inline=${true} />`'), ['S00-11:1']);
  assert.deepEqual(js('html`<${Spinner} label="Loading stats" />`'), []);
  assert.deepEqual(js('html`<${Spinner} label=${name} inline />`'), []);
  assert.deepEqual(js(lines('export function spinner(label, { inline = false } = {}) {}', "import { spinner } from './c.js';")), []); // the definition and imports
  assert.deepEqual(js('const m = html`<span class="spinner btn-spinner" aria-hidden="true" />`; // the busy ring inside a Button'), []);
  assert.deepEqual(js(lines('// spinner() is not a call here', 'x.spinner();')), []);
});

test('S00-05 reads theme.css files too, and only that rule there', () => {
  assert.deepEqual(css('.a:hover { color: red; font-size: 9px; padding: 3px 5px; }', 'themes/x/theme.css'), ['S00-05:1:.a:hover']);
  assert.deepEqual(css('@media (hover: hover) and (pointer: fine) { .a:hover { color: red; } }', 'themes/x/theme.css'), []);
  assert.ok(Object.keys(collect(ROOT)).some((f) => /^themes\/[^/]+\/theme\.css$/.test(f)), 'collect() reads the themes');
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
  // S04-02 is a hard fail, not a count: a view never shows err.message (couldnt() for a block, failedToast(…, err) for a line).
  assert.deepEqual(now['S04-02'] || {}, {}, 'S04-02: err.message shown without a Couldn-title (node devtools/drift-lint.mjs --rule S04-02); an unavoidable one takes an end-of-line // message: <why>');
  assert.deepEqual(was['S04-02'] || {}, {}, 'the S04-02 baseline is empty and stays empty');
  assert.deepEqual(rose, [], 'design drift went up: fix the new hits (a raw colour needs /* raw: why */)');
  const fell = [];
  for (const r of RULES) for (const [f, base] of Object.entries(was[r] || {})) {
    const n = now[r]?.[f] || 0;
    if (n < base) fell.push(`${r} ${f}: ${n} hits, the baseline is ${base}`);
  }
  assert.deepEqual(fell, [], 'lowered — run UPDATE_DRIFT_BASELINE=1 node --test test/drift.test.js to record the new baseline');
});
