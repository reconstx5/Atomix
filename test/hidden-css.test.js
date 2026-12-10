// v0.32: an element the app creates hidden must stay hidden. A class rule that sets display (grid, flex…) beats the
// browser's own [hidden] { display: none }, so without a .class[hidden] rule the empty element still draws (the
// Watch together strip showed as a dark dot over every film and episode).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

const PUB = path.join(import.meta.dirname, '..', 'public');
const css = ['app.css', 'orbit.css', 'tokens.css']
  .map((f) => readFileSync(path.join(PUB, 'css', f), 'utf8'))
  .join('\n')
  .replace(/\/\*[\s\S]*?\*\//g, '');
const jsFiles = [];
const walk = (d) => {
  for (const f of readdirSync(d)) {
    const p = path.join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (p.endsWith('.js')) jsFiles.push(readFileSync(p, 'utf8'));
  }
};
walk(path.join(PUB, 'js'));

const esc = (c) => c.replace(/[-]/g, '\\-');
/** A rule for this class alone (not a [hidden] or :not() variant) sets display to something other than none. */
const setsDisplay = (c) =>
  [...css.matchAll(new RegExp(`([^{}]*\\.${esc(c)}(?![\\w-])[^{},]*)\\{([^}]*)\\}`, 'g'))].some((m) => {
    const d = /(?:^|;)\s*display\s*:\s*([^;]+)/.exec(m[2]);
    return d && !/none/.test(d[1]) && !/\[hidden\]|:not/.test(m[1]);
  });
const hasHiddenRule = (c) => new RegExp(`\\.${esc(c)}\\[hidden\\]`).test(css);

test('every element created hidden has a [hidden] rule when its class sets display', () => {
  const created = new Set();
  for (const src of jsFiles) for (const m of src.matchAll(/\{\s*class:\s*'([^']+)'[^}]*hidden:\s*true/g)) created.add(m[1]);
  assert.ok(created.size > 20, 'found the elements the app creates hidden');
  const shown = [...created].filter((cls) => {
    const classes = cls.split(/\s+/);
    return classes.some(setsDisplay) && !classes.some(hasHiddenRule);
  });
  assert.deepEqual(shown, [], `drawn even while hidden: ${shown.join(', ')}`);
});

test('the Watch together strip is hidden until someone watches with you', () => {
  assert.ok(setsDisplay('together-strip'), 'the strip lays itself out as a grid');
  assert.ok(hasHiddenRule('together-strip'));
});
