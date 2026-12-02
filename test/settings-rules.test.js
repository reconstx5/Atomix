import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  TABS, visibleTabs, tabGroups, pickTab, SECTIONS, tabSections, pickSection, settingsTitle, KIDS_LEVELS, LIBRARY_NOUN, LIBRARY_ICON, SERVER_KINDS, LoadProblem, asList, asObject,
  loadProblem, loadFailedToast, WHAT, menuFocusAfter, focusAfterRemove, parseHex, profileSummary, libraryCaption, serverState, serverLine,
  serverGone, backgroundNow, backgroundWaiting, failedJobName, providesChips, liveSourceText, castDeviceLine, hwLabel,
  scanLine, asDashboard, asLibraries, asCollections, asPlugins, sourceStatus, asActivityPage, profileChoices, liveFormProblem, liveErrorField, serverPayload, livePayload, countNoun, isNetworkFailure,
  serverValues, serverEncoders, asWebApps, castAnswer, asRows, statsAnswer, householdStatsAnswer, appPasswordsAnswer, scrobblersAnswer, RATING_COUNTRIES, HW_ACCEL, PRESETS, SOFTWARE_HEIGHTS, PICKER_IDLE, QUALITIES, DOWNLOAD_QUALITIES,
} from '../public/js/settings-rules.js';

// The tabs pass timeAgo; here a stand-in that shows what it was given.
const ago = (ms) => `ago(${ms})`;

// ---- Tabs ----
test('the tabs list is today\'s, in order', () => {
  assert.deepEqual(TABS, [
    { id: 'profile', label: 'Profile', icon: 'user', group: 'You' },
    { id: 'profiles', label: 'Household', icon: 'users', group: 'You', adult: true },
    { id: 'dashboard', label: 'Dashboard', icon: 'dashboard', group: 'Server', admin: true },
    { id: 'libraries', label: 'Libraries', icon: 'folder', group: 'Server', admin: true },
    { id: 'users', label: 'Users', icon: 'users', group: 'Server', admin: true },
    { id: 'plugins', label: 'Plugins', icon: 'addons', group: 'Server', admin: true },
    { id: 'live', label: 'Live TV', icon: 'live', group: 'Server', admin: true, live: true },
    { id: 'activity', label: 'Activity', icon: 'list', group: 'Server', admin: true },
    { id: 'server', label: 'Settings', name: 'Server settings', icon: 'server', group: 'Server', admin: true },
  ]);
});
test('tabGroups: an admin\'s tabs under You and Server; anyone else has one group, with no label', () => {
  const of = (o) => tabGroups(visibleTabs(o)).map((g) => [g.label, g.tabs.map((t) => t.id)]);
  assert.deepEqual(of({ admin: true, kids: false, live: true }), [['You', ['profile', 'profiles']], ['Server', ['dashboard', 'libraries', 'users', 'plugins', 'live', 'activity', 'server']]]);
  assert.deepEqual(of({ admin: false, kids: false, live: true }), [[null, ['profile', 'profiles']]]);
  assert.deepEqual(of({ admin: false, kids: true, live: true }), [[null, ['profile']]]);
});
test('who sees which tabs', () => {
  const ids = (o) => visibleTabs(o).map((t) => t.id);
  assert.deepEqual(ids({ admin: true, kids: false, live: true }), ['profile', 'profiles', 'dashboard', 'libraries', 'users', 'plugins', 'live', 'activity', 'server']);
  assert.deepEqual(ids({ admin: true, kids: false, live: false }), ['profile', 'profiles', 'dashboard', 'libraries', 'users', 'plugins', 'activity', 'server']);
  assert.deepEqual(ids({ admin: false, kids: false, live: true }), ['profile', 'profiles']);
  assert.deepEqual(ids({ admin: false, kids: true, live: true }), ['profile']);
  assert.deepEqual(ids({ admin: true, kids: true, live: true }).includes('profiles'), false); // a Kids profile never gets Household
});
test('a tab you may not open sends you to the first', () => {
  const tabs = visibleTabs({ admin: false, kids: false, live: false });
  assert.deepEqual(pickTab(tabs, 'server'), { tab: tabs[0], redirect: true });
  assert.deepEqual(pickTab(tabs, undefined), { tab: tabs[0], redirect: false });
  assert.deepEqual(pickTab(tabs, 'profiles'), { tab: tabs[1], redirect: false });
});

// ---- Sections ----
test('the rail sections, in order, with their groups', () => {
  const row = (s) => [s.id, s.name, s.sub || null, s.group];
  assert.deepEqual(Object.keys(SECTIONS), ['profile', 'server']);
  assert.deepEqual(SECTIONS.profile.map(row), [
    ['appearance', 'Appearance', 'Theme, accent, text', 1],
    ['playback', 'Playback', 'Quality, subtitles', 1],
    ['menu', 'Menu', 'Pinned libraries', 1],
    ['home', 'Home screen', 'Rows', 1],
    ['listening', 'Listening', 'Music', 1],
    ['stats', 'Stats', null, 1],
    ['apps', 'Apps and scrobbling', 'Infuse, Last.fm', 2],
    ['devices', 'Devices', 'Quick Connect, install', 2],
    ['account', 'Account', null, 2],
  ]);
  assert.deepEqual(SECTIONS.server.map(row), [
    ['general', 'General', 'Name, sign-in', 1],
    ['https', 'Secure address', 'HTTPS', 1],
    ['metadata', 'Metadata', 'TMDB, ratings', 1],
    ['playback', 'Playback and transcoding', null, 1],
    ['casting', 'Casting', null, 1],
    ['tasks', 'Background tasks', 'Scans, previews', 2],
    ['extras', 'Online extras', 'Trailers, lyrics, Last.fm', 2],
    ['signin', 'Signing in', 'Quick Connect', 2],
    ['downloads', 'Downloads', 'Space per device', 2],
    ['arr', 'Download apps', 'Sonarr, Radarr', 2],
    ['home', 'Home screen', 'For everyone', 2],
  ]);
  const ledes = Object.values(SECTIONS).flat().filter((s) => s.lede).map((s) => [s.id, s.lede]);
  assert.deepEqual(ledes, [
    ['appearance', 'How Atomix looks on this profile, on every device.'],
    ['listening', 'For audiobooks and podcasts: the skip buttons, J and L, and Left and Right on the player bar.'],
    ['general', 'What people see when they reach this server.'],
    ['playback', "How Atomix converts video that a device can't play as it is."],
    ['downloads', 'Copies people can take offline.'],
  ]);
});
test('tabSections: only Profile and Server have a rail; on a Kids profile Account is "Profile"', () => {
  for (const t of TABS) assert.equal(tabSections(t.id).length > 0, ['profile', 'server'].includes(t.id), t.id);
  assert.equal(tabSections('profile').at(-1).name, 'Account');
  const kids = tabSections('profile', { kids: true });
  assert.deepEqual([kids.length, kids.at(-1).id, kids.at(-1).name], [9, 'account', 'Profile']);
  assert.equal(tabSections('profile').at(-1).name, 'Account'); // the data itself is untouched
  assert.deepEqual(tabSections('nothing'), []);
  assert.deepEqual(tabSections('toString'), []);
});
test('pickSection: every row of the Address table', () => {
  const wide = { phone: false };
  const phone = { phone: true };
  // the bare tab: its first section, or a phone's list
  assert.deepEqual(pickSection('profile', undefined, wide), { section: 'appearance', list: false, redirect: false });
  assert.deepEqual(pickSection('server', undefined, wide), { section: 'general', list: false, redirect: false });
  assert.deepEqual(pickSection('profile', undefined, phone), { section: null, list: true, redirect: false });
  // a section, at either size
  for (const o of [wide, phone]) {
    for (const tab of ['profile', 'server']) for (const s of SECTIONS[tab]) assert.deepEqual(pickSection(tab, s.id, o), { section: s.id, list: false, redirect: false });
  }
  assert.deepEqual(pickSection('profile', 'account', { phone: false, kids: true }), { section: 'account', list: false, redirect: false });
  // a tab without a rail
  for (const o of [wide, phone]) assert.deepEqual(pickSection('users', undefined, o), { section: null, list: false, redirect: false });
  // an unknown section, another tab's section, or a section on a tab without a rail: the address becomes the tab's
  assert.deepEqual(pickSection('profile', 'nope', wide), { section: 'appearance', list: false, redirect: true });
  assert.deepEqual(pickSection('profile', 'nope', phone), { section: null, list: true, redirect: true });
  assert.deepEqual(pickSection('profile', 'general', wide), { section: 'appearance', list: false, redirect: true });
  for (const o of [wide, phone]) assert.deepEqual(pickSection('users', 'appearance', o), { section: null, list: false, redirect: true });
  // no options: a wide screen
  assert.deepEqual(pickSection('profile', 'stats'), { section: 'stats', list: false, redirect: false });
});
test('settingsTitle: "<Section> · <Tab label>", Server settings for Server, the tab alone without a section', () => {
  const tab = (id) => TABS.find((t) => t.id === id);
  assert.equal(settingsTitle(tab('profile'), 'playback'), 'Playback · Profile');
  assert.equal(settingsTitle(tab('server'), 'downloads'), 'Downloads · Server settings');
  assert.equal(settingsTitle(tab('profile'), 'account', { kids: true }), 'Profile · Profile');
  assert.equal(settingsTitle(tab('profile'), null), 'Profile');
  assert.equal(settingsTitle(tab('server'), null), 'Server settings');
  assert.equal(settingsTitle(tab('users'), null), 'Users');
});

// ---- Constants moved unchanged ----
test('the constants are today\'s', () => {
  assert.deepEqual(KIDS_LEVELS, [
    [5, 'Little kids — G only'],
    [10, 'Kids — up to PG'],
    [13, 'Pre-teens — up to 13 (PG-13, R13, 12A)'],
    [16, 'Teens — up to 16 (M, R16, 15)'],
  ]);
  assert.deepEqual(LIBRARY_ICON, { movies: 'film', tv: 'tv', music: 'music', podcasts: 'mic', audiobooks: 'book', books: 'book', comics: 'book' });
  assert.deepEqual(LIBRARY_NOUN, { movies: 'movies', tv: 'shows', music: 'albums', podcasts: 'podcasts', audiobooks: 'books', books: 'books', comics: 'comics' });
  assert.deepEqual(SERVER_KINDS, [['jellyfin', 'Jellyfin'], ['emby', 'Emby'], ['plex', 'Plex'], ['atomix', 'Atomix']]);
});

// ---- Load problems ----
test('a list that is not a list is a load problem, not a crash', () => {
  for (const v of [null, undefined, '', {}, 0]) assert.throws(() => asList(v), LoadProblem);
  assert.deepEqual(asList([]), []);
  for (const v of [null, undefined, [], 'x']) assert.throws(() => asObject(v), LoadProblem);
});
test('a good list or object comes back as it is', () => {
  const list = [1, 2];
  const obj = { a: 1 };
  assert.equal(asList(list), list);
  assert.equal(asObject(obj), obj);
  assert.ok(new LoadProblem() instanceof Error);
});
test('a list of rows: every row an object, else a load problem (Household, Users)', () => {
  const rows = [{ id: 1 }, { id: 2 }];
  assert.equal(asRows(rows), rows);
  assert.deepEqual(asRows([]), []);
  for (const bad of [null, undefined, {}, 'x', [null], [{ id: 1 }, null], ['Kids'], [[]]]) assert.throws(() => asRows(bad), LoadProblem, JSON.stringify(bad));
});
test('the cards that load themselves: an answer they can draw comes back as it is, anything else is null', () => {
  // Profile → Stats (the fixtures' shape, cut down).
  const grid = Array.from({ length: 7 }, () => Array(24).fill(0));
  const stats = { range: 'week', watchedHours: 1, listenedHours: 0, topFilms: [{ id: 1, title: 'A', plays: 2 }], topShows: [], topArtists: [], topSongs: [], grid };
  assert.equal(statsAnswer(stats), stats);
  for (const bad of [null, [], 'x', {}, { ...stats, grid: null }, { ...stats, grid: [null] }, { ...stats, topFilms: null }, { ...stats, topSongs: [null] }, { ...stats, topShows: {} }]) assert.equal(statsAnswer(bad), null, JSON.stringify(bad));
  // Dashboard → Household.
  const rows = [{ profileId: 1, name: 'Dallas', kids: false, week: 1, month: 2, year: 3 }];
  assert.equal(householdStatsAnswer(rows), rows);
  assert.deepEqual(householdStatsAnswer([]), []);
  for (const bad of [null, {}, 'x', [null], ['Dallas']]) assert.equal(householdStatsAnswer(bad), null, JSON.stringify(bad));
  // Profile → Apps.
  const apps = [{ id: 9701, name: 'Symfonium on my phone', lastUsedAt: null }];
  assert.equal(appPasswordsAnswer(apps), apps);
  assert.deepEqual(appPasswordsAnswer([]), []);
  for (const bad of [null, {}, 'x', [null], [7]]) assert.equal(appPasswordsAnswer(bad), null, JSON.stringify(bad));
  // Profile → Scrobbling: both services, each a row.
  const services = [{ service: 'listenbrainz', connected: false }, { service: 'lastfm', connected: false }];
  const st = { services, lastfmReady: false };
  assert.equal(scrobblersAnswer(st), st);
  for (const bad of [null, [], {}, { services: null }, { services: [] }, { services: [null, ...services] }, { services: [services[0]] }, { services: [services[1]] }]) assert.equal(scrobblersAnswer(bad), null, JSON.stringify(bad));
});
test('load problems are sentences', () => {
  assert.equal(loadProblem(new LoadProblem(), 'your libraries'), "Atomix didn't get your libraries from the server. Try again in a moment.");
  assert.equal(loadProblem(new TypeError('Failed to fetch'), 'the people'), "The server didn't answer. Check that Atomix is still running, then try again.");
  assert.equal(loadProblem(Object.assign(new Error('The database is busy.'), { status: 500 }), 'the people'), 'The database is busy. Trying again is safe.');
  assert.equal(loadProblem(new TypeError("null is not an object (evaluating 'libraries.map')"), 'your libraries'), "Atomix didn't get your libraries from the server. Try again in a moment.");
});
test('a read that fails after the tab is up says Couldn-load <what>. <why>', () => {
  assert.equal(loadFailedToast(new LoadProblem(), 'the activity'), "Couldn't load the activity. Try again in a moment.");
  assert.equal(loadFailedToast(new TypeError("x is not a function"), 'the activity'), "Couldn't load the activity. Try again in a moment.");
  assert.equal(loadFailedToast(new Error('boom'), 'the activity'), "Couldn't load the activity. Try again in a moment.");
  assert.equal(loadFailedToast(new TypeError('Failed to fetch'), 'the server settings'), "Couldn't load the server settings. The server didn't answer.");
  assert.equal(loadFailedToast(Object.assign(new Error('The database is busy.'), { status: 500 }), 'the activity'), "Couldn't load the activity. The database is busy.");
});
test('load problems: other network wordings, and errors with no status', () => {
  for (const m of ['NetworkError when attempting to fetch resource.', 'Load failed', 'network request failed']) {
    assert.equal(loadProblem(new TypeError(m), 'the plugins'), "The server didn't answer. Check that Atomix is still running, then try again.");
  }
  assert.equal(loadProblem(new Error('boom'), 'the plugins'), "Atomix didn't get the plugins from the server. Try again in a moment.");
  assert.equal(loadProblem(Object.assign(new Error('Not allowed.'), { status: 403 }), 'the plugins'), 'Not allowed.');
  assert.equal(loadProblem(undefined, 'the plugins'), "Atomix didn't get the plugins from the server. Try again in a moment.");
});
test('a network failure is a fetch TypeError with no status; nothing else is', () => {
  for (const m of ['Failed to fetch', 'NetworkError when attempting to fetch resource.', 'Load failed', 'network request failed']) {
    assert.equal(isNetworkFailure(new TypeError(m)), true, m);
  }
  assert.equal(isNetworkFailure(new TypeError("null is not an object (evaluating 'libraries.map')")), false);
  assert.equal(isNetworkFailure(new Error('Failed to fetch')), false); // not a TypeError
  assert.equal(isNetworkFailure(Object.assign(new TypeError('Failed to fetch'), { status: 502 })), false); // the server answered
  assert.equal(isNetworkFailure(new LoadProblem()), false);
  assert.equal(isNetworkFailure(undefined), false);
  assert.equal(isNetworkFailure(null), false);
});
test('what each tab calls its answer', () => {
  assert.deepEqual(WHAT, {
    household: 'the profiles', dashboard: 'the dashboard', libraries: 'your libraries', users: 'the people',
    plugins: 'the plugins', live: 'the server settings', activity: 'the activity', server: 'the server settings',
  });
});

// ---- Focus ----
test('focus after Pin, Move up, Move down', () => {
  assert.equal(menuFocusAfter('pin', [1, 2, 3], 2), 'pin');
  assert.equal(menuFocusAfter('Move up', [1, 2, 3], 2), 'Move up');
  assert.equal(menuFocusAfter('Move down', [1, 2, 3], 2), 'Move down');
  // Moved to the top: Move up is disabled now, so the switch takes the focus.
  assert.equal(menuFocusAfter('Move up', [2, 1, 3], 2), 'pin');
  // Moved to the bottom: Move down is disabled now.
  assert.equal(menuFocusAfter('Move down', [1, 3, 2], 2), 'pin');
  // Only one pinned: both are disabled.
  assert.equal(menuFocusAfter('Move up', [2], 2), 'pin');
  assert.equal(menuFocusAfter('Move down', [2], 2), 'pin');
  // Not pinned any more: both are disabled.
  assert.equal(menuFocusAfter('Move up', [1, 3], 2), 'pin');
});
test('focus after a row goes', () => {
  assert.equal(focusAfterRemove([1, 2, 3], 2), 3);
  assert.equal(focusAfterRemove([1, 2, 3], 3), 2);
  assert.equal(focusAfterRemove([7], 7), null);
  assert.equal(focusAfterRemove([1, 2, 3], 1), 2);
  assert.equal(focusAfterRemove([1, 2], 9), null);
});

// ---- Accent ----
test('accent field', () => {
  assert.equal(parseHex('3A7BFF'), '#3a7bff');
  assert.equal(parseHex(' #abc '), '#aabbcc');
  for (const v of ['', '#12', 'zzzzzz', '#1234567']) assert.equal(parseHex(v), null);
  assert.equal(parseHex('#3a7bff'), '#3a7bff');
  assert.equal(parseHex(null), null);
});

// ---- Sentences ----
test('plural words', () => {
  assert.equal(countNoun(0, 'title', 'titles'), 'titles');
  assert.equal(countNoun(1, 'title', 'titles'), 'title');
  assert.equal(countNoun(2, 'title', 'titles'), 'titles');
});
test('a profile row\'s summary', () => {
  assert.equal(profileSummary({ isPrimary: true, kids: true, maxAge: 10, hasPin: true, libraries: [1, 2] }), 'Main profile · Kids · Kids — up to PG · PIN set · 2 libraries');
  assert.equal(profileSummary({}), 'Standard profile');
  assert.equal(profileSummary({ libraries: null }), 'Standard profile');
  assert.equal(profileSummary({ libraries: [] }), '0 libraries');
  assert.equal(profileSummary({ libraries: [4] }), '1 library');
  assert.equal(profileSummary({ kids: true, maxAge: 16 }), 'Kids · Teens — up to 16 (M, R16, 15)');
  assert.equal(profileSummary({ kids: true, maxAge: 7 }), 'Kids · up to age 7'); // a level the list doesn't know
  assert.equal(profileSummary({ kids: false, maxAge: 10, hasPin: true }), 'PIN set'); // the level only shows on a Kids profile
});
test('a library\'s caption', () => {
  const local = { type: 'movies', count: 12, lastScan: 111 };
  assert.equal(libraryCaption(local, new Set(), ago), '12 movies · last scanned ago(111)');
  assert.equal(libraryCaption({ type: 'tv', count: 1, lastScan: 5 }, new Set(), ago), '1 shows · last scanned ago(5)');
  assert.equal(libraryCaption({ type: 'weird', count: 3, lastScan: 5 }, new Set(), ago), '3 items · last scanned ago(5)');
  const remote = { id: 9, serverId: 2, serverName: 'Attic Jelly', type: 'music', count: 40, lastScan: 7 };
  assert.equal(libraryCaption(remote, new Set(), ago), 'On Attic Jelly · 40 albums · synced ago(7)');
  assert.equal(libraryCaption(remote, new Set([9]), ago), 'No longer on Attic Jelly · 40 albums kept');
  assert.equal(libraryCaption(remote, new Set([8]), ago), 'On Attic Jelly · 40 albums · synced ago(7)');
});
test('a connected server\'s state', () => {
  assert.deepEqual(serverState({ status: 'unauthorized', name: 'A' }, ago), { text: 'Sign in again', bad: true });
  assert.deepEqual(serverState({ status: 'unreachable', name: 'Attic Jelly' }, ago), { text: "Can't reach Attic Jelly", bad: true });
  assert.deepEqual(serverState({ status: 'ok', name: 'A', lastSync: 50 }, ago), { text: 'Synced ago(50)', bad: false });
  assert.deepEqual(serverState({ name: 'A', lastSync: 0 }, ago), { text: 'Not synced yet', bad: false });
  assert.deepEqual(serverState({ name: 'A', lastSync: null }, ago), { text: 'Not synced yet', bad: false });
});
test('a connected server\'s line and its "no longer on" note', () => {
  const s = { kind: 'plex', url: 'https://10.0.0.5:32400', name: 'Den', libraries: [{ name: 'Films' }, { name: 'Shows', gone: true }], relay: true };
  assert.equal(serverLine(s), 'Plex · 10.0.0.5:32400 · Films, Shows · via Plex relay (slow)');
  assert.equal(serverLine({ kind: 'emby', url: 'http://a.local', name: 'X', libraries: [] }), 'Emby · a.local · no libraries added');
  assert.equal(serverLine({ kind: 'odd', url: 'http://a.local', name: 'X', libraries: [] }), 'odd · a.local · no libraries added'); // an unknown kind shows as it is
  assert.equal(serverGone(s), ' · No longer on Den: Shows');
  assert.equal(serverGone({ name: 'Den', libraries: [{ name: 'Films' }] }), '');
  assert.equal(serverGone({ name: 'Den', libraries: [{ name: 'A', gone: true }, { name: 'B', gone: true }] }), ' · No longer on Den: A, B');
});
test('the library scan line', () => {
  assert.equal(scanLine({ running: true, library: 'Movies', phase: 'reading', done: 3, total: 10 }, ago), 'Scanning Movies: reading (3/10)');
  assert.equal(scanLine({ running: true, library: 'Movies', phase: 'reading', done: 3, total: 0 }, ago), 'Scanning Movies: reading (3/?)');
  assert.equal(scanLine({ running: false, finishedAt: 99 }, ago), 'Idle. Last scan finished ago(99).');
  assert.equal(scanLine({ running: false, finishedAt: 99, error: 'disk gone' }, ago), 'Idle. Last scan finished ago(99) with an error: disk gone.');
});

// ---- Background tasks ----
test('what the background jobs are doing now', () => {
  const idle = { queued: {}, failed: [] };
  assert.equal(backgroundNow({ ...idle, running: { job: 'previews', title: 'Alien' } }), 'Making seek-bar previews for Alien.');
  assert.equal(backgroundNow({ ...idle, running: { job: 'thumb', title: 'A' } }), 'Making a thumbnail for A.');
  assert.equal(backgroundNow({ ...idle, running: { job: 'clip', title: 'A' } }), 'Making a preview clip for A.');
  assert.equal(backgroundNow({ ...idle, running: { job: 'lyrics', title: 'A' } }), 'Reading the lyrics in A.');
  assert.equal(backgroundNow({ ...idle, running: { job: 'subtitles', title: 'A' } }), 'Reading the subtitles in A.');
  assert.equal(backgroundNow({ ...idle, running: { job: 'intros', title: 'A' } }), 'Finding intros in A.');
  assert.equal(backgroundNow({ ...idle, running: { job: 'mystery', title: 'A' } }), 'Working on A.');
  assert.equal(backgroundNow({ ...idle, paused: 'converting' }), 'Paused while someone watches a video the server is converting.');
  assert.equal(backgroundNow({ ...idle, paused: 'no-ffmpeg' }), 'Waiting for ffmpeg. Install it to make previews and find intros.');
  assert.equal(backgroundNow({ ...idle, paused: 'disabled' }), 'Both are turned off in Server settings.');
  assert.equal(backgroundNow(idle), 'Nothing running right now.');
  assert.equal(backgroundNow({ ...idle, paused: 'something-new' }), 'Nothing running right now.');
});
test('what the background jobs are waiting for', () => {
  assert.equal(backgroundWaiting({ queued: {} }), ''); // an empty list says nothing
  assert.equal(backgroundWaiting({ queued: { previews: 0, intros: 0 } }), '');
  assert.equal(backgroundWaiting({ queued: { previews: 1 } }), '1 title waiting for previews.');
  assert.equal(
    backgroundWaiting({ queued: { previews: 2, intros: 1, thumbs: 3, clips: 1, lyrics: 2, subtitles: 1 } }),
    '2 titles waiting for previews, 1 season waiting for an intro check, 3 extras waiting for a thumbnail, 1 title waiting for a preview clip, 2 songs waiting for a lyrics check, 1 title waiting for a subtitle check.',
  );
  assert.equal(backgroundWaiting({ queued: { intros: 2, thumbs: 1, lyrics: 1, clips: 2, subtitles: 2 } }), '2 seasons waiting for an intro check, 1 extra waiting for a thumbnail, 2 titles waiting for a preview clip, 1 song waiting for a lyrics check, 2 titles waiting for a subtitle check.');
});
test('the name of a failed job', () => {
  assert.equal(failedJobName({ job: 'previews' }), 'previews');
  assert.equal(failedJobName({ job: 'clip' }), 'preview clip');
  assert.equal(failedJobName({ job: 'intros' }), 'intro check');
  assert.equal(failedJobName({ job: 'anything else' }), 'intro check');
  assert.equal(failedJobName('clip'), 'preview clip'); // the job's name alone works too
});

// ---- The Dashboard's answers ----
const goodDashboard = () => ({
  server: { version: '0.27.0', node: 'v26', platform: 'Linux', uptime: 1, dataDir: 'D:\data', memoryMb: 1, cpus: 1 },
  tools: { ffmpeg: { available: true, version: '7' }, ffprobe: { available: false, path: 'ffprobe' }, encoders: [], archive: null },
  counts: { movies: 1, shows: 0, episodes: 0, users: 1 },
  sessions: [{ id: 's1', user: 'Sam', reasons: ['HEVC video'] }],
  scan: { running: false, finishedAt: 1 },
  tmdbConfigured: true,
});
const goodTasks = () => ({ running: null, paused: null, queued: { previews: 1 }, failed: [{ title: 'X', job: 'clip' }] });
test('a Dashboard answer with what the tab draws comes back as it is', () => {
  const d = goodDashboard();
  const tasks = goodTasks();
  assert.deepEqual(asDashboard(d, tasks), { d, tasks });
  assert.equal(asDashboard(d, tasks).d, d);
  // The optional parts: absent, or empty / 0 (not drawn), or lists of rows.
  const more = { ...goodDashboard(), tuners: [{ channel: 'A', viewers: [] }], nextRecordings: [{ title: 'Q' }], servers: [{ name: 'Den' }], downloadsPreparing: 0 };
  assert.equal(asDashboard(more, goodTasks()).d, more);
  assert.equal(asDashboard({ ...goodDashboard(), tuners: 0, nextRecordings: null, servers: '' }, goodTasks()).d.tuners, 0);
  assert.ok(asDashboard(goodDashboard(), { failed: [] })); // nothing queued, nothing running
  assert.ok(asDashboard({ ...goodDashboard(), sessions: [{ id: 's2' }] }, goodTasks())); // no reasons
});
test('a Dashboard answer missing what the tab draws is a load problem, not a crash', () => {
  const bad = [
    [{}, goodTasks()],
    [null, goodTasks()],
    [goodDashboard(), null],
    [goodDashboard(), ''],
    [goodDashboard(), {}],
    [goodDashboard(), { failed: [null] }],
    [goodDashboard(), { failed: [], queued: 'x' }],
  ];
  for (const k of ['server', 'tools', 'counts', 'scan']) bad.push([{ ...goodDashboard(), [k]: null }, goodTasks()]);
  for (const k of ['ffmpeg', 'ffprobe']) bad.push([{ ...goodDashboard(), tools: { ...goodDashboard().tools, [k]: undefined } }, goodTasks()]);
  bad.push([{ ...goodDashboard(), tools: { ...goodDashboard().tools, encoders: 'libx264' } }, goodTasks()]);
  bad.push([{ ...goodDashboard(), sessions: null }, goodTasks()]);
  bad.push([{ ...goodDashboard(), sessions: [null] }, goodTasks()]);
  bad.push([{ ...goodDashboard(), sessions: [{ id: 's', reasons: 'HEVC' }] }, goodTasks()]);
  bad.push([{ ...goodDashboard(), tuners: 'ab' }, goodTasks()]);
  bad.push([{ ...goodDashboard(), tuners: [{ channel: 'A' }] }, goodTasks()]);
  bad.push([{ ...goodDashboard(), nextRecordings: [null] }, goodTasks()]);
  bad.push([{ ...goodDashboard(), servers: {} }, goodTasks()]);
  for (const [d, tasks] of bad) assert.throws(() => asDashboard(d, tasks), LoadProblem, JSON.stringify([d, tasks]).slice(0, 120));
});

// ---- Libraries ----
// As src/api sends them: serializeLibrary (paths always a list, also on a remote library) and serializeServer.
const goodLibs = () => [
  { id: 1, name: 'Films', type: 'movies', paths: ['D:\\Films'], lastScan: 5, count: 3, serverId: null, serverName: null, remoteId: null, options: { previews: true }, recordings: false },
  { id: 5, name: 'Lake films', type: 'movies', paths: [], lastScan: null, count: 0, serverId: 9401, serverName: 'Lake', remoteId: 'x', options: {}, recordings: false },
];
const goodServers = () => [
  { id: 9401, kind: 'jellyfin', name: 'Lake', url: 'https://lake.example', username: 'sam', status: 'ok', statusDetail: null, lastSync: null, libraries: [{ id: 5, name: 'Lake films', type: 'movies', remoteId: 'x', gone: false }] },
  { id: 9402, kind: 'plex', name: 'Cabin', url: 'https://cabin.example', username: null, status: 'unreachable', statusDetail: 'down', lastSync: 7, libraries: [], relay: true },
];
test('the Libraries tab\'s answers with what it draws come back as they are', () => {
  const libs = goodLibs();
  const servers = goodServers();
  assert.deepEqual(asLibraries(libs, servers), { libs, servers });
  assert.equal(asLibraries(libs, servers).libs, libs);
  assert.deepEqual(asLibraries([], []), { libs: [], servers: [] });
  const remoteOnly = [{ ...goodLibs()[1], paths: undefined }]; // a remote library's paths are never drawn
  assert.equal(asLibraries(remoteOnly, servers).libs, remoteOnly);
  const cols = [{ id: 9501, name: 'Saga', manual: false, hidden: false, owned: 2, total: 3 }];
  assert.equal(asCollections(cols), cols);
  assert.deepEqual(asCollections([]), []);
});
test('a Libraries answer missing what the tab draws is a load problem, not a crash', () => {
  const bad = [
    [null, goodServers()],
    [goodLibs(), null],
    ['', goodServers()],
    [goodLibs(), {}],
    [[null], goodServers()],
    [[{ ...goodLibs()[0], paths: undefined }], goodServers()],
    [[{ ...goodLibs()[0], paths: 'D:\\Films' }], goodServers()],
    [goodLibs(), [null]],
    [goodLibs(), [{ id: 9401, name: 'Lake' }]],
    [goodLibs(), [{ ...goodServers()[0], url: null }]],
    [goodLibs(), [{ ...goodServers()[0], libraries: null }]],
    [goodLibs(), [{ ...goodServers()[0], libraries: [null] }]],
  ];
  for (const [libs, servers] of bad) assert.throws(() => asLibraries(libs, servers), LoadProblem, JSON.stringify([libs, servers]).slice(0, 120));
  for (const cols of [null, undefined, '', {}, [null], ['Saga']]) assert.throws(() => asCollections(cols), LoadProblem, JSON.stringify(cols));
});

// ---- Plugins ----
test('what a plugin provides', () => {
  assert.deepEqual(providesChips({ provides: { sources: [], homeRows: [], metadata: [], routes: [] } }), []);
  assert.deepEqual(
    providesChips({ provides: { sources: ['Radio'], subtitles: ['OpenSubs'], homeRows: ['Trending'], metadata: ['Anime'], routes: ['/a'] } }),
    ['Source: Radio', 'Subtitles: OpenSubs', 'Home row: Trending', 'Metadata: Anime', '1 API route'],
  );
  assert.deepEqual(providesChips({ provides: { sources: [], homeRows: [], metadata: [], routes: ['/a', '/b'] } }), ['2 API routes']);
  assert.deepEqual(providesChips({ provides: { sources: ['A', 'B'], homeRows: [], metadata: [], routes: [] } }), ['Source: A', 'Source: B']); // no subtitles key at all
});
test('a live source on a plugin card', () => {
  assert.equal(liveSourceText(undefined, ago), null);
  assert.equal(liveSourceText(null, ago), null);
  assert.equal(liveSourceText({}, ago), null); // not set up yet
  assert.deepEqual(liveSourceText({ lastRefresh: 5 }, ago), { line: 'Last refresh: ago(5)', unmatched: null, radio: null });
  assert.deepEqual(liveSourceText({ lastRefresh: 5, summary: '40 channels' }, ago), { line: 'Last refresh: ago(5) · 40 channels', unmatched: null, radio: null });
  assert.deepEqual(liveSourceText({ error: 'No answer' }, ago), { line: 'Not refreshed yet', unmatched: null, radio: null });
  const names = Array.from({ length: 22 }, (_, i) => `C${i + 1}`);
  const out = liveSourceText({ lastRefresh: 5, unmatched: ['A', 'B'], unmatchedRadio: { count: 3, names: ['R1', 'R2', 'R3'] } }, ago);
  assert.deepEqual(out.unmatched, { summary: 'Channels without guide (2)', text: 'A, B' });
  assert.deepEqual(out.radio, { summary: 'Radio without guide (3)', text: 'R1, R2, R3' });
  const long = liveSourceText({ lastRefresh: 5, unmatched: names, unmatchedRadio: { count: 25, names: names.slice(0, 20) } }, ago);
  assert.equal(long.unmatched.summary, 'Channels without guide (22)');
  assert.equal(long.unmatched.text, `${names.slice(0, 20).join(', ')} and 2 more`);
  assert.equal(long.radio.text, `${names.slice(0, 20).join(', ')} and 5 more`);
  assert.equal(liveSourceText({ lastRefresh: 5, unmatched: names.slice(0, 20) }, ago).unmatched.text, names.slice(0, 20).join(', ')); // exactly 20: no "more"
});
test('a live source whose lists are not lists draws without them, not a crash', () => {
  const out = liveSourceText({ lastRefresh: 5, unmatched: 'A, B', unmatchedRadio: { count: 2, names: 'R1' } }, ago);
  assert.deepEqual(out, { line: 'Last refresh: ago(5)', unmatched: null, radio: { summary: 'Radio without guide (2)', text: '' } });
  assert.deepEqual(liveSourceText({ error: 'x', unmatched: { a: 1 }, unmatchedRadio: 'none' }, ago), { line: 'Not refreshed yet', unmatched: null, radio: null });
});
test('a live source\'s status, found in /api/live/status (or none)', () => {
  const st = { id: 'attic-tv/playlist', lastRefresh: 5 };
  assert.equal(sourceStatus({ enabled: true, sources: [{ id: 'other' }, st] }, 'attic-tv/playlist'), st);
  assert.equal(sourceStatus({ sources: [null, 5, 'attic-tv/playlist', st] }, 'attic-tv/playlist'), st);
  assert.equal(sourceStatus({ sources: [{ id: 'other' }] }, 'attic-tv/playlist'), null);
  for (const status of [null, undefined, '', 'x', [], {}, { sources: null }, { sources: 'attic-tv/playlist' }, { sources: { id: 'attic-tv/playlist' } }]) {
    assert.equal(sourceStatus(status, 'attic-tv/playlist'), null, JSON.stringify(status));
  }
});

// What /api/admin/plugins sends (src/plugins.js describe()): on with settings of every kind, actions and a live
// source; one with no settings; one that failed to load.
const goodPlugins = () => [
  {
    id: 'attic-tv', name: 'Attic TV', version: '2.1.0', description: 'Live TV', author: 'Sam', homepage: null, enabled: true, loaded: true, error: null, status: 'ok',
    settings: [
      { key: 'a', label: 'A', type: 'text', default: '' },
      { key: 'b', label: 'B', type: 'password' },
      { key: 'c', label: 'C', type: 'number', default: 1 },
      { key: 'd', label: 'D', type: 'select', options: [{ value: '1', label: 'One' }, 'two'] },
      { key: 'e', label: 'E', type: 'textarea' },
      { key: 'f', label: 'F', type: 'boolean', default: true },
      { key: 'g', label: 'G' },
    ],
    actions: [{ id: 'tidy', label: 'Tidy', available: true }],
    config: { a: '', b: '••••••••', c: 1, d: '1', e: null, f: true, g: null },
    provides: { sources: [], live: [{ key: 'attic-tv/playlist', name: 'Attic TV' }], subtitles: [], homeRows: [], metadata: [], routes: ['GET /picks'] },
  },
  { id: 'bare', name: 'bare', version: '0.0.0', description: '', author: '', homepage: null, enabled: false, loaded: false, error: null, status: null, settings: [], actions: [], config: {}, provides: { sources: [], live: [], subtitles: [], homeRows: [], metadata: [], routes: [] } },
  { id: 'broken', name: 'Broken', version: '1.0.0', description: '', author: '', homepage: null, enabled: true, loaded: false, error: 'index.js is missing', status: null, settings: [], actions: [], config: {}, provides: { sources: [], live: [], subtitles: [], homeRows: [], metadata: [], routes: [] } },
];
test('the Plugins answer with what the tab draws comes back as it is', () => {
  const plugins = goodPlugins();
  assert.equal(asPlugins(plugins), plugins);
  assert.deepEqual(asPlugins([]), []);
  const odd = [{ ...goodPlugins()[1], settings: ['loose', { key: 'x', type: 'select', options: 'a,b' }, { key: 'y', type: 'select', options: [null] }] }]; // a manifest's odd settings still draw
  assert.equal(asPlugins(odd), odd);
});
test('a Plugins answer missing what the tab draws is a load problem, not a crash', () => {
  const one = (change) => [{ ...goodPlugins()[0], ...change }];
  const provides = (change) => one({ provides: { ...goodPlugins()[0].provides, ...change } });
  const bad = [
    null, undefined, '', {}, [null], ['Attic TV'],
    one({ provides: null }), one({ provides: undefined }), one({ provides: [] }),
    provides({ live: 'attic-tv/playlist' }), provides({ live: [null] }), provides({ sources: 'Radio' }), provides({ subtitles: {} }),
    provides({ homeRows: 'x' }), provides({ metadata: 'x' }), provides({ routes: 'x' }),
    one({ actions: 'tidy' }), one({ actions: [null] }),
    one({ settings: null }), one({ settings: undefined }), one({ settings: 'a' }), one({ settings: [null] }),
    one({ config: null }), one({ config: undefined }), one({ config: [] }),
  ];
  for (const plugins of bad) assert.throws(() => asPlugins(plugins), LoadProblem, JSON.stringify(plugins)?.slice(0, 120));
});

// ---- Activity ----
test('an Activity page with what the tab draws comes back as it is; anything else is a load problem', () => {
  const page = { entries: [{ id: 2000, at: 5, type: 'play', user: 'sam', profile: null, text: 'Played', ip: '10.0.0.2' }], more: true };
  assert.equal(asActivityPage(page), page);
  assert.deepEqual(asActivityPage({ entries: [], more: false }), { entries: [], more: false });
  for (const bad of [null, undefined, '', [], {}, { entries: null }, { entries: 'x' }, { entries: {} }, { entries: [null] }, { entries: ['Played'] }]) {
    assert.throws(() => asActivityPage(bad), LoadProblem, JSON.stringify(bad));
  }
});
test('the Activity filter\'s profiles: the rows of a list, else none (as a failed answer gives)', () => {
  const list = [{ id: 1, name: 'Sam', owner: 'sam' }, { id: 2, name: 'Kids', owner: 'sam' }];
  assert.deepEqual(profileChoices(list), list);
  assert.deepEqual(profileChoices([null, list[0], 'Kids', 3]), [list[0]]);
  for (const bad of [null, undefined, '', 'x', {}, { profiles: list }]) assert.deepEqual(profileChoices(bad), [], JSON.stringify(bad));
});

// ---- Server tab ----
test('a cast device\'s line', () => {
  assert.equal(castDeviceLine({ id: 'cc:1', kind: 'chromecast', model: 'Chromecast Ultra', busy: true }), 'Chromecast · Chromecast Ultra · In use');
  assert.equal(castDeviceLine({ id: 'upnp:1', kind: 'dlna' }), 'DLNA TV');
  assert.equal(castDeviceLine({ id: 'manual:1', kind: 'dlna', model: 'Bravia' }), 'DLNA TV · Bravia · Added by address');
  assert.equal(castDeviceLine({ id: 'env:1', kind: 'chromecast' }), 'Chromecast · From ATOMIX_CAST_DEVICES');
});
test('hardware encoder labels', () => {
  assert.deepEqual(hwLabel('nvenc', 'NVIDIA NVENC', 'h264_nvenc', ['h264_nvenc', 'libx264']), ['nvenc', 'NVIDIA NVENC']);
  assert.deepEqual(hwLabel('qsv', 'Intel Quick Sync', 'h264_qsv', ['h264_nvenc']), ['qsv', 'Intel Quick Sync (not detected)']);
  assert.deepEqual(hwLabel('qsv', 'Intel Quick Sync', 'h264_qsv', []), ['qsv', 'Intel Quick Sync (not detected)']); // ffmpeg not found
  assert.deepEqual(hwLabel('none', 'None — CPU (libx264)', undefined, []), ['none', 'None — CPU (libx264)']); // no encoder named: never "not detected"
});

// ---- Live TV ----
test('the recording form\'s check', () => {
  assert.equal(liveFormProblem({ pre: '2', post: '5' }), null);
  assert.equal(liveFormProblem({ pre: '0', post: '0' }), null);
  assert.deepEqual(liveFormProblem({ pre: '', post: '5' }), { message: 'Start early and End late need a number of minutes', field: 'pre' });
  assert.deepEqual(liveFormProblem({ pre: '2', post: '  ' }), { message: 'Start early and End late need a number of minutes', field: 'post' });
  assert.deepEqual(liveFormProblem({ pre: 'abc', post: '' }), { message: 'Start early and End late need a number of minutes', field: 'pre' }); // the first bad one
  assert.deepEqual(liveFormProblem({ pre: '2', post: 'x' }), { message: 'Start early and End late need a number of minutes', field: 'post' });
});
test('which field a server message is about', () => {
  assert.equal(liveErrorField('Start early must be 0 to 30 minutes'), 'pre');
  assert.equal(liveErrorField('End late is too big'), 'pre'); // today's code sends all minute messages to the first field
  assert.equal(liveErrorField('That folder is not writable'), 'dir');
  assert.equal(liveErrorField("Couldn't make that folder"), 'dir');
});
test('what Live TV sends', () => {
  assert.deepEqual(livePayload({ dir: '  D:\\Rec  ', pre: '2', post: '5' }), { recordingsDir: 'D:\\Rec', recordPre: 2, recordPost: 5 });
  assert.deepEqual(livePayload({ dir: '', pre: '0', post: '60' }), { recordingsDir: '', recordPre: 0, recordPost: 60 });
});

// The made-up /api/admin/settings answer in devtools/settings-fixtures.mjs, as the Server form's fields hold it:
// numbers and choices as typed text, switches as true/false.
const formValues = {
  serverName: 'Attic server',
  loginMessage: 'Welcome home. Ask Sam for an account.',
  defaultTheme: 'orbit',
  scanIntervalMinutes: '120',
  remoteSyncHours: '12',
  thumbCacheMB: '4096',
  tmdbApiKey: 'made-up-tmdb-key-0000',
  metadataLanguage: 'en-NZ',
  ratingCountry: 'NZ',
  transcodingEnabled: true,
  hwAccel: 'nvenc',
  x264Preset: 'veryfast',
  maxTranscodes: '2',
  maxSoftwareHeight: '1080',
  defaultQuality: 'original',
  pickerIdleMinutes: '60',
  podcastCheckHours: '4',
  vaapiDevice: '/dev/dri/renderD128',
  previewsEnabled: true,
  cardClips: false,
  introDetection: true,
  communityTimestamps: true,
  onlineTrailers: true,
  onlineLyrics: false,
  quickConnect: true,
  downloadsEnabled: true,
  downloadsDir: 'E:\\Atomix downloads',
  downloadsCacheGb: '80',
  downloadQuality: '720',
  downloadOfflineDays: '30',
  downloadDeviceGb: '16',
  castEnabled: true,
  castBaseUrl: '',
  lastfmApiKey: 'made-up-lastfm-key-0000',
  lastfmSecret: 'made-up-lastfm-secret-0000',
};
test('an untouched Server form sends what today\'s page sends', () => {
  const recorded = JSON.parse(readFileSync(new URL('../devtools/fixtures/settings-server-payload.json', import.meta.url), 'utf8'));
  assert.deepEqual(serverPayload(formValues), recorded);
});
test('the Server form: trimming, numbers and the two fallbacks', () => {
  const out = serverPayload({ ...formValues, serverName: '   ', metadataLanguage: ' ', loginMessage: '  hi ', tmdbApiKey: ' k ', vaapiDevice: ' /d ', downloadsDir: ' x ', castBaseUrl: ' http://a ', lastfmApiKey: ' a ', lastfmSecret: ' s ', thumbCacheMB: ' 100 ' });
  assert.equal(out.serverName, 'Atomix');
  assert.equal(out.metadataLanguage, 'en-US');
  assert.equal(out.loginMessage, 'hi');
  assert.equal(out.tmdbApiKey, 'k');
  assert.equal(out.vaapiDevice, '/d');
  assert.equal(out.downloadsDir, 'x');
  assert.equal(out.castBaseUrl, 'http://a');
  assert.equal(out.lastfmApiKey, 'a');
  assert.equal(out.lastfmSecret, 's');
  assert.strictEqual(out.thumbCacheMB, 100);
  assert.strictEqual(out.scanIntervalMinutes, 120);
  assert.strictEqual(out.defaultQuality, 'original'); // choices stay text
  assert.strictEqual(out.downloadQuality, '720');
});

// The made-up /api/admin/settings answer (devtools/settings-fixtures.mjs), the parts the Server form reads.
const savedSettings = {
  serverName: 'Attic server', defaultTheme: 'orbit', tmdbApiKey: 'made-up-tmdb-key-0000', metadataLanguage: 'en-NZ', ratingCountry: 'NZ', scanIntervalMinutes: 120,
  transcodingEnabled: true, hwAccel: 'nvenc', vaapiDevice: '/dev/dri/renderD128', x264Preset: 'veryfast', maxSoftwareHeight: 1080, maxTranscodes: 2, defaultQuality: 'original',
  previewsEnabled: true, cardClips: false, introDetection: true, communityTimestamps: true, loginMessage: 'Welcome home. Ask Sam for an account.', thumbCacheMB: 4096,
  remoteSyncHours: 12, castEnabled: true, castBaseUrl: '', plexClientId: null, onlineTrailers: true, onlineLyrics: false, pickerIdleMinutes: 60,
  lastfmApiKey: 'made-up-lastfm-key-0000', lastfmSecret: 'made-up-lastfm-secret-0000', quickConnect: true, downloadsEnabled: true, downloadsDir: 'E:\\Atomix downloads',
  downloadsCacheGb: 80, downloadQuality: '720', downloadOfflineDays: 30, downloadDeviceGb: 16, podcastCheckHours: 4, httpsMode: 'tailscale', httpsPort: 8443, requestUrl: 'http://10.0.0.20:5055',
};
const THEME_IDS = ['orbit', 'arctic', 'midnight'];
test('the Server form starts from the saved settings as its fields would hold them', () => {
  assert.deepEqual(serverValues(savedSettings, THEME_IDS), formValues);
  const recorded = JSON.parse(readFileSync(new URL('../devtools/fixtures/settings-server-payload.json', import.meta.url), 'utf8'));
  assert.deepEqual(serverPayload(serverValues(savedSettings, THEME_IDS)), recorded);
});
test('the Server form: a setting that is missing starts as the field would show it', () => {
  const v = serverValues({}, THEME_IDS);
  // Text fields: empty (an input given nothing), so trimming works.
  for (const k of ['serverName', 'loginMessage', 'tmdbApiKey', 'metadataLanguage', 'vaapiDevice', 'downloadsDir', 'castBaseUrl', 'lastfmApiKey', 'lastfmSecret']) assert.strictEqual(v[k], '', k);
  // Number fields: today's fallbacks, else empty (Number('') is 0, as today).
  assert.deepEqual([v.scanIntervalMinutes, v.remoteSyncHours, v.thumbCacheMB, v.maxTranscodes, v.podcastCheckHours], ['', '6', '2048', '', '6']);
  assert.deepEqual([v.downloadsCacheGb, v.downloadOfflineDays, v.downloadDeviceGb], ['50', '30', '20']);
  // Choices: a value no option has is the first option, as a select shows it.
  assert.deepEqual([v.defaultTheme, v.ratingCountry, v.hwAccel, v.x264Preset, v.defaultQuality], ['orbit', 'NZ', 'none', 'ultrafast', 'original']);
  assert.deepEqual([v.maxSoftwareHeight, v.pickerIdleMinutes, v.downloadQuality], ['1080', '30', '720']);
  // Switches: off unless on, or on unless off, as today.
  assert.deepEqual([v.transcodingEnabled, v.previewsEnabled, v.introDetection], [false, false, false]);
  assert.deepEqual([v.cardClips, v.communityTimestamps, v.onlineTrailers, v.onlineLyrics, v.quickConnect, v.downloadsEnabled, v.castEnabled], [true, true, true, true, true, true, true]);
  const p = serverPayload(v);
  assert.equal(p.serverName, 'Atomix');
  assert.equal(p.metadataLanguage, 'en-US');
  assert.strictEqual(p.scanIntervalMinutes, 0);
  // null, false, odd text: what an input given that holds.
  const odd = serverValues({ serverName: null, loginMessage: false, scanIntervalMinutes: 'soon', maxTranscodes: '3', tmdbApiKey: 'a\nb', defaultTheme: 'gone', hwAccel: 'qsv' }, []);
  assert.deepEqual([odd.serverName, odd.loginMessage, odd.scanIntervalMinutes, odd.maxTranscodes, odd.tmdbApiKey, odd.defaultTheme, odd.hwAccel], ['', '', '', '3', 'ab', '', 'qsv']);
});
test('the Server form\'s choices', () => {
  assert.deepEqual(RATING_COUNTRIES.map(([v]) => v), ['NZ', 'AU', 'GB', 'IE', 'US', 'CA']);
  assert.deepEqual(HW_ACCEL.map(([id, label, enc]) => hwLabel(id, label, enc, ['h264_nvenc'])), [
    ['none', 'None — CPU (libx264)'],
    ['nvenc', 'NVIDIA NVENC'],
    ['qsv', 'Intel Quick Sync (not detected)'],
    ['vaapi', 'VAAPI (Linux Intel/AMD) (not detected)'],
    ['amf', 'AMD AMF (Windows) (not detected)'],
    ['videotoolbox', 'Apple VideoToolbox (not detected)'],
  ]);
  assert.deepEqual(PRESETS.map(([v]) => v), ['ultrafast', 'superfast', 'veryfast', 'faster', 'fast', 'medium']);
  assert.deepEqual(SOFTWARE_HEIGHTS, [[720, '720p'], [1080, '1080p'], [1440, '1440p'], [2160, '2160p (4K)']]);
  assert.deepEqual(PICKER_IDLE.map(([v]) => v), ['15', '30', '60', '240', '0']);
  assert.deepEqual(QUALITIES.map(([v]) => v), ['original', '1080', '720', '480']);
  assert.deepEqual(DOWNLOAD_QUALITIES, [['480', '480p (smallest)'], ['720', '720p'], ['1080', '1080p (largest)']]);
});
test('the Server tab\'s other answers: the encoders and the web apps', () => {
  assert.deepEqual(serverEncoders({ tools: { encoders: ['libx264'] } }), ['libx264']);
  assert.deepEqual(serverEncoders({ tools: { encoders: [] } }), []); // ffmpeg not found
  for (const bad of [null, {}, { tools: null }, { tools: {} }, { tools: { encoders: 'libx264' } }, []]) assert.throws(() => serverEncoders(bad), LoadProblem, JSON.stringify(bad));
  const apps = [{ id: 1, name: 'Router', url: 'http://10.0.0.1', kids: false, image: null }];
  assert.equal(asWebApps(apps), apps);
  assert.deepEqual(asWebApps([]), []);
  for (const bad of [null, {}, [null], ['Router']]) assert.throws(() => asWebApps(bad), LoadProblem, JSON.stringify(bad));
});
test('what the cast devices list shows for an answer', () => {
  const devices = [{ id: 'cc:1', name: 'Lounge TV', kind: 'chromecast', model: null, busy: false }];
  assert.deepEqual(castAnswer({ enabled: true, devices }), { devices });
  assert.deepEqual(castAnswer({ enabled: true, devices: [] }), { devices: [] });
  assert.deepEqual(castAnswer({ enabled: false, devices: [] }), { off: true });
  assert.deepEqual(castAnswer({ error: 'The database is busy.' }), { error: 'The database is busy.' });
  // Not an answer the list can draw: nothing is drawn (today's list was left empty by the exception).
  for (const bad of [null, 'x', [], { enabled: true }, { enabled: true, devices: [null] }, { enabled: true, devices: [{ name: 'No id' }] }]) assert.equal(castAnswer(bad), null, JSON.stringify(bad));
});
