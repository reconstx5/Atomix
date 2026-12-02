// v0.32: "New episode" / "New season" on show cards (Library.list's new_kind, serialize's newKind, the card badge).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { tempDir } from './helpers.js';
import { openDatabase } from '../src/db.js';
import { Library } from '../src/library/queries.js';
import { serializeItem } from '../src/api/serialize.js';

const DAY = 86400000;
const now = Date.now();
let db, library;
let seq = 0;
function add(f, at) {
  const fields = { library_id: 1, kind: 'show', title: `T${++seq}`, path: `/tv/${seq}`, size: 1, mtime: 1, ...f };
  const cols = Object.keys(fields);
  return Number(db.run(`INSERT INTO items (${cols.join(',')}, added_at, updated_at) VALUES (${cols.map(() => '?').join(',')}, ?, ?)`, ...Object.values(fields), at, at).lastInsertRowid);
}
function season(show, n, at) {
  return add({ kind: 'season', parent_id: show, show_id: show, season: n, title: `Season ${n}` }, at);
}
function episode(show, s, n, at) {
  return add({ kind: 'episode', parent_id: s, show_id: show, season: 1, episode: n }, at);
}
const watched = (id) => db.run('INSERT INTO progress (profile_id, item_id, position, duration, watched, updated_at) VALUES (1, ?, 0, 100, 1, ?)', id, now);
const ids = {};
const viewer = { userId: 1, profileId: 1, kids: false, maxAge: null, allowUnrated: true, libraryIds: null };

before(() => {
  db = openDatabase(path.join(tempDir(), 'n.db'));
  db.run('PRAGMA foreign_keys = OFF');
  db.run("INSERT INTO libraries (name, type, paths, options, created_at) VALUES ('TV', 'tv', '[]', '{}', ?)", now);
  library = new Library(db);
  const old = now - 60 * DAY;
  // An old show with a new episode in an old season.
  ids.episode = add({ title: 'Ep' }, old);
  const s1 = season(ids.episode, 1, old);
  episode(ids.episode, s1, 1, old);
  episode(ids.episode, s1, 2, now - 2 * DAY);
  // An old show with a whole new season.
  ids.season = add({ title: 'Sea' }, old);
  episode(ids.season, season(ids.season, 1, old), 1, old);
  episode(ids.season, season(ids.season, 2, now - 3 * DAY), 1, now - 3 * DAY);
  // A show that is itself new: no badge.
  ids.fresh = add({ title: 'Fresh' }, now - DAY);
  episode(ids.fresh, season(ids.fresh, 1, now - DAY), 1, now - DAY);
  // The new episode already watched: no badge.
  ids.seen = add({ title: 'Seen' }, old);
  const s3 = season(ids.seen, 1, old);
  episode(ids.seen, s3, 1, old);
  watched(episode(ids.seen, s3, 2, now - DAY));
  // The newest episode arrived 20 days ago: no badge.
  ids.stale = add({ title: 'Stale' }, old);
  episode(ids.stale, season(ids.stale, 1, old), 1, now - 20 * DAY);
});

const kindOf = (rows, id) => rows.find((r) => r.id === id).new_kind ?? null;

test('list: new_kind is episode, season or null by the 14-day window and what this profile watched', () => {
  const rows = library.list({ viewer, libraryId: 1, kind: 'show' });
  assert.equal(kindOf(rows, ids.episode), 'episode');
  assert.equal(kindOf(rows, ids.season), 'season');
  assert.equal(kindOf(rows, ids.fresh), null, 'a new show is new as a whole');
  assert.equal(kindOf(rows, ids.seen), null, 'watched already');
  assert.equal(kindOf(rows, ids.stale), null, 'older than 14 days');
});

test('list: another profile still sees the episode it has not watched', () => {
  const rows = library.list({ viewer: { ...viewer, profileId: 2 }, libraryId: 1, kind: 'show' });
  assert.equal(kindOf(rows, ids.seen), 'episode');
});

test('serialize: newKind is passed on only when set', () => {
  const rows = library.list({ viewer, libraryId: 1, kind: 'show' });
  assert.equal(serializeItem(rows.find((r) => r.id === ids.season)).newKind, 'season');
  assert.equal('newKind' in serializeItem(rows.find((r) => r.id === ids.stale)), false);
});

test('card label and badge text', async () => {
  const { cardState, newBadgeText } = await import('../public/js/components.js');
  assert.equal(newBadgeText({ kind: 'show', newKind: 'season' }), 'New season');
  assert.equal(newBadgeText({ kind: 'show', newKind: 'episode' }), 'New episode');
  assert.equal(newBadgeText({ kind: 'show' }), null);
  assert.equal(newBadgeText({ kind: 'show', newKind: 'episode', progress: { watched: true } }), null, 'Watched wins');
  assert.equal(cardState({ kind: 'show', unwatched: 3, newKind: 'episode' }), ', 3 unwatched, new episode');
  assert.equal(cardState({ kind: 'show', unwatched: 3 }), ', 3 unwatched');
});
