// Drift lint: counts the places where the UI has drifted from the spec's tokens (system.md S00-xx, screens/04 S04-xx).
// Plain Node, no dependency. `node devtools/drift-lint.mjs [--json] [--rule S00-05]` prints `rule · file:line · value`
// for each hit, then a JSON summary ({ total, rules, files }). test/drift.test.js imports lint()/summarise() and ratchets
// the counts against test/fixtures/drift-baseline.json (a count may only fall).
//
// Scope: public/css/app.css and public/css/orbit.css (tokens.css defines the tokens, so it is not scanned), themes/*/theme.css
// (S00-05 only), and every .js file under public/js (recursively; S04-* only). One hit is one declaration (S00-01/02/03), one line (S00-04), one
// rule (S00-05) or one string (S04-*).
//
// Rulings (each documented here so the counts mean the same thing in every task):
//  S00-01  font-size: allowed values are var(--fs-*), var(--t-*) (a fallback inside the var() is fine), inherit/initial/
//          unset, smaller/larger, and any % or em value (relative to the parent). Everything else (rem, px, clamp(),
//          max(), calc(N * var(--px)) ...) is a hit unless it is on FONT_SIZE_ALLOW below or its line carries
//          `/* off-scale: <why> */` (see OFF_SCALE_RULES). The `font:` shorthand is not read.
//  off-scale  a declaration whose first line carries `/* off-scale: <why> */` (a non-empty reason) is not counted for
//          the rules in OFF_SCALE_RULES: a size knowingly off the token scale (player overlay, hero titles, Orbit's own
//          calc(N * var(--px)) scale, icon glyphs; for S00-02 em spacing that follows its text, viewport-relative centring,
//          fluid clamp() gaps, optical offsets; for S00-03 a percentage corner that keeps a shape at every size, and
//          Orbit's own corners in orbit.css). An empty reason still counts. The marker covers its whole line.
//  S00-02  padding*, margin*, gap/row-gap/column-gap and inset (the shorthand and inset-*) values; top/right/bottom/left are
//          not read. Each space-separated part of a value must be: 0, 0px, 1px-3px, auto, inherit/initial/unset, a
//          percentage, any var(--...) token (--space-*, --gutter, --row-gap, --px, --header-h ...: the lint does not
//          keep a list of token names, a custom property is the point), env(...), the negative of any of these, or a
//          calc()/clamp()/min()/max() whose only length operands are allowed ones (unitless numbers are multipliers) and
//          that is built on at least one var()/env() token: calc(16 * var(--px)) (Orbit's own scale), calc(var(--gutter) / 2),
//          clamp(var(--space-2), 3vw, var(--gutter)) is NOT allowed (3vw is a literal length); clamp() with literal
//          lengths only is a hit. Anything else (4px, 12px, 0.5rem, 1rem, 2em) is a hit.
//  S00-03  border-radius and the four corner longhands: a part is a hit when it is a literal px/rem/em length above 0 or a
//          percentage other than 50%/100%. Allowed: 0, 50%, 100%, inherit, var(--...) (so var(--radius, 12px) passes),
//          calc() built on a var() token (Orbit's calc(N * var(--px))). 999px is a hit (use the pill token).
//  S00-04  a line of CSS (comments removed) with #hex, rgb(), rgba(), hsl() or hsla() after a ':' and no `/* raw: ... */`
//          on that line. One hit per line. (test/theme-tokens.test.js counts per declaration; the two baselines differ.)
//  S00-05  (app.css, orbit.css and themes/*/theme.css) a style rule whose selector contains :hover (not :not(:hover)) and which is not inside an @media that holds both
//          (hover: hover) and (pointer: fine). One hit per rule; the value is the selector.
//  S00-10  a `confirmDialog(` call (any .js under public/js; the definition and imports are not calls) whose parenthesised
//          arguments, read to the balancing `)` across lines and with string contents blanked, have no `confirm:` option
//          (the shorthand `{ confirm }` / `confirm,` counts). A Confirm names its action (C6); the label has no default.
//  S00-11  a `spinner(` call whose first argument (the label) is missing or is only the options object, or a `<${Spinner} …>`
//          element with no `label=` (any .js under public/js; the definition and imports are not calls, and the decorative ring
//          inside a Button, `class="spinner btn-spinner"`, is markup, not a call). A spinner names what it waits for (C8): no default.
//  S04-02  (hard fail: the baseline is empty and test/drift.test.js fails on any hit) `err.message`, `error.message`, `e.message`,
//          `ex.message`, `problem.message`, `failure.message` or `<x>.error.message` shown to the person (toast/textContent/h()/
//          showError/setError/a template/a returned or stored value). A block says `couldnt(thing, err)`, a one-line error
//          `failedToast("Couldn't …", err)` (the error itself, not its message: toast-text.js's whyText reads it). A value that is
//          only logged, only tested, or carried to a place that shows it under a Couldn't title keeps the message with an
//          end-of-line `// message: <why>` marker (reason required; an empty reason still counts). Regex tests, postMessage,
//          request bodies and `message: ...` fields are not display.
//  S04-05  toast, said() or announce() text that is just 'Saved' or 'Updated' (a trailing full stop too, or a default of that text), and in a file that
//          imports save() from settings-save.js, a `save(` call without its message and failed arguments (or `savePrefs(` without its thing) (read as spinnerCalls
//          does, across lines to the balancing bracket). A save names the thing it saved (C7): no default.
//  S04-06  a bare & (not &amp;, &&, &#...; or another entity) in a visible string: a string literal on a line of html`...`,
//          label=/title=/placeholder=/aria-label=, toast()/confirm(), h(), or text between tags.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const RULES = ['S00-01', 'S00-02', 'S00-03', 'S00-04', 'S00-05', 'S00-10', 'S00-11', 'S04-02', 'S04-05', 'S04-06'];

/** font-size values accepted although they are literals: { file, value, reason }. Matched on the exact value text. */
export const FONT_SIZE_ALLOW = [
  { file: 'public/css/app.css', value: 'calc(var(--size) * 0.44)', reason: 'glyph size is a fixed fraction of the avatar/icon box it sits in (geometry, not type)' },
];

// Rules an off-scale marker on the declaration's line excuses (P1-3 added S00-02, P1-4 S00-03).
export const OFF_SCALE_RULES = ['S00-01', 'S00-02', 'S00-03'];
const OFF_SCALE = /\/\*\s*off-scale:\s*(?!\*\/)\S.*?\*\//; // the reason may hold a '*' (calc(N * --px)) but not be empty
/** Does this raw line carry an off-scale marker with a reason? */
export const offScale = (line) => OFF_SCALE.test(line);

const CSS_FILES = ['public/css/app.css', 'public/css/orbit.css'];

// ---------- helpers ----------
const lineOf = (text, index) => { let n = 1; for (let i = 0; i < index; i++) if (text.charCodeAt(i) === 10) n++; return n; };
const blank = (text) => text.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' ')); // same length, same lines

/** Split a CSS value into its top-level space-separated parts (parentheses and quotes keep parts together). */
export function parts(value) {
  const out = []; let depth = 0, cur = '';
  for (const ch of value.trim()) {
    if (ch === '(') depth++; else if (ch === ')') depth--;
    if (/\s/.test(ch) && !depth) { if (cur) out.push(cur); cur = ''; } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

const KEYWORD = /^(inherit|initial|unset|revert)$/i;
/** Every length-looking operand left once var()/env() groups are taken out. */
function literalLengths(expr) {
  let s = expr;
  for (let prev; prev !== s;) { prev = s; s = s.replace(/(?:var|env)\([^()]*\)/gi, ' '); } // innermost first
  return s.match(/-?\d*\.?\d+(?:px|rem|em|vw|vh|vmin|vmax|ch|ex|cqw|cqh|pt|cm|mm|in|%)\b|-?\d*\.?\d+%/gi) || [];
}
const okLength = (l) => /^-?0+(?:\.0+)?(?:px|rem|em|%)?$/i.test(l) || /^-?[123](?:\.0+)?px$/i.test(l) || /%$/.test(l);
const hasToken = (s) => /\b(?:var|env)\(/i.test(s);

/** Is this one part of a padding/margin/gap/inset value on the scale (S00-02)? */
export function spaceOk(part) {
  const p = part.replace(/!important/i, '').trim();
  if (!p || KEYWORD.test(p) || p === 'auto') return true;
  if (/^-?\d*\.?\d+%$/.test(p) || /^-?0+(?:\.0+)?(?:px)?$/.test(p) || /^-?[123](?:\.0+)?px$/.test(p)) return true;
  if (/^-?(?:var|env)\(/i.test(p)) return true;
  const fn = /^(?:calc|clamp|min|max)\(/i.test(p);
  if (fn) return hasToken(p) && literalLengths(p).every(okLength);
  return false;
}

/** Is this one part of a border-radius value fine (S00-03)? */
export function radiusOk(part) {
  const p = part.trim();
  if (!p || KEYWORD.test(p) || p === '/') return true;
  if (/^0+(?:\.0+)?(?:px|rem|em|%)?$/.test(p) || /^(?:50|100)%$/.test(p)) return true;
  if (/^(?:var|env)\(/i.test(p)) return true;
  if (/^(?:calc|clamp|min|max)\(/i.test(p)) return hasToken(p) && literalLengths(p).every((l) => okLength(l) || /^(?:50|100)%$/.test(l));
  return false;
}

/** Is a whole font-size value fine (S00-01)? */
export function fontSizeOk(value, file) {
  const v = value.replace(/!important/i, '').trim();
  if (KEYWORD.test(v) || /^(smaller|larger)$/i.test(v)) return true;
  if (/^var\(\s*--(?:fs|t)-[\w-]+\s*(?:,[^()]*)?\)$/i.test(v)) return true;
  if (/^-?\d*\.?\d+(?:%|em)$/i.test(v)) return true;
  return FONT_SIZE_ALLOW.some((a) => a.value === v && (!a.file || a.file === file));
}

// ---------- CSS ----------
const PROP = /(?<![\w-])(font-size|padding(?:-[a-z]+)*|margin(?:-[a-z]+)*|row-gap|column-gap|gap|inset(?:-[a-z]+)*|border(?:-(?:top|bottom|start|end)-(?:left|right|start|end))?-radius)\s*:\s*([^;{}]+)/g;
const COLOUR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?)\(/i;

function lintCss(file, raw) {
  const hits = [];
  const text = blank(raw);
  const rawLines = raw.split('\n');
  const themeFile = file.startsWith('themes/'); // theme.css files: S00-05 only (their sizes and colours are the theme's own)
  const add = (rule, index, value) => {
    if (themeFile && rule !== 'S00-05') return;
    const line = lineOf(text, index);
    if (OFF_SCALE_RULES.includes(rule) && offScale(rawLines[line - 1])) return;
    hits.push({ rule, file, line, value: value.replace(/\s+/g, ' ').trim() });
  };

  for (const m of text.matchAll(PROP)) {
    const prop = m[1], value = m[2].replace(/\s+/g, ' ').trim();
    if (prop === 'font-size') { if (!fontSizeOk(value, file)) add('S00-01', m.index, value); }
    else if (/radius$/.test(prop)) { if (!parts(value).every(radiusOk)) add('S00-03', m.index, value); }
    else if (!parts(value).every(spaceOk)) add('S00-02', m.index, `${prop}: ${value}`);
  }

  // S00-04: one hit per line, judged on the comment-free text but the marker is read from the raw line.
  text.split('\n').forEach((ln, i) => {
    const colon = ln.indexOf(':');
    if (colon < 0 && ln.includes('{')) return; // a selector line; without a colon otherwise: the continuation of a multi-line value
    const m = COLOUR.exec(ln.slice(colon + 1));
    if (!m || /\/\*\s*raw:/.test(rawLines[i])) return;
    hits.push({ rule: 'S00-04', file, line: i + 1, value: m[0] === '#' ? '#' : ln.slice(colon + 1).match(/#[0-9a-f]{3,8}\b|(?:rgba?|hsla?)\([^)]*\)/i)?.[0] ?? m[0] });
  });

  // S00-05: a brace walk; the preludes of the open blocks tell whether an @media (hover: hover) and (pointer: fine) is around.
  const stack = []; let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '{') {
      const prelude = text.slice(start, i);
      stack.push(prelude.trim());
      if (!prelude.trim().startsWith('@')) {
        const sel = prelude.replace(/:not\(\s*:hover\s*\)/g, '');
        const h = /:hover\b/.exec(sel);
        if (h) {
          const guarded = stack.some((s) => /^@media/i.test(s) && /\(\s*hover\s*:\s*hover\s*\)/i.test(s) && /\(\s*pointer\s*:\s*fine\s*\)/i.test(s));
          if (!guarded) add('S00-05', start + prelude.indexOf(h[0]) , prelude.trim());
        }
      }
      start = i + 1;
    } else if (ch === '}') { stack.pop(); start = i + 1; }
    else if (ch === ';') start = i + 1;
  }
  return themeFile ? hits.filter((h) => h.rule === 'S00-05') : hits;
}

// ---------- JS ----------
const MSG = /(?:\b(?:err|error|e|ex|problem|failure)|\.error)\??\.message\b/;
const MESSAGE_MARK = /\/\/\s*message:\s*\S/; // `// message: <why>` ends the line; the reason is required
const NOT_DISPLAY = /^\s*(?:\/\/|\*)/;
// `const { message } = err` takes the message out without naming it; it is shown later, so it is a hit too.
const DESTRUCTURED = /\{[^}]*\bmessage\b[^}]*\}\s*=\s*(?:err|error|e|ex|problem|failure)\b/;
const VISIBLE_CTX = /html`|\blabel=|\btitle=|\bplaceholder=|aria-label|\btoast\w*\(|\bconfirm\(|\bh\(|>[^<>]*\s&\s[^<>]*</;
const STRING = /'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g;
const BARE_AMP = /(?<![&\w])&(?!&|amp;|lt;|gt;|nbsp;|quot;|apos;|#\d|#x[0-9a-f]|\w+;)/i;

function lintJs(file, raw) {
  const hits = [];
  // strip /* */ and whole-line // comments, keep line numbers
  const text = raw.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));
  const clean = text.split('\n').map((l) => (/^\s*\/\//.test(l) ? '' : l));
  clean.forEach((ln, i) => {
    const n = i + 1;
    // Tested or compared, not shown: .test(x.message), .exec(x.message), x.message.startsWith(...), x.message !== '...', console.*(...).
    // Only the uses that are not shown are taken out, one by one (a line that also toasts the message stays a hit):
    // .test / .exec / .match / .includes(x.message), x.message.startsWith / endsWith / includes / test(...), x.message === '...',
    // a request body (body: x.message), a message handed to a field (message: x.message), x.message ?? x, console.*(...).
    const shown = ln
      .replace(/\.(?:test|exec|match|includes)\(\s*[\w.?]+\.message\s*\)/g, '')
      .replace(/[\w.?]+\.message\.(?:startsWith|endsWith|includes|test)\(/g, '(')
      .replace(/[\w.?]+\.message\s*[!=]==?\s*['"`]/g, "'")
      .replace(/\b(?:body|message):\s*[\w.?]+\.message/g, '')
      .replace(/[\w.?]+\.message\s*\?\?\s*(?:err|error|e)\b/g, '')
      .replace(/console\.\w+\([^;]*/g, '')
      .replace(/\/\/\s*message:.*$/, '');
    if ((MSG.test(shown) || DESTRUCTURED.test(shown)) && !NOT_DISPLAY.test(shown)) {
      if (!MESSAGE_MARK.test(ln)) hits.push({ rule: 'S04-02', file, line: n, value: ln.trim().slice(0, 120) });
    }
    const t = /\b(?:toast\w*|said|announce)\(\s*(['"`])(Saved|Updated)\.?\1|\b(?:message|msg|said|what)\s*=\s*(['"`])(Saved|Updated)\.?\3/.exec(ln);
    if (t) hits.push({ rule: 'S04-05', file, line: n, value: t[2] || t[4] });
    // S04-06: bare & in a visible string (string literal on a visible line, or text between tags)
    if (VISIBLE_CTX.test(ln)) {
      const seen = new Set();
      for (const s of ln.match(STRING) || []) if (/\s&\s|\w&\w|\s&\w|\w&\s/.test(s) && BARE_AMP.test(s) && !/^['"`]\s*['"`]$/.test(s) && !/\\u0026|\/&\//.test(s)) seen.add(s);
      for (const m of ln.matchAll(/>([^<>]*\s&\s[^<>]*)</g)) seen.add(m[1].trim());
      for (const s of seen) if (BARE_AMP.test(s)) hits.push({ rule: 'S04-06', file, line: n, value: s.length > 100 ? s.slice(0, 100) : s });
    }
  });
  hits.push(...confirmCalls(file, clean.join('\n')));
  hits.push(...spinnerCalls(file, clean.join('\n')));
  hits.push(...saveCalls(file, clean.join('\n')));
  return hits;
}

// S04-05: save( calls (settings-save.js's save(fn, message, failed): three arguments) and savePrefs( calls (the Profile tab's
// savePrefs(prefs, thing): two) with fewer arguments. Only in a file that imports save from settings-save; another file's own
// save() is not this one. Read as spinnerCalls does (strings skipped, to the balancing bracket); a trailing comma adds none.
function saveCalls(file, text) {
  const hits = [];
  if (!/import\s*\{[^}]*save[^}]*\}\s*from\s*['"][^'"]*settings-save/.test(text)) return hits;
  for (const m of text.matchAll(/(?<![\w$.])(save|savePrefs)\s*\(/g)) {
    if (/function\s+$/.test(text.slice(Math.max(0, m.index - 12), m.index))) continue; // the definition
    if (/(?<!:)\/\//.test(text.slice(text.lastIndexOf('\n', m.index) + 1, m.index))) continue; // in a trailing // comment
    const need = m[1] === 'save' ? 3 : 2;
    let depth = 1, i = m.index + m[0].length, args = 0, fresh = true;
    while (i < text.length && depth > 0) {
      const ch = text[i];
      if (ch === "'" || ch === '"' || ch === '`') {
        let j = i + 1;
        while (j < text.length && text[j] !== ch) j += text[j] === '\\' ? 2 : 1;
        if (fresh) { args++; fresh = false; }
        i = j + 1;
        continue;
      }
      if (ch === '(' || ch === '[' || ch === '{') depth++;
      else if (ch === ')' || ch === ']' || ch === '}') depth--;
      if (depth === 1 && ch === ',') fresh = true;
      else if (depth > 0 && fresh && /\S/.test(ch)) { args++; fresh = false; }
      i++;
    }
    if (args < need) hits.push({ rule: 'S04-05', file, line: text.slice(0, m.index).split('\n').length, value: text.slice(m.index, m.index + 80).split('\n')[0].trim() });
  }
  return hits;
}

// S00-11: spinner( calls and <${Spinner} elements without a label. Read as confirmCalls does (strings blanked, to the balancing paren).
function spinnerCalls(file, text) {
  const hits = [];
  const hit = (index) => hits.push({ rule: 'S00-11', file, line: text.slice(0, index).split('\n').length, value: text.slice(index, index + 80).split('\n')[0].trim() });
  for (const m of text.matchAll(/(?<![\w$.])spinner\s*\(/g)) {
    if (/function\s+$/.test(text.slice(Math.max(0, m.index - 12), m.index))) continue; // the definition
    let depth = 1, i = m.index + m[0].length, first = '', done = false;
    while (i < text.length && depth > 0) {
      const ch = text[i];
      if (ch === "'" || ch === '"' || ch === '`') { // a string: skip to its end (a backslash escapes); it still counts as an argument
        let j = i + 1;
        while (j < text.length && text[j] !== ch) j += text[j] === '\\' ? 2 : 1;
        if (!done) first += ch + ch;
        i = j + 1;
        continue;
      }
      if (ch === '(' || ch === '[' || ch === '{') depth++;
      else if (ch === ')' || ch === ']' || ch === '}') depth--;
      else if (ch === ',' && depth === 1) done = true;
      if (depth > 0 && !done) first += ch;
      i++;
    }
    if (!first.trim() || first.trim().startsWith('{')) hit(m.index); // no first argument, or only the options
  }
  for (const m of text.matchAll(/<\$\{Spinner\}([^>]*)>/g)) if (!/\blabel\s*=/.test(m[1])) hit(m.index);
  return hits;
}

// S00-10: confirmDialog( calls without a confirm option. `text` has its comments blanked (line numbers kept).
function confirmCalls(file, text) {
  const hits = [];
  for (const m of text.matchAll(/\bconfirmDialog\s*\(/g)) {
    if (/(?:function\s+|\.)$/.test(text.slice(Math.max(0, m.index - 12), m.index))) continue; // the definition
    let depth = 1, i = m.index + m[0].length, args = '';
    while (i < text.length && depth > 0) {
      const ch = text[i];
      if (ch === "'" || ch === '"' || ch === '`') { // a string: skip to its end (a backslash escapes), keep nothing of it
        let j = i + 1;
        while (j < text.length && text[j] !== ch) j += text[j] === '\\' ? 2 : 1;
        args += ch + ch;
        i = j + 1;
        continue;
      }
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      if (depth > 0) args += ch;
      i++;
    }
    if (!/\bconfirm\s*:|[{,]\s*confirm\s*(?=[,}])/.test(args)) hits.push({ rule: 'S00-10', file, line: text.slice(0, m.index).split('\n').length, value: text.slice(m.index, m.index + 80).split('\n')[0].trim() });
  }
  return hits;
}

// ---------- public API ----------
/** Hits for one file. `file` is a repo-relative path with forward slashes. */
export function lintFile(file, text) {
  if (file.endsWith('.css')) return lintCss(file, text);
  if (file.endsWith('.js') || file.endsWith('.mjs')) return lintJs(file, text);
  return [];
}

/** `files`: { 'public/css/app.css': '<text>', ... } -> hits sorted by rule, file, line. */
export function lint(files) {
  const hits = Object.entries(files).flatMap(([f, t]) => lintFile(f, t));
  return hits.sort((a, b) => a.rule.localeCompare(b.rule) || a.file.localeCompare(b.file) || a.line - b.line);
}

/** { total, rules: { rule: n }, files: { rule: { file: n } } }, every rule present (0 when clean). */
export function summarise(hits) {
  const rules = Object.fromEntries(RULES.map((r) => [r, 0]));
  const files = Object.fromEntries(RULES.map((r) => [r, {}]));
  for (const h of hits) { rules[h.rule]++; files[h.rule][h.file] = (files[h.rule][h.file] || 0) + 1; }
  return { total: hits.length, rules, files };
}

/** The scanned files of a checkout: css (when present) and every .js under public/js. */
export function collect(root) {
  const out = {};
  const read = (rel) => { out[rel] = fs.readFileSync(path.join(root, rel), 'utf8'); };
  for (const f of CSS_FILES) if (fs.existsSync(path.join(root, f))) read(f);
  if (fs.existsSync(path.join(root, 'themes'))) {
    for (const d of fs.readdirSync(path.join(root, 'themes'), { withFileTypes: true })) {
      const rel = `themes/${d.name}/theme.css`;
      if (d.isDirectory() && fs.existsSync(path.join(root, rel))) read(rel);
    }
  }
  const walk = (dir) => {
    for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(rel); else if (e.name.endsWith('.js')) read(rel);
    }
  };
  walk('public/js');
  return out;
}

// ---------- CLI ----------
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const only = args.includes('--rule') ? args[args.indexOf('--rule') + 1] : null;
  const root = path.resolve(import.meta.dirname, '..');
  const hits = lint(collect(root));
  if (!args.includes('--json')) for (const h of hits) if (!only || h.rule === only) console.log(`${h.rule} · ${h.file}:${h.line} · ${h.value}`);
  const s = summarise(only ? hits.filter((h) => h.rule === only) : hits);
  console.log(JSON.stringify(s, null, 2));
}
