// Made-up Settings data for the Settings checks (compare.mjs with SETTINGS=1, settings-fn.mjs): every request the
// Settings tabs make is answered here with fixed, invented values (no real server names, addresses, paths, keys or
// tokens), so pictures of the tabs are the same on every run and nothing on the dev server is changed. Only the
// signed-in person's own requests reach the server: /api/me, /api/status and /api/profiles/<id>/select (and anything
// this file doesn't know, such as /api/themes). Writes (PUT/POST/PATCH/DELETE) to the addresses below are answered
// 200 with a plausible body and kept in `sent`. Times are counted from FIXED_NOW; use the page with that clock fixed
// (page.clock.setFixedTime(FIXED_NOW)) and with serviceWorkers: 'block' (the app's service worker would answer past
// page.route). routeSettings is async: `const { sent } = await routeSettings(page, variant)` before the page loads.
// The made-up /api/libraries also feeds the menus (the nav lists all seven libraries, for every person: no per-person
// filtering here). Never runs against the live server (:8787).

import { SECTIONS } from '../public/js/settings-rules.js';

export const BASE = process.env.BASE;

/** Stop (exit 2) when BASE is unset or is the live server. */
export function guardBase() {
  if (!BASE || /:8787/.test(BASE)) {
    console.log('Set BASE to the dev Atomix (for example http://localhost:8800). This check changes the profile, so it will not run against the default or the live server on port 8787.');
    process.exit(2);
  }
}

/** The clock every Settings check runs at (24 Nov 2026, 8 pm local time). */
export const FIXED_NOW = new Date('2026-11-24T20:00:00').getTime();

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const ago = (ms) => FIXED_NOW - ms;

/**
 * The pages compare.mjs captures. Profile and Server: the bare tab (a phone's section list; a desktop's first section)
 * and each section at its own address (`sectionPages`). The other tabs: one page each. `who` is admin (dallas), viewer
 * (guest) or kids (guest's Kids profile, from item-users.mjs). `variant` is passed to routeSettings. The `-alt` pages
 * (and viewer-profile's) show the other state of the cards that have two: an idle dashboard, the HTTPS card busy with a
 * sentence, no cast devices, and the Profile cards with nothing in them.
 */
const sectionPages = (name, tab, rest, only = SECTIONS[tab].map((s) => s.id)) => only.map((id) => ({ name: `${name}-${id}`, path: `#/settings/${tab}/${id}`, ...rest }));
export const SETTINGS_PAGES = [
  { name: 'admin-profile', who: 'admin', path: '#/settings/profile' },
  ...sectionPages('admin-profile', 'profile', { who: 'admin' }),
  { name: 'admin-household', who: 'admin', path: '#/settings/profiles' },
  { name: 'admin-dashboard', who: 'admin', path: '#/settings/dashboard' },
  { name: 'admin-libraries', who: 'admin', path: '#/settings/libraries' },
  { name: 'admin-users', who: 'admin', path: '#/settings/users' },
  { name: 'admin-plugins', who: 'admin', path: '#/settings/plugins' },
  { name: 'admin-live', who: 'admin', path: '#/settings/live' },
  { name: 'admin-activity', who: 'admin', path: '#/settings/activity' },
  { name: 'admin-server', who: 'admin', path: '#/settings/server' },
  ...sectionPages('admin-server', 'server', { who: 'admin' }),
  { name: 'viewer-profile', who: 'viewer', path: '#/settings/profile', variant: { alt: true } },
  ...sectionPages('viewer-profile', 'profile', { who: 'viewer', variant: { alt: true } }),
  { name: 'viewer-household', who: 'viewer', path: '#/settings/profiles' },
  { name: 'kids-profile', who: 'kids', path: '#/settings/profile' },
  ...sectionPages('kids-profile', 'profile', { who: 'kids' }),
  { name: 'admin-libraries-none', who: 'admin', path: '#/settings/libraries', variant: { noLibraries: true } },
  { name: 'admin-plugins-none', who: 'admin', path: '#/settings/plugins', variant: { noPlugins: true } },
  { name: 'admin-server-castoff', who: 'admin', path: '#/settings/server/casting', variant: { castOff: true } },
  { name: 'admin-dashboard-alt', who: 'admin', path: '#/settings/dashboard', variant: { alt: true } },
  ...sectionPages('admin-server-alt', 'server', { who: 'admin', variant: { alt: true } }, ['https', 'casting']),
];

// ---------------- The made-up household ----------------

const LIBRARIES = [
  { id: 1, name: 'Films', type: 'movies', paths: ['D:\\Media\\Films', 'E:\\Films archive'], lastScan: ago(2 * HOUR), count: 412, serverId: null, serverName: null, remoteId: null, options: { previews: true }, recordings: false },
  { id: 2, name: 'TV', type: 'tv', paths: ['D:\\Media\\TV'], lastScan: ago(26 * HOUR), count: 37, serverId: null, serverName: null, remoteId: null, options: { previews: true }, recordings: false },
  { id: 3, name: 'Music', type: 'music', paths: ['D:\\Media\\Music'], lastScan: ago(15 * MIN), count: 128, serverId: null, serverName: null, remoteId: null, options: { previews: false }, recordings: false },
  { id: 4, name: 'Comics', type: 'comics', paths: ['D:\\Media\\Comics'], lastScan: ago(40), count: 1, serverId: null, serverName: null, remoteId: null, options: { previews: false }, recordings: false },
  { id: 5, name: 'Lake house films', type: 'movies', paths: [], lastScan: ago(3 * HOUR), count: 86, serverId: 9401, serverName: 'Lake house', remoteId: 'lh-films', options: {}, recordings: false },
  { id: 6, name: 'Lake house shows', type: 'tv', paths: [], lastScan: ago(4 * DAY), count: 12, serverId: 9401, serverName: 'Lake house', remoteId: 'lh-shows', options: {}, recordings: false },
  { id: 7, name: 'Cabin music', type: 'music', paths: [], lastScan: null, count: 0, serverId: 9404, serverName: 'Cabin', remoteId: 'cabin-music', options: {}, recordings: false },
];

// ok, unauthorized, unreachable, and a Plex server through the relay that hasn't synced yet.
const SERVERS = [
  { id: 9401, name: 'Lake house', kind: 'jellyfin', url: 'https://jellyfin.lakehouse.example:8920', username: 'sam', status: 'ok', lastSync: ago(2 * HOUR), relay: false, libraries: [{ id: 5, name: 'Lake house films', remoteId: 'lh-films', type: 'movies' }, { id: 6, name: 'Lake house shows', remoteId: 'lh-shows', type: 'tv', gone: true }] },
  { id: 9402, name: 'Studio', kind: 'emby', url: 'http://10.0.0.60:8096', username: 'sam', status: 'unauthorized', lastSync: ago(3 * DAY), relay: false, libraries: [] },
  { id: 9403, name: 'Garage', kind: 'atomix', url: 'http://10.0.0.70:8790', username: 'sam', status: 'unreachable', lastSync: ago(6 * DAY), relay: false, libraries: [] },
  { id: 9404, name: 'Cabin', kind: 'plex', url: 'https://10-0-0-80.made-up.plex.direct:32400', username: null, status: 'ok', lastSync: null, relay: true, libraries: [{ id: 7, name: 'Cabin music', remoteId: 'cabin-music', type: 'music' }] },
];

// Hand-made, from TMDB, and from TMDB but hidden.
const COLLECTIONS = [
  { id: 9501, name: 'Rainy Sunday films', overview: 'Something for a wet afternoon.', owned: 6, total: 6, manual: true, hidden: false },
  { id: 9502, name: 'The Long Road Collection', overview: '', owned: 2, total: 3, manual: false, hidden: false },
  { id: 9503, name: 'Harbour Lights Saga', overview: '', owned: 1, total: 4, manual: false, hidden: true },
];

/** The signed-in person (from the server: the "You" chip and the "no Delete on yourself" rule need their ids). */
async function whoAmI(page, origin) {
  const r = await page.context().request.get(`${origin}/api/status`);
  const s = await r.json();
  return { user: s.user || { id: 1, username: 'admin', displayName: 'admin' }, profile: s.profile || { id: 1, name: 'admin', avatar: 'teal', isPrimary: true } };
}

const users = (me) => [
  { id: me.user.id, username: me.user.username, displayName: me.user.displayName, role: 'admin', canDownload: true, libraryAccess: null, createdAt: ago(300 * DAY), lastLogin: ago(10 * MIN) },
  { id: 9201, username: 'sam', displayName: 'Sam', role: 'user', canDownload: true, libraryAccess: [1, 2], createdAt: ago(200 * DAY), lastLogin: ago(3 * HOUR) },
  { id: 9202, username: 'rowan', displayName: 'Rowan', role: 'user', canDownload: false, libraryAccess: [2], createdAt: ago(100 * DAY), lastLogin: ago(9 * DAY) },
  { id: 9203, username: 'nana', displayName: 'Nana', role: 'user', canDownload: false, libraryAccess: null, createdAt: ago(20 * DAY), lastLogin: null },
  { id: 9204, username: 'jo', displayName: 'Jo', role: 'admin', canDownload: true, libraryAccess: null, createdAt: ago(250 * DAY), lastLogin: ago(40 * MIN) },
];

const profile = (p) => ({ avatar: 'slate', kids: false, maxAge: null, allowUnrated: false, libraries: null, hasPin: false, pinStamp: null, isPrimary: false, prefs: {}, ...p });
// Main (the signed-in one), Kids at a level on the list and one between levels, a PIN, limited libraries, and none.
const profiles = (me) => [
  profile({ id: me.profile.id, name: me.profile.name, avatar: me.profile.avatar || 'teal', isPrimary: true }),
  profile({ id: 9101, name: 'Kids', avatar: 'gold', kids: true, maxAge: 10 }),
  profile({ id: 9102, name: 'Little one', avatar: 'lime', kids: true, maxAge: 7, allowUnrated: true, libraries: [1] }),
  profile({ id: 9103, name: 'Rowan', avatar: 'violet', hasPin: true, pinStamp: 'made-up-pin', libraries: [1, 2] }),
  profile({ id: 9104, name: 'Guests', avatar: 'rose', libraries: [] }),
];

const LIVE_STATUS = {
  enabled: true,
  sources: [
    {
      id: 'attic-tv/playlist', name: 'Attic TV', channels: 42, lastOk: ago(40 * MIN), lastRefresh: ago(40 * MIN), summary: '42 channels in 3 groups · guide for 17', error: null,
      warning: '“Film Four” has no picture in the playlist.',
      unmatched: ['Attic One', 'Attic Two', 'Attic News', 'Attic Sport', 'Film Four', 'Cartoon Corner', 'Quiz Channel', 'Garden TV', 'Kitchen TV', 'Coast TV', 'Hill TV', 'Lake TV', 'River TV', 'Valley TV', 'Bay TV', 'Island TV', 'Harbour TV', 'Market TV', 'Studio TV', 'Late TV', 'Early TV', 'Weather Now', 'Traffic Now', 'Shop TV', 'Music Box'],
      unmatchedRadio: { count: 23, names: ['Attic FM', 'Coast FM', 'Hill FM', 'Lake FM', 'River FM', 'Valley FM', 'Bay FM', 'Island FM', 'Harbour FM', 'Market FM', 'Studio FM', 'Late FM', 'Early FM', 'Talk FM', 'Jazz FM', 'Folk FM', 'Kids FM', 'News FM', 'Sport FM', 'Calm FM'] },
      groups: ['News', 'Sport', 'Kids'],
    },
    { id: 'attic-tv/radio', name: 'Attic radio', channels: 0, lastOk: null, lastRefresh: null, summary: null, error: 'The guide address answered 404 (not found).', warning: null, unmatched: [], unmatchedRadio: { count: 0, names: [] }, groups: [] },
  ],
};

// Every kind of plugin setting; on with a status, actions and a live source; off; one that failed to load.
const PLUGINS = [
  {
    id: 'attic-tv', name: 'Attic TV', version: '2.1.0', description: 'Live TV from a made-up playlist and guide, for the Settings checks.', author: 'Sam', homepage: null,
    enabled: true, loaded: true, error: null, status: 'Last refresh found 42 channels.',
    settings: [
      { key: 'playlist', label: 'Playlist address', type: 'text', default: '', help: 'An address or a file on this server.' },
      { key: 'token', label: 'Provider token', type: 'password', default: '' },
      { key: 'startNumber', label: 'Start numbering at', type: 'number', default: 1 },
      { key: 'refresh', label: 'Refresh every', type: 'select', default: '6', options: [{ value: '1', label: 'Hour' }, { value: '6', label: '6 hours' }, { value: '24', label: 'Day' }] },
      { key: 'numbering', label: 'Channel numbers', type: 'select', default: 'playlist', options: ['playlist', 'order'] },
      { key: 'skip', label: 'Channels to leave out (one per line)', type: 'textarea', default: '' },
      { key: 'radio', label: 'Include radio stations', type: 'boolean', default: true },
    ],
    actions: [{ id: 'tidy', label: 'Tidy the logo cache', available: true }, { id: 'rebuild', label: 'Rebuild the guide', available: false }],
    config: { playlist: 'D:\\Media\\Live\\attic.m3u', token: 'made-up-token-0000', startNumber: 1, refresh: '6', numbering: 'order', skip: 'Shop TV\nTraffic Now', radio: true },
    provides: { sources: [], live: [{ key: 'attic-tv/playlist', name: 'Attic TV' }, { key: 'attic-tv/radio', name: 'Attic radio' }], subtitles: [], homeRows: [], metadata: [], routes: [] },
  },
  {
    id: 'night-sky', name: 'Night Sky Subtitles', version: '0.4.0', description: 'Finds subtitles and ratings from a made-up service.', author: 'Rowan', homepage: null,
    enabled: false, loaded: false, error: null, status: null,
    settings: [{ key: 'apiKey', label: 'API key', type: 'password', default: '', help: 'From your Night Sky account page.' }, { key: 'hearing', label: 'Prefer subtitles for the hard of hearing', type: 'boolean', default: false }],
    actions: [],
    config: { apiKey: '', hearing: false },
    provides: { sources: [], live: [], subtitles: ['Night Sky'], homeRows: [], metadata: ['Night Sky ratings'], routes: [] },
  },
  {
    id: 'harbour-rows', name: 'Harbour Home rows', version: '1.2.0', description: 'Adds Harbour picks and On this day to Home, and a small archive to browse.', author: null, homepage: null,
    enabled: true, loaded: true, error: null, status: null,
    settings: [],
    actions: [],
    config: {},
    provides: { sources: ['Harbour Archive'], live: [], subtitles: [], homeRows: ['Harbour picks', 'On this day'], metadata: [], routes: [{ method: 'GET', path: '/picks' }] },
  },
  {
    id: 'broken-feed', name: 'Broken Feed', version: '1.0.0', description: 'A plugin that is missing its main file.', author: 'Jo', homepage: null,
    enabled: true, loaded: false, error: 'index.js is missing from the plugin folder.', status: null,
    settings: [],
    actions: [],
    config: {},
    provides: { sources: [], live: [], subtitles: [], homeRows: [], metadata: [], routes: [] },
  },
];

const settings = (v) => ({
  serverName: 'Attic server',
  jellyfinServerId: '00000000made0up00000000000000000',
  defaultTheme: 'orbit',
  tmdbApiKey: 'made-up-tmdb-key-0000',
  metadataLanguage: 'en-NZ',
  ratingCountry: 'NZ',
  scanIntervalMinutes: 120,
  transcodingEnabled: true,
  hwAccel: 'nvenc',
  vaapiDevice: '/dev/dri/renderD128',
  x264Preset: 'veryfast',
  maxSoftwareHeight: 1080,
  maxTranscodes: 2,
  defaultQuality: 'original',
  previewsEnabled: true,
  cardClips: false,
  introDetection: true,
  communityTimestamps: true,
  loginMessage: 'Welcome home. Ask Sam for an account.',
  thumbCacheMB: 4096,
  remoteSyncHours: 12,
  castEnabled: !v.castOff,
  castBaseUrl: v.castOff ? 'http://10.0.0.20:8080' : '',
  plexClientId: null,
  onlineTrailers: true,
  onlineLyrics: false,
  pickerIdleMinutes: 60,
  recordingsDir: '',
  recordingsDirDefault: 'D:\\Atomix\\recordings',
  lastfmApiKey: 'made-up-lastfm-key-0000',
  lastfmSecret: 'made-up-lastfm-secret-0000',
  quickConnect: true,
  recordPre: 2,
  recordPost: 5,
  downloadsEnabled: true,
  downloadsDir: 'E:\\Atomix downloads',
  downloadsCacheGb: 80,
  downloadQuality: '720',
  archiveToolPath: 'C:\\Program Files\\7-Zip\\7z.exe',
  downloadOfflineDays: 30,
  downloadDeviceGb: 16,
  podcastCheckHours: 4,
  metadataProvidersSeen: ['nfo', 'tmdb'],
  httpsMode: v.castOff ? 'off' : v.alt ? 'own' : 'tailscale',
  httpsPort: v.alt ? 9443 : 8443,
  requestUrl: 'http://10.0.0.20:5055',
});

// Two sessions (one converting), tuners, downloads, recordings, a running scan, ffmpeg found; or (alt) all quiet:
// the last scan ended with an error and a warning, ffmpeg missing, 7-Zip found, no TMDB key.
const dashboard = (v) => {
  const ffmpeg = v.alt ? { available: false, version: null, path: 'ffmpeg' } : { available: true, version: '7.1-made-up', path: 'C:\\Tools\\ffmpeg\\bin\\ffmpeg.exe' };
  return {
    server: { version: '0.27.0', node: 'v26.5.0', platform: 'Linux 6.8.0 (x64)', uptime: 273615, dataDir: 'D:\\Atomix\\data', memoryMb: 182, cpus: 8 },
    tools: {
      ffmpeg,
      ffprobe: v.alt ? { available: false, version: null, path: 'ffprobe' } : { ...ffmpeg, path: 'C:\\Tools\\ffmpeg\\bin\\ffprobe.exe' },
      encoders: v.alt ? [] : ['libx264', 'h264_nvenc', 'h264_qsv'],
      filters: {},
      archive: v.alt ? { available: true, kind: '7z', path: 'C:\\Program Files\\7-Zip\\7z.exe', version: '24.08' } : { available: false, kind: null, path: null, version: null },
      webp: true,
    },
    counts: v.alt ? { movies: 0, shows: 0, episodes: 0, artists: 0, albums: 0, tracks: 0, users: 1 } : { movies: 412, shows: 37, episodes: 1290, artists: 44, albums: 128, tracks: 1544, users: 5 },
    sessions: v.alt ? [] : [
      { id: 'made-up-1', user: 'Sam', clientIp: '10.0.0.31', itemId: 900001, title: 'The Long Road', mode: 'transcode', quality: '720', reasons: ['HEVC video', 'DTS audio'], position: 2712, paused: false },
      { id: 'made-up-2', user: 'Rowan', clientIp: '10.0.0.44', itemId: 900010, title: 'Harbour Lights · S2 · E4', mode: 'direct', quality: 'original', reasons: [], position: 845, paused: true },
    ],
    downloadsPreparing: v.alt ? 0 : 2,
    tuners: v.alt ? [] : [{ channel: 'Attic News', viewers: ['Sam'], recording: null }, { channel: 'Attic Sport', viewers: [], recording: 'Weekend Football' }],
    nextRecordings: v.alt ? [] : [{ title: 'Quiz Night', channel: 'Attic One', start: FIXED_NOW + 90 * MIN }, { title: 'Garden Rescue', channel: 'Attic Two', start: FIXED_NOW + DAY }],
    scan: v.alt
      ? { running: false, library: 'TV', phase: 'idle', done: 37, total: 37, added: 0, removed: 0, startedAt: ago(5 * HOUR + 4 * MIN), finishedAt: ago(5 * HOUR), error: 'D:\\Media\\TV\\Old Show could not be read', warning: 'D:\\Media\\Comics is missing', libraryId: 2 }
      : { running: true, library: 'Films', phase: 'reading media info', done: 118, total: 412, added: 3, removed: 0, startedAt: ago(4 * MIN), finishedAt: ago(2 * HOUR), error: null, warning: null, libraryId: 1 },
    tmdbConfigured: !v.alt,
    servers: v.alt ? [] : SERVERS.map((s) => ({ id: s.id, name: s.name, kind: s.kind, status: s.status, lastSync: s.lastSync })),
  };
};

// Something running, every queue, and three failures; or (alt) waiting for ffmpeg.
const tasks = (v) =>
  v.alt
    ? { running: null, paused: 'no-ffmpeg', queued: { previews: 0, intros: 0, thumbs: 0, clips: 0, lyrics: 0, subtitles: 0, loudness: 0 }, failed: [] }
    : {
        running: { job: 'previews', title: 'The Long Road' },
        paused: null,
        queued: { previews: 3, intros: 1, thumbs: 2, clips: 1, lyrics: 12, subtitles: 1, loudness: 0 },
        failed: [{ title: 'Harbour Lights S1 E2', job: 'intros', error: 'No audio track' }, { title: 'Night Garden', job: 'previews', error: null }, { title: 'Market Day', job: 'clip', error: 'ffmpeg stopped early' }],
      };

// Tailscale, listening; (alt) Atomix's own certificate, still starting, with a sentence and a command to run; (castOff) off.
const https = (v) =>
  v.castOff
    ? { mode: 'off', port: 8443, listening: false, secureUrl: null, sentence: null, command: null, name: null, portFixed: false, busy: false, own: null }
    : v.alt
    ? { mode: 'own', port: 9443, listening: false, secureUrl: null, sentence: 'Windows needs a one-time command, run as an administrator, before Atomix can use port 9443.', command: 'netsh http add urlacl url=https://+:9443/ user=Everyone', name: null, portFixed: true, busy: true, own: { caDownload: '/tls/atomix-home-ca.crt', profileDownload: '/tls/atomix-home-ca.mobileconfig' } }
    : { mode: 'tailscale', port: 8443, listening: true, secureUrl: 'https://attic.made-up.ts.net:8443', sentence: null, command: null, name: 'attic', portFixed: false, busy: false, own: null };

// Found, added by address, from ATOMIX_CAST_DEVICES, and one in use; none (alt); casting off.
const castDevices = (v) => {
  if (v.castOff) return { enabled: false, baseUrl: 'http://10.0.0.20:8080', reachable: true, devices: [] };
  return {
    enabled: true,
    baseUrl: 'http://10.0.0.20:8080',
    reachable: true,
    devices: v.alt ? [] : [
      { id: 'cc:made-up-1', name: 'Lounge TV', kind: 'chromecast', model: 'Chromecast with Google TV', busy: false },
      { id: 'manual:10.0.0.41', name: 'Bedroom TV', kind: 'dlna', model: 'Bravia KD-55', busy: false },
      { id: 'env:attic-projector', name: 'Attic projector', kind: 'dlna', model: null, busy: false },
      { id: 'cc:made-up-2', name: 'Kitchen screen', kind: 'chromecast', model: 'Nest Hub', busy: true },
    ],
  };
};

const webApps = (v) => (v.alt ? [] : [{ id: 9601, name: 'Router', url: 'http://10.0.0.1', kids: false, image: null }, { id: 9602, name: 'Homework help', url: 'https://homework.example.org', kids: true, image: '/made-up/homework.png' }]);

const adminStats = (me) => [
  { profileId: me.profile.id, name: me.profile.name, kids: false, week: 6, month: 21, year: 240 },
  { profileId: 9101, name: 'Kids', kids: true, week: 1, month: 9, year: 88 },
  { profileId: 9103, name: 'Rowan', kids: false, week: 0, month: 1, year: 12 },
];

const adminProfiles = (me) => [
  { id: me.profile.id, name: me.profile.name, owner: me.user.username },
  { id: 9101, name: 'Kids', owner: 'sam' },
  { id: 9103, name: 'Rowan', owner: 'rowan' },
  { id: 9105, name: 'Sam', owner: 'sam' },
];

// 62 entries of every kind, newest first: 50 on the first page ("Load more"), the rest on the second.
const ACTIVITY_KINDS = [
  ['sign-in', (i) => `Sam signed in`, 'sam', null, '10.0.0.31'],
  ['play', (i) => `Played The Long Road (part ${i % 4 + 1})`, 'sam', 'Sam', '10.0.0.31'],
  ['scan', (i) => `Scanned Films: ${i % 3} added, 0 removed`, null, null, null],
  ['sign-in-failed', () => 'Failed sign-in for rowan', 'rowan', null, '10.0.0.52'],
  ['quick-connect', () => 'Lounge TV signed in with a code', 'sam', 'Kids', '10.0.0.40'],
  ['app-password', () => 'Made an app password: Symfonium on my phone', 'sam', null, '10.0.0.31'],
  ['download', () => 'Downloaded Night Garden to Sam’s phone', 'sam', 'Sam', '10.0.0.33'],
  ['together', () => 'Watched Harbour Lights together', 'rowan', 'Rowan', '10.0.0.44'],
  ['recording', () => 'Recorded Quiz Night', null, null, null],
  ['settings', () => 'Changed the server settings', 'jo', null, '10.0.0.12'],
  ['users', () => 'Added the profile Little one', 'sam', null, '10.0.0.31'],
];
const ACTIVITY = Array.from({ length: 62 }, (_, i) => {
  const [type, text, user, prof, ip] = ACTIVITY_KINDS[i % ACTIVITY_KINDS.length];
  return { id: 2000 - i, at: ago(i * 37 * MIN + 5 * MIN), type, user, profile: prof, text: text(i), ip };
});
function activity(url) {
  const q = url.searchParams;
  if (q.get('day')) return { entries: [], more: false };
  let list = ACTIVITY;
  if (q.get('type')) list = list.filter((e) => e.type === q.get('type'));
  if (q.get('before')) list = list.filter((e) => e.id < Number(q.get('before')));
  return { entries: list.slice(0, 50), more: list.length > 50 };
}

// This profile's stats: something in every list and a grid; or (alt) nothing played.
const statsGrid = Array.from({ length: 7 }, (_, d) => Array.from({ length: 24 }, (_, hr) => (hr >= 18 && hr <= 22 ? ((d + hr) % 4) * 0.5 : hr === 8 && d > 4 ? 1 : 0)));
const meStats = (v, url) => {
  const range = url.searchParams.get('range') || 'week';
  if (v.alt) return { range, watchedHours: 0, listenedHours: 0, readHours: 0, pagesRead: 0, topFilms: [], topShows: [], topArtists: [], topSongs: [], grid: Array.from({ length: 7 }, () => Array(24).fill(0)) };
  return {
    range,
    watchedHours: 12,
    listenedHours: 1,
    readHours: 0,
    pagesRead: 0,
    topFilms: [{ id: 900001, title: 'The Long Road', plays: 3 }, { id: 900002, title: 'Night Garden', plays: 1 }],
    topShows: [{ id: 900010, title: 'Harbour Lights', plays: 8 }],
    topArtists: [],
    topSongs: [{ id: 900031, title: 'Slack Tide', plays: 4 }],
    grid: statsGrid,
  };
};

const appPasswords = (v) => (v.alt ? [] : [{ id: 9701, name: 'Symfonium on my phone', createdAt: ago(30 * DAY), lastUsedAt: ago(2 * HOUR) }, { id: 9702, name: 'Infuse on the Apple TV', createdAt: ago(3 * DAY), lastUsedAt: null }]);

// ListenBrainz connected; Last.fm stopped (connect again); or (alt) neither connected and Last.fm not set up.
const scrobblers = (v) =>
  v.alt
    ? { services: [{ service: 'listenbrainz', connected: false, username: null, lastOk: null, lastError: null, stopped: false }, { service: 'lastfm', connected: false, username: null, lastOk: null, lastError: null, stopped: false }], lastfmReady: false }
    : { services: [{ service: 'listenbrainz', connected: true, username: 'sam-listens', lastOk: ago(5 * MIN), lastError: null, stopped: false }, { service: 'lastfm', connected: true, username: 'sam', lastOk: ago(3 * DAY), lastError: 'Last.fm refused the session.', stopped: true }], lastfmReady: true };

const homeLayout = (v) => ({ source: v.alt ? 'default' : 'profile', layout: null, rows: [{ key: 'continue', title: 'Continue watching', hidden: false }, { key: 'watchlist', title: 'My Watchlist', hidden: false }] });

const SEARCH = { movies: [{ id: 900001, title: 'The Long Road', year: 2019 }, { id: 900002, title: 'Night Garden', year: 2022 }], shows: [{ id: 900010, title: 'Harbour Lights', year: 2021 }], episodes: [], people: [], tracks: [], albums: [], artists: [] };

function folder(path) {
  if (!path) return { path: '', parent: null, dirs: [{ name: 'D:', path: 'D:\\' }, { name: 'E:', path: 'E:\\' }] };
  if (/^[A-Z]:\\$/.test(path)) return { path, parent: '', dirs: [{ name: 'Media', path: `${path}Media` }, { name: 'Atomix', path: `${path}Atomix` }] };
  return { path, parent: path.replace(/\\[^\\]+$/, '') || '', dirs: path.endsWith('Media') ? [{ name: 'Films', path: `${path}\\Films` }, { name: 'TV', path: `${path}\\TV` }, { name: 'Music', path: `${path}\\Music` }] : [] };
}

// ---------------- The routes ----------------

/** The addresses answered here (any method). Everything else, including /api/me itself, goes to the server. */
const OURS = [
  /^\/api\/libraries(\/\d+(\/scan)?)?$/,
  /^\/api\/servers(\/.*)?$/,
  /^\/api\/collections(\/\d+)?$/,
  /^\/api\/users(\/\d+)?$/,
  /^\/api\/profiles(\/\d+(\/live-groups)?)?$/,
  /^\/api\/admin\/.+$/,
  /^\/api\/live\/status$/,
  /^\/api\/live\/sources\/.+\/refresh$/,
  /^\/api\/cast\/devices(\/.*)?$/,
  /^\/api\/me\/.+$/,
  /^\/api\/home\/layout$/,
  /^\/api\/scan$/,
  /^\/api\/quickconnect\/approve$/,
  /^\/api\/search$/,
];

/** The answer to a write: plausible enough for the page to carry on. */
async function written(method, p, body, v, page, origin) {
  if (p === '/api/admin/settings') return { ...settings(v), ...body };
  if (p === '/api/admin/arr/key') return { key: 'made-up-webhook-key-0002' };
  if (p === '/api/admin/metadata/test') return { ok: true, sample: 'The Long Road' };
  if (/^\/api\/admin\/libraries\/\d+\/remove-missing$/.test(p)) return body?.dryRun ? { count: 2 } : { removed: 2 };
  if (/^\/api\/admin\/plugins\/[^/]+\/actions\//.test(p)) return { message: 'Tidied 12 logos.' };
  if (/^\/api\/live\/sources\//.test(p)) return { ok: true, channels: 42 };
  if (p === '/api/servers/plex/pins') return { pinId: 7701, code: 'K7Q2' };
  if (p === '/api/servers' && method === 'POST') return { ...SERVERS[0], id: 9409, name: 'New server', kind: body?.kind || 'jellyfin', libraries: [], available: [{ remoteId: 'new-films', name: 'Films', type: 'movies' }, { remoteId: 'new-music', name: 'Music', type: 'music' }] };
  if (p === '/api/me/app-passwords' && method === 'POST') {
    const me = await whoAmI(page, origin);
    return { id: 9703, name: body?.name || 'New app', secret: 'made-up-app-secret-0001', server: origin, jellyfin: `${origin}/jellyfin`, username: me.user.username };
  }
  if (p === '/api/me/scrobblers/lastfm/start') return { url: `${origin}/#/settings/profile?lastfm=ok` };
  if (p === '/api/quickconnect/approve') return { device: 'Lounge TV' };
  if (p === '/api/cast/devices' && method === 'POST') return { id: `manual:${body?.address || '10.0.0.50'}`, name: body?.name || 'New TV', kind: body?.kind || 'dlna', model: null, busy: false };
  const pm = /^\/api\/profiles(?:\/(\d+))?$/.exec(p);
  if (pm && method !== 'DELETE') {
    const me = await whoAmI(page, origin);
    const was = profiles(me).find((x) => x.id === Number(pm[1])) || profile({ id: 9199, name: '' });
    const { pin, ...rest } = body || {};
    return { ...was, ...rest, hasPin: pin === null ? false : pin ? true : was.hasPin };
  }
  if (/^\/api\/admin\/web-apps/.test(p) && method !== 'DELETE') return { id: 9603, ...body, imageError: null };
  return { ok: true };
}

/**
 * Answer the Settings tabs' requests on `page`. `variant`:
 *   noLibraries — no libraries and no connected servers; noPlugins — no plugins; castOff — casting turned off (and
 *   the secure address off);
 *   alt — the other state of each two-state card (see SETTINGS_PAGES);
 *   answer: { '<path>': null | '' | 500 } — a GET of that path (with or without its ?query) answered with the body
 *   `null`, an empty 200, or a 500 with { error: 'The database is busy.' }.
 * Resolves (await it) to { sent }: every write answered here, as { method, path, body }.
 */
export async function routeSettings(page, variant = {}) {
  const v = { answer: {}, ...variant };
  const sent = [];
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route(/\/api\//, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname;
    if (!OURS.some((re) => re.test(p))) return route.fallback();
    const method = req.method();
    const origin = url.origin;
    if (method !== 'GET') {
      let body = null;
      try {
        body = req.postDataJSON();
      } catch {
        body = req.postData();
      }
      sent.push({ method, path: p + url.search, body });
      return json(route, await written(method, p, body, v, page, origin));
    }
    const forced = [p + url.search, p].find((k) => k in v.answer);
    if (forced !== undefined) {
      const a = v.answer[forced];
      if (a === 500) return json(route, { error: 'The database is busy.' }, 500);
      if (a === '') return route.fulfill({ status: 200, contentType: 'application/json', body: '' });
      return json(route, a);
    }
    const me = /^\/api\/(users|profiles|admin\/stats|admin\/profiles)$/.test(p) ? await whoAmI(page, origin) : null;
    let m;
    if (p === '/api/libraries') return json(route, v.noLibraries ? [] : LIBRARIES);
    if (p === '/api/servers') return json(route, v.noLibraries ? [] : SERVERS);
    if ((m = /^\/api\/servers\/plex\/pins\/(\d+)$/.exec(p))) return json(route, { linked: false, expired: false });
    if ((m = /^\/api\/servers\/(\d+)\/available$/.exec(p))) return json(route, [{ remoteId: 'lh-films', name: 'Lake house films', type: 'movies' }, { remoteId: 'lh-kids', name: 'Kids films', type: 'movies' }, { remoteId: 'lh-music', name: 'Music', type: 'music' }]);
    if (p === '/api/collections') return json(route, COLLECTIONS);
    if ((m = /^\/api\/collections\/(\d+)$/.exec(p))) {
      const c = COLLECTIONS.find((x) => x.id === Number(m[1])) || COLLECTIONS[0];
      return json(route, { ...c, items: [{ id: 900001, title: 'The Long Road', year: 2019 }, { id: 900002, title: 'Night Garden', year: 2022 }] });
    }
    if (p === '/api/users') return json(route, users(me));
    if (p === '/api/profiles') return json(route, profiles(me));
    if (/^\/api\/profiles\/\d+\/live-groups$/.test(p)) return json(route, [{ source: 'attic-tv/playlist', group: 'Kids' }]);
    if (p === '/api/admin/dashboard') return json(route, dashboard(v));
    if (p === '/api/admin/tasks') return json(route, tasks(v));
    if (p === '/api/admin/settings') return json(route, settings(v));
    if (p === '/api/admin/plugins') return json(route, v.noPlugins ? [] : PLUGINS);
    if (p === '/api/admin/https') return json(route, https(v));
    if (p === '/api/admin/arr') return json(route, { key: 'made-up-webhook-key-0001' });
    if (p === '/api/admin/web-apps') return json(route, webApps(v));
    if (p === '/api/admin/stats') return json(route, adminStats(me));
    if (p === '/api/admin/profiles') return json(route, adminProfiles(me));
    if (p === '/api/admin/activity') return json(route, activity(url));
    if (p === '/api/admin/fs') return json(route, folder(url.searchParams.get('path') || ''));
    if (p === '/api/live/status') return json(route, LIVE_STATUS);
    if (p === '/api/cast/devices') return json(route, castDevices(v));
    if (p === '/api/me/stats') return json(route, meStats(v, url));
    if (p === '/api/me/app-passwords') return json(route, appPasswords(v));
    if (p === '/api/me/scrobblers') return json(route, scrobblers(v));
    if (p === '/api/home/layout') return json(route, homeLayout(v));
    if (p === '/api/search') return json(route, SEARCH);
    return json(route, { error: `No made-up answer for ${p}.` }, 404);
  });
  return { sent };
}
