// Settings: what each tab decides and says, as plain functions (tested in test/settings-rules.test.js). Nothing here
// touches the page, the server or app.js, so Node can run it. Every sentence and choice is copied from the Settings
// screen as it was before the move to Preact (views/settings.js, views/settings-music.js, cast.js). Where the screen
// used timeAgo, the rule takes `ago` (a function from a time to words) so this file needs no dom.js.

import { isNoAnswer, errorKind, couldntText, failedToast, NO_ANSWER_TEXT } from './toast-text.js';

// ---------------- Tabs ----------------
// `name` is what a tab is called where its label alone would not say enough (see placeName).
export const TABS = [
  { id: 'profile', label: 'Profile', icon: 'user', group: 'You' },
  { id: 'profiles', label: 'Household', icon: 'users', group: 'You', adult: true },
  { id: 'dashboard', label: 'Dashboard', icon: 'dashboard', group: 'Server', admin: true },
  { id: 'libraries', label: 'Libraries', icon: 'folder', group: 'Server', admin: true },
  { id: 'users', label: 'Users', icon: 'users', group: 'Server', admin: true },
  { id: 'plugins', label: 'Plugins', icon: 'addons', group: 'Server', admin: true },
  { id: 'live', label: 'Live TV', icon: 'live', group: 'Server', admin: true, live: true },
  { id: 'activity', label: 'Activity', icon: 'list', group: 'Server', admin: true },
  { id: 'server', label: 'Settings', name: 'Server settings', icon: 'server', group: 'Server', admin: true },
];

/** The tabs this person may open: admin ones for admins, Household not on a Kids profile, Live TV when it is on. */
export function visibleTabs({ admin, kids, live }) {
  return TABS.filter((t) => (!t.admin || admin) && (!t.adult || !kids) && (!t.live || live));
}

/** The tab bar: the tabs under their group, in order; `label` is null when there is only one group (nobody but an admin). */
export function tabGroups(tabs) {
  const names = [...new Set(tabs.map((t) => t.group))];
  return names.map((name) => ({ label: names.length > 1 ? name : null, tabs: tabs.filter((t) => t.group === name) }));
}

/** The tab to show for the address's tab, and whether the address must be replaced with plain #/settings. */
export function pickTab(tabs, wanted) {
  const tab = tabs.find((t) => t.id === wanted) || tabs[0];
  return { tab, redirect: Boolean(wanted) && tab.id !== wanted };
}

// ---------------- Sections ----------------
// The rails of Profile and Server, in order (a tab not here has none: it is one short list or form). `sub` is the line
// under the name, `lede` the sentence under the section's heading; a new `group` leaves a gap above it in the rail.
export const SECTIONS = {
  profile: [
    { id: 'appearance', name: 'Appearance', sub: 'Theme, accent, text', group: 1, lede: 'How Atomix looks on this profile, on every device.' },
    { id: 'playback', name: 'Playback', sub: 'Quality, subtitles', group: 1 },
    { id: 'menu', name: 'Menu', sub: 'Pinned libraries', group: 1 },
    { id: 'home', name: 'Home screen', sub: 'Rows', group: 1 },
    { id: 'listening', name: 'Listening', sub: 'Music', group: 1, lede: 'For audiobooks and podcasts: the skip buttons, J and L, and Left and Right on the player bar.' },
    { id: 'stats', name: 'Stats', group: 1 },
    { id: 'apps', name: 'Apps and scrobbling', sub: 'Infuse, Last.fm', group: 2 },
    { id: 'devices', name: 'Devices', sub: 'Quick Connect, install', group: 2 },
    { id: 'account', name: 'Account', kidsName: 'Profile', group: 2 },
  ],
  server: [
    { id: 'general', name: 'General', sub: 'Name, sign-in', group: 1, lede: 'What people see when they reach this server.' },
    { id: 'https', name: 'Secure address', sub: 'HTTPS', group: 1 },
    { id: 'metadata', name: 'Metadata', sub: 'TMDB, ratings', group: 1 },
    { id: 'playback', name: 'Playback and transcoding', group: 1, lede: "How Atomix converts video that a device can't play as it is." },
    { id: 'casting', name: 'Casting', group: 1 },
    { id: 'tasks', name: 'Background tasks', sub: 'Scans, previews', group: 2 },
    { id: 'extras', name: 'Online extras', sub: 'Trailers, lyrics, Last.fm', group: 2 },
    { id: 'signin', name: 'Signing in', sub: 'Quick Connect', group: 2 },
    { id: 'downloads', name: 'Downloads', sub: 'Space per device', group: 2, lede: 'Copies people can take offline.' },
    { id: 'arr', name: 'Download apps', sub: 'Sonarr, Radarr', group: 2 },
    { id: 'home', name: 'Home screen', sub: 'For everyone', group: 2 },
  ],
};

/**
 * A tab's sections as this person sees them (a Kids profile's Account is called "Profile"); none for a tab without a
 * rail.
 */
export function tabSections(tabId, { kids = false } = {}) {
  const list = Object.prototype.hasOwnProperty.call(SECTIONS, tabId) ? SECTIONS[tabId] : [];
  return kids ? list.map((s) => (s.kidsName ? { ...s, name: s.kidsName } : s)) : list;
}

/**
 * What an address shows: `section` (an id, or null for a tab without a rail and a phone's list), `list` (a phone's
 * section list, on the bare tab), and whether the address must be replaced with the plain #/settings/<tab> (a section
 * that isn't one of this tab's, or any section on a tab without a rail).
 */
export function pickSection(tabId, wanted, { phone = false, kids = false } = {}) {
  const sections = tabSections(tabId, { kids });
  const found = sections.find((s) => s.id === wanted);
  if (found) return { section: found.id, list: false, redirect: false };
  const list = phone && sections.length > 0;
  return { section: list ? null : sections[0]?.id ?? null, list, redirect: Boolean(wanted) };
}

/**
 * The page's title (the server's name is added by setTitle): "Playback · Profile", "Downloads · Server settings",
 * "Users".
 */
export function settingsTitle(tab, sectionId, { kids = false } = {}) {
  const section = tabSections(tab.id, { kids }).find((s) => s.id === sectionId);
  return section ? `${section.name} · ${placeName(tab)}` : placeName(tab);
}

/** The tab's name where it stands alone: in a title, on a phone's Back link, as its tab's and rail's accessible name. */
export const placeName = (tab) => tab.name || tab.label;

// ---------------- Constants moved from settings.js ----------------
export const KIDS_LEVELS = [
  [5, 'Little kids — G only'],
  [10, 'Kids — up to PG'],
  [13, 'Pre-teens — up to 13 (PG-13, R13, 12A)'],
  [16, 'Teens — up to 16 (M, R16, 15)'],
];
export const LIBRARY_ICON = { movies: 'film', tv: 'tv', music: 'music', podcasts: 'mic', audiobooks: 'book', books: 'book', comics: 'book' };
export const LIBRARY_NOUN = { movies: 'movies', tv: 'shows', music: 'albums', podcasts: 'podcasts', audiobooks: 'books', books: 'books', comics: 'comics' };
export const SERVER_KINDS = [
  ['jellyfin', 'Jellyfin'],
  ['emby', 'Emby'],
  ['plex', 'Plex'],
  ['atomix', 'Atomix'],
];
const kindName = (k) => SERVER_KINDS.find(([id]) => id === k)?.[1] || k;

// ---------------- Answers that aren't what they should be ----------------
export class LoadProblem extends Error {
  constructor(message = 'The answer was not what Atomix expected.') {
    super(message);
    this.name = 'LoadProblem';
  }
}

/** The value if it is a list; otherwise a LoadProblem (so the tab says so, rather than crashing on `.map`). */
export function asList(value) {
  if (!Array.isArray(value)) throw new LoadProblem();
  return value;
}

/** The value if it is a plain object (not null, not a list); otherwise a LoadProblem. */
export function asObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new LoadProblem();
  return value;
}

/** A list whose every row is a plain object (Household's profiles, Users' people); anything else is a LoadProblem. */
export function asRows(value) {
  asList(value).forEach(asObject);
  return value;
}

/** A list (or absent: null, undefined, '', 0, false) of plain objects; anything else is a LoadProblem. */
const rowsOf = (value) => (value ? asList(value).forEach(asObject) : undefined);

// The cards that load themselves (Profile → Stats, Apps, Scrobbling; Dashboard → Household): the answer if the card
// can draw every part it reads without a guard, else null (the card keeps what it shows and says nothing new).
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isRows = (v) => Array.isArray(v) && v.every(isObject);

/** This profile's stats: the day × hour grid (a list of lists) and the four top lists (lists of rows); else null. */
export function statsAnswer(s) {
  if (!isObject(s) || !Array.isArray(s.grid) || !s.grid.every(Array.isArray)) return null;
  return ['topFilms', 'topShows', 'topArtists', 'topSongs'].every((k) => isRows(s[k])) ? s : null;
}

/** Every profile's hours (Dashboard → Household): a list of rows; else null. */
export const householdStatsAnswer = (rows) => (isRows(rows) ? rows : null);

/** This profile's app passwords: a list of rows; else null. */
export const appPasswordsAnswer = (rows) => (isRows(rows) ? rows : null);

/** The scrobbling services: an object whose services are rows, ListenBrainz and Last.fm among them; else null. */
export function scrobblersAnswer(st) {
  if (!isObject(st) || !isRows(st.services)) return null;
  return ['listenbrainz', 'lastfm'].every((k) => st.services.some((x) => x.service === k)) ? st : null;
}

/**
 * The Dashboard's two answers, checked for every part the tab draws without a guard: a wrong shape is a LoadProblem
 * here (the sentence and Try again on arrival; on a refresh, what is shown stays), never an exception while drawing.
 */
export function asDashboard(d, tasks) {
  asObject(d);
  for (const k of ['server', 'tools', 'counts', 'scan']) asObject(d[k]);
  asObject(d.tools.ffmpeg);
  asObject(d.tools.ffprobe);
  asList(d.tools.encoders);
  asList(d.sessions);
  rowsOf(d.sessions);
  for (const s of d.sessions) if (s.reasons) asList(s.reasons);
  rowsOf(d.tuners);
  for (const t of d.tuners || []) asList(t.viewers);
  rowsOf(d.nextRecordings);
  rowsOf(d.servers);
  asObject(tasks);
  asList(tasks.failed);
  rowsOf(tasks.failed);
  if (tasks.queued != null) asObject(tasks.queued);
  return { d, tasks };
}

/**
 * The Libraries tab's first two answers, checked for every part the tab draws without a guard: each library a row,
 * with its list of folders unless it is on a connected server; each server a row with its address (text) and a list
 * of library rows. A wrong shape is a LoadProblem here, never an exception while drawing.
 */
export function asLibraries(libs, servers) {
  asList(libs).forEach(asObject);
  for (const l of libs) if (!l.serverId) asList(l.paths);
  asList(servers).forEach(asObject);
  for (const s of servers) {
    if (typeof s.url !== 'string') throw new LoadProblem();
    asList(s.libraries).forEach(asObject);
  }
  return { libs, servers };
}

/** The Libraries tab's collections: a list of rows; anything else is a LoadProblem. */
export function asCollections(cols) {
  asList(cols).forEach(asObject);
  return cols;
}

/**
 * The Plugins tab's list, checked for every part the tab draws without a guard: each plugin a row whose `provides`
 * is an object of lists (the live sources and actions rows), whose `settings` is a list (of anything but null: a
 * manifest's odd entries still draw) and whose `config` is an object. A wrong shape is a LoadProblem here, never an
 * exception while drawing.
 */
export function asPlugins(plugins) {
  asList(plugins).forEach(asObject);
  for (const p of plugins) {
    const pr = asObject(p.provides);
    for (const k of ['sources', 'subtitles', 'homeRows', 'metadata', 'routes']) if (pr[k]) asList(pr[k]);
    rowsOf(pr.live);
    rowsOf(p.actions);
    for (const s of asList(p.settings)) if (s == null) throw new LoadProblem();
    asObject(p.config);
  }
  return plugins;
}

/** A live source's entry in /api/live/status (a row whose id is `key`), or null: none, or an answer that isn't one. */
export function sourceStatus(status, key) {
  const list = Array.isArray(status?.sources) ? status.sources : [];
  return list.find((s) => s !== null && typeof s === 'object' && s.id === key) || null;
}

/** A page of the Activity tab: an object with a list of rows; anything else is a LoadProblem. */
export function asActivityPage(page) {
  asObject(page);
  asList(page.entries).forEach(asObject);
  return page;
}

/** The profiles for the Activity filter: the rows of a list; anything else is none, as a failed answer is. */
export function profileChoices(value) {
  return Array.isArray(value) ? value.filter((p) => p !== null && typeof p === 'object') : [];
}

export const WHAT = {
  household: 'the profiles',
  dashboard: 'the dashboard',
  libraries: 'your libraries',
  users: 'the people',
  plugins: 'the plugins',
  live: 'the server settings',
  activity: 'the activity',
  server: 'the server settings',
};

/** Whether a failure is the network's (the request never got an answer): a fetch TypeError with no status. */
export const isNetworkFailure = isNoAnswer;

/** The sentence a tab shows when its load failed. `what` is one of WHAT's values. */
export function loadProblem(err, what) {
  const didntGet = `Atomix didn't get ${what} from the server. Try again in a moment.`;
  if (err instanceof LoadProblem) return didntGet;
  if (isNetworkFailure(err)) return NO_ANSWER_TEXT;
  if (typeof err?.status === 'number') return couldntText(err); // the server's message; "Trying again is safe." after a 5xx
  return didntGet;
}

/** A toast for a read that failed after the tab was up (a filter, a refresh): "Couldn't load <what>. <why>". A LoadProblem, or anything with no status that isn't a no-answer, has no why for people: "Try again in a moment." */
export function loadFailedToast(err, what) {
  return failedToast(`Couldn't load ${what}`, err instanceof LoadProblem || ['bug', 'page'].includes(errorKind(err)) ? 'Try again in a moment.' : err);
}

// ---------------- Focus ----------------
/**
 * Which control of a library's row in Menu gets the focus after Pin, Move up or Move down: the same button again, or
 * the Pin switch when that button is now disabled (first, last or not pinned). `pinnedIdsAfter` is the pinned order
 * once the change has been made.
 */
export function menuFocusAfter(action, pinnedIdsAfter, id) {
  if (action === 'pin') return 'pin';
  const i = pinnedIdsAfter.indexOf(id);
  const disabled = action === 'Move up' ? i <= 0 : i < 0 || i >= pinnedIdsAfter.length - 1;
  return disabled ? 'pin' : action;
}

/** After a row is deleted: the row that takes its place (the next one), else the one before it, else nothing. */
export function focusAfterRemove(ids, removedId) {
  const i = ids.indexOf(removedId);
  if (i < 0) return null;
  const rest = ids.filter((x) => x !== removedId);
  return rest[i] ?? rest[i - 1] ?? null;
}

// ---------------- Accent colour ----------------
/** The accent field: 3 or 6 hex digits, with or without #, in any case → '#rrggbb'; anything else → null. */
export function parseHex(text) {
  const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/.exec(String(text ?? '').trim().toLowerCase());
  if (!m) return null;
  return '#' + (m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1]);
}

// ---------------- Sentences ----------------
export const countNoun = (n, one, many) => (n === 1 ? one : many);

/** A Household row's line: "Main profile · Kids · Kids — up to PG · PIN set · 2 libraries", or "Standard profile". */
export function profileSummary(p) {
  const level = KIDS_LEVELS.find(([age]) => age === p.maxAge)?.[1] || `up to age ${p.maxAge}`;
  return (
    [
      p.isPrimary ? 'Main profile' : null,
      p.kids ? `Kids · ${level}` : null,
      p.hasPin ? 'PIN set' : null,
      p.libraries ? `${p.libraries.length} ${countNoun(p.libraries.length, 'library', 'libraries')}` : null,
    ]
      .filter(Boolean)
      .join(' · ') || 'Standard profile'
  );
}

/** A library card's caption. `gone` is the set of library ids a connected server no longer has. */
export function libraryCaption(lib, gone, ago) {
  const noun = LIBRARY_NOUN[lib.type] || 'items';
  if (!lib.serverId) return `${lib.count} ${noun} · last scanned ${ago(lib.lastScan)}`;
  const isGone = typeof gone?.has === 'function' && gone.has(lib.id);
  return isGone ? `No longer on ${lib.serverName} · ${lib.count} ${noun} kept` : `On ${lib.serverName} · ${lib.count} ${noun} · synced ${ago(lib.lastScan)}`;
}

/** "Synced 2 h ago", "Sign in again", "Can't reach <name>" — one line for a connected server's state. */
export function serverState(s, ago) {
  if (s.status === 'unauthorized') return { text: 'Sign in again', bad: true };
  if (s.status === 'unreachable') return { text: `Can't reach ${s.name}`, bad: true };
  return { text: s.lastSync ? `Synced ${ago(s.lastSync)}` : 'Not synced yet', bad: false };
}

/** A connected server's description: kind · address · its libraries (· via Plex relay). */
export function serverLine(s) {
  const address = s.url.replace(/^https?:\/\//, '');
  const libs = s.libraries.length ? s.libraries.map((l) => l.name).join(', ') : 'no libraries added';
  return `${kindName(s.kind)} · ${address} · ${libs}${s.relay ? ' · via Plex relay (slow)' : ''}`;
}

/** What follows a server's state when some of its libraries have gone: " · No longer on <name>: A, B", or "". */
export function serverGone(s) {
  const gone = s.libraries.filter((l) => l.gone);
  return gone.length ? ` · No longer on ${s.name}: ${gone.map((l) => l.name).join(', ')}` : '';
}

/** The Library scan card's line. */
export function scanLine(scan, ago) {
  return scan.running
    ? `Scanning ${scan.library}: ${scan.phase} (${scan.done}/${scan.total || '?'})`
    : `Idle. Last scan finished ${ago(scan.finishedAt)}${scan.error ? ` with an error: ${scan.error}` : ''}.`;
}

// ---------------- Background tasks ----------------
const TASK_PAUSED = {
  converting: 'Paused while someone watches a video the server is converting.',
  'no-ffmpeg': 'Waiting for ffmpeg. Install it to make previews and find intros.',
  disabled: 'Both are turned off in Server settings.',
};
const TASK_DOING = { previews: 'Making seek-bar previews for', thumb: 'Making a thumbnail for', clip: 'Making a preview clip for', lyrics: 'Reading the lyrics in', subtitles: 'Reading the subtitles in', intros: 'Finding intros in' };

/** What the background jobs are doing right now (or why they aren't). */
export function backgroundNow(t) {
  return t.running ? `${TASK_DOING[t.running.job] || 'Working on'} ${t.running.title}.` : TASK_PAUSED[t.paused] || 'Nothing running right now.';
}

/** What is waiting, as "2 titles waiting for previews, 1 season waiting for an intro check." — or "" when nothing is. */
export function backgroundWaiting(t) {
  const q = t.queued || {};
  const waiting = [
    q.previews ? `${q.previews} ${countNoun(q.previews, 'title', 'titles')} waiting for previews` : null,
    q.intros ? `${q.intros} ${countNoun(q.intros, 'season', 'seasons')} waiting for an intro check` : null,
    q.thumbs ? `${q.thumbs} ${countNoun(q.thumbs, 'extra', 'extras')} waiting for a thumbnail` : null,
    q.clips ? `${q.clips} ${countNoun(q.clips, 'title', 'titles')} waiting for a preview clip` : null,
    q.lyrics ? `${q.lyrics} ${countNoun(q.lyrics, 'song', 'songs')} waiting for a lyrics check` : null,
    q.subtitles ? `${q.subtitles} ${countNoun(q.subtitles, 'title', 'titles')} waiting for a subtitle check` : null,
  ].filter(Boolean);
  return waiting.length ? `${waiting.join(', ')}.` : '';
}

/** The name of a failed job in "(previews)": anything but previews and preview clips is an intro check, as today. */
export function failedJobName(job) {
  const name = typeof job === 'string' ? job : job?.job; // the failed entry, or just its job's name
  return { previews: 'previews', clip: 'preview clip' }[name] || 'intro check';
}

// ---------------- Plugins ----------------
/** The chips on a plugin card: what it provides. Empty when it provides nothing. */
export function providesChips(plugin) {
  const p = plugin.provides || {};
  const routes = p.routes || [];
  return [
    ...(p.sources || []).map((s) => `Source: ${s}`),
    ...(p.subtitles || []).map((s) => `Subtitles: ${s}`),
    ...(p.homeRows || []).map((s) => `Home row: ${s}`),
    ...(p.metadata || []).map((s) => `Metadata: ${s}`),
    ...(routes.length ? [`${routes.length} API ${countNoun(routes.length, 'route', 'routes')}`] : []),
  ];
}

const listOf = (names, count) => names.slice(0, 20).join(', ') + (count > 20 ? ` and ${count - Math.min(20, names.length)} more` : '');

/**
 * A plugin's live source: the last refresh line, and the two folded lists (channels, then radio, without a guide).
 * null when the source isn't set up yet (no refresh and no error), so nothing is drawn.
 * unmatched / radio are null, or { summary, text }.
 */
export function liveSourceText(st, ago) {
  if (!st?.lastRefresh && !st?.error) return null;
  const line = st.lastRefresh ? `Last refresh: ${ago(st.lastRefresh)}${st.summary ? ` · ${st.summary}` : ''}` : 'Not refreshed yet';
  const unmatched = Array.isArray(st.unmatched) ? st.unmatched : []; // lists that aren't lists are left out
  const radioCount = st.unmatchedRadio?.count || 0;
  const radioNames = Array.isArray(st.unmatchedRadio?.names) ? st.unmatchedRadio.names : [];
  return {
    line,
    unmatched: unmatched.length ? { summary: `Channels without guide (${unmatched.length})`, text: listOf(unmatched, unmatched.length) } : null,
    radio: radioCount ? { summary: `Radio without guide (${radioCount})`, text: listOf(radioNames, radioCount) } : null,
  };
}

// ---------------- Server ----------------
/** A cast device's small line: "Chromecast · Chromecast Ultra · In use". */
export function castDeviceLine(d) {
  return [d.kind === 'chromecast' ? 'Chromecast' : 'DLNA TV', d.model, d.id.startsWith('manual:') ? 'Added by address' : d.id.startsWith('env:') ? 'From ATOMIX_CAST_DEVICES' : null, d.busy ? 'In use' : null].filter(Boolean).join(' · ');
}

/** An option of Hardware acceleration: [id, label], with "(not detected)" when ffmpeg lacks its encoder. */
export function hwLabel(id, label, enc, encoders) {
  return [id, `${label}${enc && !encoders.includes(enc) ? ' (not detected)' : ''}`];
}

/** The Server tab's encoders (dashboard → tools → encoders): a list, else a LoadProblem. */
export function serverEncoders(dash) {
  return asList(asObject(asObject(dash).tools).encoders);
}

/** The household's web apps (Server → Home screen): a list of rows, else a LoadProblem. */
export function asWebApps(apps) {
  asList(apps).forEach(asObject);
  return apps;
}

/**
 * What the Casting devices list draws for an answer (or `{ error }` from a failed request): `{ error }`, `{ off }`, or
 * `{ devices }`; null for an answer it can't draw (the list is left empty, as today's exception left it).
 */
export function castAnswer(r) {
  if (r === null || typeof r !== 'object' || Array.isArray(r)) return null;
  if (r.error) return { error: r.error };
  if (!r.enabled) return { off: true };
  if (!Array.isArray(r.devices) || !r.devices.every((d) => d !== null && typeof d === 'object' && typeof d.id === 'string')) return null;
  return { devices: r.devices };
}

// The Server form's choices: [value, text]; HW_ACCEL also names the encoder each needs (for "(not detected)").
export const RATING_COUNTRIES = [
  ['NZ', 'New Zealand'],
  ['AU', 'Australia'],
  ['GB', 'United Kingdom'],
  ['IE', 'Ireland'],
  ['US', 'United States'],
  ['CA', 'Canada'],
];
export const HW_ACCEL = [
  ['none', 'None — CPU (libx264)', undefined],
  ['nvenc', 'NVIDIA NVENC', 'h264_nvenc'],
  ['qsv', 'Intel Quick Sync', 'h264_qsv'],
  ['vaapi', 'VAAPI (Linux Intel/AMD)', 'h264_vaapi'],
  ['amf', 'AMD AMF (Windows)', 'h264_amf'],
  ['videotoolbox', 'Apple VideoToolbox', 'h264_videotoolbox'],
];
export const PRESETS = ['ultrafast', 'superfast', 'veryfast', 'faster', 'fast', 'medium'].map((p) => [p, p]);
export const SOFTWARE_HEIGHTS = [[720, '720p'], [1080, '1080p'], [1440, '1440p'], [2160, '2160p (4K)']];
export const PICKER_IDLE = [
  ['15', '15 minutes'],
  ['30', '30 minutes'],
  ['60', '1 hour'],
  ['240', '4 hours'],
  ['0', 'Never'],
];
export const QUALITIES = [
  ['original', 'Original'],
  ['1080', '1080p'],
  ['720', '720p'],
  ['480', '480p'],
];
export const DOWNLOAD_QUALITIES = [['480', '480p (smallest)'], ['720', '720p'], ['1080', '1080p (largest)']];

// What an input holds once given x (h() gives nothing for null or false; a text input drops line breaks).
const fieldText = (x) => (x == null || x === false ? '' : String(x).replace(/[\r\n]/g, ''));
// A number input keeps only a number's text.
const numberText = (x) => {
  const t = fieldText(x);
  return /^-?(\d+(\.\d+)?|\.\d+)([eE][-+]?\d+)?$/.test(t) ? t : '';
};
// A select shows the option whose value matches, else its first option.
const choiceText = (options, x) => (options.some(([v]) => String(v) === String(x)) ? String(x) : options.length ? String(options[0][0]) : '');

/**
 * The Server form's values as its fields first hold them, from the saved settings (`themeIds`: the themes' ids, the
 * Default theme's options): text as text, numbers and choices as text, switches as true/false. serverPayload() of an
 * untouched form's values is what today's page sends.
 */
export function serverValues(s, themeIds) {
  const themes = themeIds.map((id) => [id, id]);
  return {
    serverName: fieldText(s.serverName),
    loginMessage: fieldText(s.loginMessage),
    defaultTheme: choiceText(themes, s.defaultTheme),
    scanIntervalMinutes: numberText(s.scanIntervalMinutes),
    remoteSyncHours: numberText(s.remoteSyncHours ?? 6),
    thumbCacheMB: numberText(s.thumbCacheMB ?? 2048),
    tmdbApiKey: fieldText(s.tmdbApiKey),
    metadataLanguage: fieldText(s.metadataLanguage),
    ratingCountry: choiceText(RATING_COUNTRIES, s.ratingCountry),
    transcodingEnabled: Boolean(s.transcodingEnabled),
    hwAccel: choiceText(HW_ACCEL, s.hwAccel),
    x264Preset: choiceText(PRESETS, s.x264Preset),
    maxTranscodes: numberText(s.maxTranscodes),
    maxSoftwareHeight: choiceText(SOFTWARE_HEIGHTS, String(s.maxSoftwareHeight || 1080)),
    defaultQuality: choiceText(QUALITIES, s.defaultQuality),
    pickerIdleMinutes: choiceText(PICKER_IDLE, String(s.pickerIdleMinutes ?? 30)),
    podcastCheckHours: numberText(s.podcastCheckHours ?? 6),
    vaapiDevice: fieldText(s.vaapiDevice),
    previewsEnabled: Boolean(s.previewsEnabled),
    cardClips: s.cardClips !== false,
    introDetection: Boolean(s.introDetection),
    communityTimestamps: s.communityTimestamps !== false,
    onlineTrailers: s.onlineTrailers !== false,
    onlineLyrics: s.onlineLyrics !== false,
    quickConnect: s.quickConnect !== false,
    downloadsEnabled: s.downloadsEnabled !== false,
    downloadsDir: fieldText(s.downloadsDir || ''),
    downloadsCacheGb: numberText(s.downloadsCacheGb ?? 50),
    downloadQuality: choiceText(DOWNLOAD_QUALITIES, String(s.downloadQuality || '720')),
    downloadOfflineDays: numberText(s.downloadOfflineDays ?? 30),
    downloadDeviceGb: numberText(s.downloadDeviceGb ?? 20),
    castEnabled: s.castEnabled !== false,
    castBaseUrl: fieldText(s.castBaseUrl || ''),
    lastfmApiKey: fieldText(s.lastfmApiKey || ''),
    lastfmSecret: fieldText(s.lastfmSecret || ''),
  };
}

/** The Server form's save object, from the fields' plain values (numbers and choices as text, switches as booleans). */
export function serverPayload(v) {
  return {
    serverName: v.serverName.trim() || 'Atomix',
    loginMessage: v.loginMessage.trim(),
    defaultTheme: v.defaultTheme,
    scanIntervalMinutes: Number(v.scanIntervalMinutes),
    remoteSyncHours: Number(v.remoteSyncHours),
    thumbCacheMB: Number(v.thumbCacheMB),
    tmdbApiKey: v.tmdbApiKey.trim(),
    metadataLanguage: v.metadataLanguage.trim() || 'en-US',
    ratingCountry: v.ratingCountry,
    transcodingEnabled: v.transcodingEnabled,
    hwAccel: v.hwAccel,
    x264Preset: v.x264Preset,
    maxTranscodes: Number(v.maxTranscodes),
    maxSoftwareHeight: Number(v.maxSoftwareHeight),
    defaultQuality: v.defaultQuality,
    pickerIdleMinutes: Number(v.pickerIdleMinutes),
    podcastCheckHours: Number(v.podcastCheckHours),
    vaapiDevice: v.vaapiDevice.trim(),
    previewsEnabled: v.previewsEnabled,
    cardClips: v.cardClips,
    introDetection: v.introDetection,
    communityTimestamps: v.communityTimestamps,
    onlineTrailers: v.onlineTrailers,
    onlineLyrics: v.onlineLyrics,
    quickConnect: v.quickConnect,
    downloadsEnabled: v.downloadsEnabled,
    downloadsDir: v.downloadsDir.trim(),
    downloadsCacheGb: Number(v.downloadsCacheGb),
    downloadQuality: v.downloadQuality,
    downloadOfflineDays: Number(v.downloadOfflineDays),
    downloadDeviceGb: Number(v.downloadDeviceGb),
    castEnabled: v.castEnabled,
    castBaseUrl: v.castBaseUrl.trim(),
    lastfmApiKey: v.lastfmApiKey.trim(),
    lastfmSecret: v.lastfmSecret.trim(),
  };
}

/**
 * The Server form's fields, in the order the page draws them: [section, keys]. The rail's order, so is a save's first
 * problem.
 */
export const SERVER_FIELDS = [
  ['general', ['serverName', 'loginMessage', 'defaultTheme', 'pickerIdleMinutes']],
  ['metadata', ['tmdbApiKey', 'metadataLanguage', 'ratingCountry']],
  ['playback', ['transcodingEnabled', 'hwAccel', 'x264Preset', 'maxTranscodes', 'maxSoftwareHeight', 'defaultQuality', 'vaapiDevice']],
  ['casting', ['castEnabled', 'castBaseUrl']],
  ['tasks', ['scanIntervalMinutes', 'remoteSyncHours', 'podcastCheckHours', 'thumbCacheMB', 'previewsEnabled', 'cardClips', 'introDetection', 'communityTimestamps']],
  ['extras', ['onlineTrailers', 'onlineLyrics', 'lastfmApiKey', 'lastfmSecret']],
  ['signin', ['quickConnect']],
  ['downloads', ['downloadsEnabled', 'downloadsDir', 'downloadsCacheGb', 'downloadQuality', 'downloadOfflineDays', 'downloadDeviceGb']],
];
/** Its number fields: whole numbers from min to max (the inputs' own attributes). */
export const NUMBER_FIELDS = {
  maxTranscodes: { min: 1, max: 32 },
  scanIntervalMinutes: { min: 0, max: 10080 },
  remoteSyncHours: { min: 0, max: 168 },
  podcastCheckHours: { min: 0, max: 168 },
  thumbCacheMB: { min: 100, max: 100000 },
  downloadsCacheGb: { min: 1, max: 2000 },
  downloadOfflineDays: { min: 7, max: 90 },
  downloadDeviceGb: { min: 1, max: 500 },
};
const FIELD_SECTION = Object.fromEntries(SERVER_FIELDS.flatMap(([id, keys]) => keys.map((k) => [k, id])));
/** The section a Server field is in; null for one that isn't the form's. */
export const serverSection = (key) => FIELD_SECTION[key] ?? null;

/**
 * The first field a save of these values is refused for, or null: a number its input would refuse (an empty one is sent
 * as 0, as today), or one that holds no number at all (`unread(key)`). No other field has a rule.
 */
export function serverProblem(values, unread = () => false) {
  const refused = (key) => {
    const limits = NUMBER_FIELDS[key];
    if (!limits) return false;
    if (unread(key)) return true;
    if (values[key] === '') return false;
    const n = Number(values[key]);
    return !Number.isInteger(n) || n < limits.min || n > limits.max;
  };
  return SERVER_FIELDS.flatMap(([, keys]) => keys).find(refused) ?? null;
}

/**
 * The save bar's sentence for the store's changes ([{ key, section }]); "" for none. Past three sections, two and how
 * many more.
 */
export function saveBarText(changes) {
  const names = SECTIONS.server.filter((s) => changes.some((c) => c.section === s.id)).map((s) => s.name);
  if (!names.length) return '';
  const shown = names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} more`] : names;
  const list = shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}` : shown[0];
  return `You changed ${changes.length} ${countNoun(changes.length, 'setting', 'settings')} in ${list}.`;
}

/**
 * The longest sentence the save bar can say (three sections at most are named), every field of them changed: its room
 * is kept.
 */
export const SAVE_BAR_LONGEST = (() => {
  const all = SERVER_FIELDS.map(([section, keys]) => keys.map((key) => ({ key, section })));
  const said = [saveBarText(all.flat())];
  for (let i = 0; i < all.length; i++) for (let j = 0; j < i; j++) for (let k = 0; k < j; k++) said.push(saveBarText([...all[k], ...all[j], ...all[i]]));
  return said.reduce((x, y) => (y.length > x.length ? y : x));
})();

/** What leaving the Server tab asks while `n` changes are unsaved. */
export const leaveQuestion = (n) => ({ title: `Discard ${n} unsaved ${countNoun(n, 'change', 'changes')}?`, confirm: 'Discard changes', cancel: 'Keep editing' });

// ---------------- Live TV ----------------
/** An emptied (or non-numeric) minutes field isn't 0 minutes: it is refused, and its field takes the focus. */
export function liveFormProblem({ pre, post }) {
  const bad = (x) => String(x).trim() === '' || !Number.isFinite(Number(x));
  if (bad(pre)) return { message: 'Start early and End late need a number of minutes', field: 'pre' };
  if (bad(post)) return { message: 'Start early and End late need a number of minutes', field: 'post' };
  return null;
}

/** The field a server's refusal is about: the minutes (the first of them), unless it speaks of something else, the folder. */
export function liveErrorField(message) {
  return /minute|early|late/i.test(message) ? 'pre' : 'dir';
}

/** The Live TV form's save object, from the fields' text. */
export function livePayload({ dir, pre, post }) {
  return { recordingsDir: dir.trim(), recordPre: Number(pre), recordPost: Number(post) };
}
