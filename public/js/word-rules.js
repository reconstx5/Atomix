// Word rules (polish v0.31, system.md W): the action labels the app uses for Delete, Remove and Disconnect, with what each
// one does. Pure (no DOM), so test/word-rules.test.js sees exactly what the page shows: callers import their label from here.
//   kind 'server' = it goes from Atomix for everyone (or, for Disconnect, the link to a server or service ends; the server stays)
//   kind 'list'   = it leaves a list or a view; the thing itself stays
//   kind 'device' = it goes off this device
// Delete is only ever 'server'; Remove only 'list' or 'device'; Disconnect only 'server' (it ends a connection).
// `title(name)` is the question a confirm asks; its verb is the label's verb ("A confirm button repeats the title's verb").

export const KINDS = Object.freeze(['server', 'list', 'device']);
export const VERBS = Object.freeze(['Delete', 'Remove', 'Disconnect']);

// `short` is the same action where a tight row or menu shows only the verb ("Delete", "Remove"); it keeps the label's verb and kind.
const row = (label, kind, title, short) => Object.freeze({ label, kind, ...(title ? { title } : {}), ...(short ? { short } : {}) });

export const WORDS = Object.freeze({
  // Disconnect: ends a connection; the server or service stays where it is
  disconnectServer: row('Disconnect', 'server', (name) => `Disconnect ${name}?`),
  disconnectService: row('Disconnect', 'server'),
  // Delete: gone from Atomix for everyone
  deleteLibrary: row('Delete library', 'server', (name) => `Delete ${name}?`),
  deleteCollection: row('Delete collection', 'server', () => 'Delete this collection?', 'Delete'),
  deletePlaylist: row('Delete playlist', 'server', () => 'Delete this playlist?', 'Delete'),
  deleteProfile: row('Delete profile', 'server', (name) => `Delete ${name}?`, 'Delete'),
  deleteUser: row('Delete user', 'server', (name) => `Delete ${name}?`, 'Delete'),
  deleteRecording: row('Delete recording', 'server', () => 'Delete this recording?', 'Delete'),
  // Remove: out of a list, off this device or this view
  removeFromHome: row('Remove from Home', 'list', (name) => `Remove ${name} from Home?`, 'Remove'),
  removeFromCastDevices: row('Remove from cast devices', 'list', (name) => `Remove ${name} from cast devices?`, 'Remove'),
  removeFromPlaylist: row('Remove from playlist', 'list'),
  removeFromFavourites: row('Remove from favourites', 'list'),
  // Clears the catalogue entries whose files are already gone; nothing on disk is touched (so a Remove of kind list).
  removeMissingTitles: row('Remove missing titles', 'list', undefined, 'Remove'),
  removeRule: row('Remove rule', 'list'),
  removeDownload: row('Remove download', 'device', undefined, 'Remove'),
  removeAllDownloads: row('Remove all downloads', 'device', () => 'Remove all downloads?', 'Remove all'),
  removeFromQueue: row('Remove from queue', 'list', undefined, 'Remove'),
  removeRecentSearch: row('Remove search', 'list', undefined, 'Remove'),
  removeFromCollection: row('Remove from collection', 'list', undefined, 'Remove'),
  removeFailedRecording: row('Remove from list', 'list', undefined, 'Remove'),
});

/** The label of a word-rules action; throws on a name that is not in the table, so a typo cannot reach the page. */
export function wordLabel(name) {
  const w = WORDS[name];
  if (!w) throw new Error(`word-rules: no action called "${name}"`);
  return w.label;
}

/** The short form of an action (the bare verb a tight row shows); throws where the action has none. */
export function wordShort(name) {
  const w = WORDS[name];
  if (!w?.short) throw new Error(`word-rules: "${name}" has no short form`);
  return w.short;
}

/** The confirm question of an action, with the thing's name where the title has one. */
export function wordTitle(name, thing) {
  const w = WORDS[name];
  if (!w?.title) throw new Error(`word-rules: "${name}" has no confirm title`);
  return w.title(thing);
}

/** What is wrong with one action: a list of problems, empty when it fits the rules. */
export function wordProblems(name, w) {
  const out = [];
  const label = String(w?.label ?? '');
  const verb = VERBS.find((v) => label === v || label.startsWith(`${v} `));
  if (!verb) out.push(`${name}: "${label}" does not start with Delete, Remove or Disconnect`);
  if (!KINDS.includes(w?.kind)) out.push(`${name}: kind "${w?.kind}" is not server, list or device`);
  if (verb === 'Remove' && w.kind === 'server') out.push(`${name}: "${label}" is a Remove of a server thing; use Delete, or Disconnect for a connection`);
  if (verb === 'Delete' && w.kind !== 'server') out.push(`${name}: "${label}" is a Delete of something that stays (${w.kind}); use Remove`);
  if (verb === 'Disconnect' && w.kind !== 'server') out.push(`${name}: "${label}" is a Disconnect of kind ${w.kind}`);
  if ((verb === 'Delete' || verb === 'Remove') && label.trim().split(/\s+/).length < 2) out.push(`${name}: "${label}" does not name the thing`);
  if (w?.short !== undefined) {
    const sv = VERBS.find((v) => w.short === v || w.short.startsWith(`${v} `));
    if (sv !== verb) out.push(`${name}: the short form "${w.short}" does not keep the verb ${verb}`);
    if (!label.startsWith(w.short)) out.push(`${name}: the short form "${w.short}" is not the start of "${label}"`);
    if (/&/.test(w.short) || /[.!?]\s*$/.test(w.short)) out.push(`${name}: the short form "${w.short}" has an "&" or ends in punctuation`);
  }
  if (/&/.test(label)) out.push(`${name}: "${label}" has an "&"; write "and"`);
  if (/[.!?]\s*$/.test(label)) out.push(`${name}: "${label}" ends in punctuation`);
  // Sentence case: after the first word only "Home" (a place name) may start with a capital.
  if (label.split(/\s+/).slice(1).some((word) => /^[A-Z]/.test(word) && word !== 'Home')) out.push(`${name}: "${label}" is not sentence case`);
  if (w?.title) {
    const q = String(w.title('Name'));
    if (verb && !q.startsWith(`${verb} `) && q !== `${verb}?`) out.push(`${name}: the title "${q}" does not repeat the verb ${verb}`);
    if (!q.endsWith('?')) out.push(`${name}: the title "${q}" is not a question`);
    if (/&/.test(q)) out.push(`${name}: the title has an "&"`);
  }
  return out;
}

/** Every problem in a table (the real one by default). */
export function tableProblems(table = WORDS) {
  return Object.entries(table).flatMap(([name, w]) => wordProblems(name, w));
}
