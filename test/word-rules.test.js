// Word rules (system.md W, screens/04 S04-04): the table of Delete / Remove / Disconnect labels, the checker that
// judges it (tried on bad samples, so it can fail), and a scan that no such label is still typed into a view.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { WORDS, wordLabel, wordShort, wordTitle, wordProblems, tableProblems } from '../public/js/word-rules.js';

const ROOT = path.resolve(import.meta.dirname, '..');

test('the real table follows the word rules', () => {
  assert.deepEqual(tableProblems(), []);
  assert.ok(Object.isFrozen(WORDS));
});

test('the table says what the spec says', () => {
  assert.equal(wordLabel('disconnectServer'), 'Disconnect');
  assert.equal(wordTitle('disconnectServer', 'Plex'), 'Disconnect Plex?');
  assert.equal(wordLabel('deleteLibrary'), 'Delete library');
  assert.equal(wordLabel('deletePlaylist'), 'Delete playlist');
  assert.equal(wordLabel('deleteProfile'), 'Delete profile');
  assert.equal(wordLabel('deleteUser'), 'Delete user');
  assert.equal(wordLabel('deleteCollection'), 'Delete collection');
  assert.equal(wordLabel('deleteRecording'), 'Delete recording');
  assert.equal(wordLabel('removeFromHome'), 'Remove from Home');
  assert.equal(wordTitle('removeFromHome', 'Router'), 'Remove Router from Home?');
  assert.equal(wordTitle('removeFromCastDevices', 'Bedroom TV'), 'Remove Bedroom TV from cast devices?');
  assert.equal(wordLabel('removeFromPlaylist'), 'Remove from playlist');
  assert.throws(() => wordLabel('deleteEverything'), /no action called/);
  assert.throws(() => wordTitle('removeDownload', 'x'), /no confirm title/);
});

test('a short form keeps its verb and kind, and is read through wordShort', () => {
  assert.equal(wordShort('deletePlaylist'), 'Delete');
  assert.equal(wordShort('removeAllDownloads'), 'Remove all');
  assert.throws(() => wordShort('disconnectServer'), /no short form/);
  assert.match(wordProblems('x', { label: 'Delete playlist', kind: 'server', short: 'Remove' }).join(), /does not keep the verb/);
  assert.match(wordProblems('x', { label: 'Delete playlist', kind: 'server', short: 'Delete &' }).join(), /&/);
  assert.match(wordProblems('x', { label: 'Remove download', kind: 'device', short: 'Remove all' }).join(), /not the start/);
  assert.deepEqual(wordProblems('x', { label: 'Remove download', kind: 'device', short: 'Remove' }), []);
});

test('the checker fails a Remove of a server thing, a Delete of a list thing and a visible ampersand', () => {
  const bad = (w) => wordProblems('x', w);
  assert.equal(bad({ label: 'Remove library', kind: 'server' }).length, 1);
  assert.match(bad({ label: 'Remove library', kind: 'server' })[0], /Remove of a server thing/);
  assert.match(bad({ label: 'Delete from playlist', kind: 'list' })[0], /Delete of something that stays/);
  assert.match(bad({ label: 'Delete download', kind: 'device' })[0], /Delete of something that stays/);
  assert.match(bad({ label: 'Remove cast & TV devices', kind: 'list' }).join(), /&/);
  assert.match(bad({ label: 'Disconnect', kind: 'list' })[0], /Disconnect of kind list/);
  assert.match(bad({ label: 'Delete', kind: 'server' })[0], /does not name the thing/);
  assert.match(bad({ label: 'Erase library', kind: 'server' })[0], /does not start with/);
  assert.match(bad({ label: 'Remove it', kind: 'trash' }).join(), /kind "trash"/);
  assert.match(bad({ label: 'Delete Library', kind: 'server' })[0], /sentence case/);
  assert.match(bad({ label: 'Delete library', kind: 'server', title: (n) => `Remove ${n}?` })[0], /repeat the verb/);
  assert.match(bad({ label: 'Delete library', kind: 'server', title: (n) => `Delete ${n}` })[0], /not a question/);
  assert.deepEqual(bad({ label: 'Remove from Home', kind: 'list', title: (n) => `Remove ${n} from Home?` }), []);
  assert.equal(tableProblems({ a: { label: 'Remove library', kind: 'server' }, b: { label: 'Delete playlist', kind: 'server' } }).length, 1);
});

// ---- no label typed by hand outside the module ----
const LABEL = /^(Delete|Remove|Disconnect)( [^?.!]*)?$/; // a verb alone ("Remove") or with its thing ("Delete playlist")
// A settings toggle and a checkbox, not actions that delete or remove something: allowed to stay as typed.
const NOT_ACTIONS = new Set(['Remove the PIN', 'Delete played episodes']);

function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'vendor' ? [] : files(path.join(dir, e.name))) : e.name.endsWith('.js') ? [path.join(dir, e.name)] : []));
}

/** Whole string literals ('...' or "...") whose text is an action label, with their line. */
function typedLabels(text) {
  const out = [];
  text.split(/\r?\n/).forEach((ln, i) => {
    if (/^\s*(\/\/|\*|\/\*)/.test(ln)) return;
    const code = ln.replace(/\s\/\/\s.*$/, ''); // a trailing comment is prose
    for (const m of code.matchAll(/(['"])((?:Delete|Remove|Disconnect)\b[^'"\n]*)\1/g)) if (LABEL.test(m[2]) && !NOT_ACTIONS.has(m[2])) out.push([i + 1, m[2]]);
    for (const m of code.matchAll(/>\s*((?:Delete|Remove|Disconnect)(?: [a-z ]+)?)\s*<\//g)) out.push([i + 1, m[1]]); // text between tags
  });
  return out;
}

test('the scan finds a label typed by hand', () => {
  assert.deepEqual(typedLabels("const a = button('Delete playlist', {});\nconst b = 'Remove this?';\n// 'Remove from list'\nh('span', {}, 'Remove the PIN')"), [[1, 'Delete playlist']]);
  assert.deepEqual(typedLabels('<${Button} label="Remove all downloads" />'), [[1, 'Remove all downloads']]);
  assert.deepEqual(typedLabels('label="Disconnect"'), [[1, 'Disconnect']]);
  assert.deepEqual(typedLabels("{ label: 'Remove', icon: 'trash' }"), [[1, 'Remove']]);
  assert.deepEqual(typedLabels('<button class="btn">Delete</button>'), [[1, 'Delete']]);
  assert.deepEqual(typedLabels("title: 'Remove', x: 'Deleted', y: 'Remove?'"), [[1, 'Remove']]);
});

test('no Delete, Remove or Disconnect action label is typed into public/js outside word-rules.js', () => {
  const found = [];
  for (const f of files(path.join(ROOT, 'public/js'))) {
    if (f.endsWith(`${path.sep}word-rules.js`)) continue;
    for (const [line, text] of typedLabels(fs.readFileSync(f, 'utf8'))) found.push(`${path.relative(ROOT, f)}:${line} "${text}"`);
  }
  assert.deepEqual(found, []);
});
