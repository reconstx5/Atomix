// Settings' behaviour on the made-up Settings data (settings-fixtures.mjs), through what a person can reach (roles,
// labels, text, the address and the requests the page makes), never the screen's own parts, so the same checks could
// run on the page before the move to Preact and on the Preact page. Prints PASS/FAIL lines and ALL PASS; exit 1 on a
// FAIL. Desktop (1366×900) on Midnight and Orbit; the `phone` leg on Orbit at 390×844; the `rail` leg
// at TV and phone size too (its remote checks, and one on Arctic Side for a side menu).
//   BASE=http://localhost:8800 node devtools/settings-fn.mjs [tabs address rail appearance menu profile household libraries users plugins server savebar live dashboard activity fail leaks phone]
// THEMES=midnight narrows the desktop legs. RECORD=1 writes fixtures/settings-server-payload.json from the page (the
// Server tab's untouched save) instead of comparing with it.
// Checks named "(new)" describe what the Preact page does that the page before it did not (a failed load shown inside
// the tab, focus kept after an in-place reload and across the Dashboard's refresh, a failed read after an action kept
// quiet); they failed on the page before the move. The other checks written during the move passed on both. The checks
// added after the old page was removed (wrong-shaped answers, the Server cards loading with the page, the Dashboard on
// a slow link, a failed reload, the wait before "Can't reach") have only ever run on the Preact page.
// Prefs: each leg reads the profile's prefs and display name first and puts them back at the end (PATCH /api/me is the
// only write that reaches the server; everything else is answered by the fixtures).
import fs from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { open, check, failed } from './lib.mjs';
import { BASE, guardBase, routeSettings, FIXED_NOW } from './settings-fixtures.mjs';
import { movePinned } from '../public/js/appearance-rules.js';
import { ACCENT_SWATCHES, clampAccent, onAccent } from '../public/js/tint.js';
import { SECTIONS } from '../public/js/settings-rules.js';

guardBase();
const ALL = ['tabs', 'address', 'rail', 'appearance', 'menu', 'profile', 'household', 'libraries', 'users', 'plugins', 'server', 'savebar', 'live', 'dashboard', 'activity', 'fail', 'leaks', 'phone'];
const LEGS = process.argv.slice(2).length ? process.argv.slice(2) : ALL;
const THEMES = (process.env.THEMES || 'midnight,orbit').split(',');
const PAYLOAD = new URL('./fixtures/settings-server-payload.json', import.meta.url);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const started = Date.now();

const PEOPLE = { admin: { user: 'dallas' }, viewer: { user: 'guest', profile: 'guest' }, kids: { user: 'guest', profile: 'Kids' } };
// Every pref a leg may change, put back afterwards.
const PREFS = ['theme', 'reduceMotion', 'accent', 'glass', 'reduceEffects', 'oled', 'contrast', 'textScale', 'cardPreviews', 'pinnedLibraries', 'quality', 'subtitleSize', 'subtitleLanguage', 'audioLanguage', 'autoplayNext', 'skipIntros', 'levelVolume', 'spokenBack', 'spokenForward'];
const TAB_IDS = { Profile: 'profile', Household: 'profiles', Dashboard: 'dashboard', Libraries: 'libraries', Users: 'users', Plugins: 'plugins', 'Live TV': 'live', Activity: 'activity', Settings: 'server' };
const ADMIN_TABS = Object.keys(TAB_IDS);
// Browser noise for an answer the check made fail on purpose (not the page's own logging).
const NETWORK_NOISE = /Failed to load resource/;

/**
 * In every page, before the app: the tab has already picked its profile (no "Who's watching?"), each toast is noted
 * (window.__toasts) and, with `timers`, every pending setTimeout/setInterval is counted with where it was made.
 */
function instrument({ gateId, gateNow, timers }) {
  try {
    sessionStorage.setItem('atomix-gate', JSON.stringify({ profileId: gateId, lastActive: gateNow ?? Date.now() }));
  } catch {}
  window.__toasts = [];
  new MutationObserver((list) => {
    for (const m of list) for (const n of m.addedNodes) if (n.nodeType === 1) for (const t of [n, ...n.querySelectorAll('.toast')]) if (t.classList.contains('toast')) window.__toasts.push(t.textContent);
  }).observe(document, { childList: true, subtree: true });
  if (!timers) return;
  const pending = new Map();
  const made = [];
  const [st, si, ct, ci] = [window.setTimeout, window.setInterval, window.clearTimeout, window.clearInterval];
  const where = () => (new Error().stack || '').split('\n').slice(3).join('\n'); // from the caller of the wrapper on
  window.setTimeout = function (fn, ms, ...args) {
    const stack = where();
    const id = st.call(window, (...a) => {
      pending.delete(id);
      return typeof fn === 'function' ? fn(...a) : undefined;
    }, ms, ...args);
    pending.set(id, { kind: 'timeout', ms, stack });
    made.push(stack);
    return id;
  };
  window.setInterval = function (fn, ms, ...args) {
    const stack = where();
    const id = si.call(window, fn, ms, ...args);
    pending.set(id, { kind: 'interval', ms, stack });
    made.push(stack);
    return id;
  };
  window.clearTimeout = function (id) {
    pending.delete(id);
    return ct.call(window, id);
  };
  window.clearInterval = function (id) {
    pending.delete(id);
    return ci.call(window, id);
  };
  // Settings' own code: views/settings*.js and the form pieces it is built from.
  const settings = (s) => /\/js\/(views\/settings[\w-]*|ui\/forms|settings-rules|field-store)\.js/.test(s);
  window.__timers = () => {
    const all = [...pending.values()];
    return {
      timeouts: all.filter((t) => t.kind === 'timeout').length,
      intervals: all.filter((t) => t.kind === 'interval').length,
      settings: all.filter((t) => settings(t.stack)).map((t) => `${t.kind} ${t.ms} ms at ${t.stack.split('\n')[0].trim()}`),
      settingsMade: made.filter(settings).length,
    };
  };
  // Listeners on the long-lived targets (window, document, <html>, <body>, media queries): added minus removed, by
  // target, type, function and capture; a `once` listener leaves the count when it fires, a `signal` one when aborted.
  const live = new Map();
  let ids = 0;
  let addedBySettings = 0;
  const idOf = new WeakMap();
  const keyOf = (target, type, fn, options) => {
    if (!idOf.has(target)) idOf.set(target, ++ids);
    if (!idOf.has(fn)) idOf.set(fn, ++ids);
    const capture = typeof options === 'boolean' ? options : Boolean(options?.capture);
    return `${idOf.get(target)}|${type}|${idOf.get(fn)}|${capture}`;
  };
  const kept = (t) => t === window || t === document || t === document.documentElement || t === document.body || (typeof MediaQueryList !== 'undefined' && t instanceof MediaQueryList);
  const name = (t) => (t === window ? 'window' : t === document ? 'document' : t === document.documentElement ? 'html' : t === document.body ? 'body' : `media ${t.media}`);
  const add = EventTarget.prototype.addEventListener;
  const remove = EventTarget.prototype.removeEventListener;
  // A listener's whole stack (not the usual 10 frames), so one added by a shared helper deep under Settings code is
  // still seen as Settings'.
  const deepWhere = () => {
    const limit = Error.stackTraceLimit;
    Error.stackTraceLimit = 100;
    try {
      return (new Error().stack || '').split('\n').slice(3).join('\n'); // from the caller of the wrapper on
    } finally {
      Error.stackTraceLimit = limit;
    }
  };
  EventTarget.prototype.addEventListener = function (type, fn, options) {
    if (fn && kept(this)) {
      const key = keyOf(this, type, fn, options);
      if (!live.has(key)) {
        const stack = deepWhere();
        if (settings(stack)) addedBySettings++;
        live.set(key, { target: name(this), type, stack });
        if (options?.once) add.call(this, type, () => live.delete(key), { once: true, capture: Boolean(options.capture) });
        options?.signal?.addEventListener?.('abort', () => live.delete(key), { once: true });
      }
    }
    return add.call(this, type, fn, options);
  };
  EventTarget.prototype.removeEventListener = function (type, fn, options) {
    if (fn && kept(this)) live.delete(keyOf(this, type, fn, options));
    return remove.call(this, type, fn, options);
  };
  window.__listeners = () => {
    const all = [...live.values()];
    return {
      count: all.length,
      settingsMade: addedBySettings,
      list: all.map((l) => `${l.target} ${l.type} at ${l.stack.split('\n')[0].trim()}`),
      settings: all.filter((l) => settings(l.stack)).map((l) => `${l.target} ${l.type} at ${l.stack.split('\n')[0].trim()}`),
    };
  };
}

/** Track a page: its API requests (all, and those still on their way) and its errors. */
function watch(s, page) {
  page.__inflight = new Set();
  page.on('request', (r) => {
    if (!/\/api\//.test(r.url())) return;
    page.__inflight.add(r);
    const u = new URL(r.url());
    s.requests.push({ method: r.method(), path: u.pathname + u.search, body: r.method() === 'GET' ? null : (() => { try { return r.postDataJSON(); } catch { return r.postData(); } })() });
  });
  page.on('requestfinished', (r) => page.__inflight.delete(r));
  page.on('requestfailed', (r) => page.__inflight.delete(r));
  if (page !== s.page) {
    page.on('pageerror', (e) => s.errors.push(String(e)));
    page.on('console', (m) => m.type() === 'error' && s.errors.push(m.text()));
  }
}

/** A signed-in browser for `who`, its look prefs set to a known start, with the fixtures on its page. */
async function start(theme, { who = 'admin', width = 1366, height = 900, phone = false, variant = {}, clock = 'fixed', timers = false, prefs = {} } = {}) {
  const person = PEOPLE[who];
  const s = await open({ width, height, theme, user: person.user, profile: person.profile, serviceWorkers: 'block', reducedMotion: 'reduce', isMobile: phone, hasTouch: phone });
  s.who = who;
  s.requests = [];
  const me = await (await s.context.request.get(`${BASE}/api/me`)).json();
  s.saved = { prefs: Object.fromEntries(PREFS.map((k) => [k, me.profile?.prefs?.[k] ?? null])), displayName: me.user.displayName };
  await s.context.request.patch(`${BASE}/api/me`, { data: { prefs: { reduceMotion: true, ...prefs } } });
  s.status = await (await s.context.request.get(`${BASE}/api/status`)).json();
  await s.context.addInitScript(instrument, { gateId: s.status.profile.id, gateNow: clock === 'real' ? null : FIXED_NOW, timers });
  s.clock = clock;
  await preparePage(s, s.page, variant);
  return s;
}
async function preparePage(s, page, variant = {}) {
  watch(s, page);
  if (s.clock === 'fixed') await page.clock.setFixedTime(FIXED_NOW);
  if (s.clock === 'install') await page.clock.install({ time: FIXED_NOW });
  const { sent } = await routeSettings(page, variant);
  page.__sent = sent;
  return page;
}
/** Put back the prefs and display name the leg found. */
async function restore(s) {
  await s.context.request.patch(`${BASE}/api/me`, { data: { prefs: s.saved.prefs, displayName: s.saved.displayName } }).catch(() => {});
}

/** Wait until no API request has been on its way for `quiet` ms, and nothing in main says it is loading. */
async function settle(page, quiet = 300, max = 8000) {
  const t0 = Date.now();
  let last = Date.now();
  while (Date.now() - last < quiet && Date.now() - t0 < max) {
    await sleep(50);
    if (page.__inflight.size) last = Date.now();
  }
  await page.waitForFunction(() => !/Loading stats|Looking for devices/.test(document.querySelector('main')?.innerText || ''), null, { timeout: 4000 }).catch(() => {});
  await sleep(100);
}
/** Mark what main shows now, so pageChanged() can tell when the router has put up the next page. */
const markPage = (page) => page.evaluate(() => { const c = document.querySelector('main')?.firstElementChild; if (c) c.__old = true; });
const pageChanged = (page, timeout = 8000) => page.waitForFunction(() => { const c = document.querySelector('main')?.firstElementChild; return c && !c.__old && c.getAttribute('role') !== 'status'; }, null, { timeout, polling: 50 }).then(() => true, () => false);
/** Open the app at `hash` (a fresh load of the page). */
async function load(page, hash) {
  if (page.url() !== 'about:blank') await page.goto('about:blank'); // a new load, not a hash change
  await page.goto(`${BASE}/${hash}`);
  await page.keyboard.press('Escape').catch(() => {}); // end the splash
  await page.waitForFunction(() => !document.querySelector('#splash:not([hidden])') || getComputedStyle(document.querySelector('#splash')).opacity === '0', null, { timeout: 8000 }).catch(() => {});
  await page.waitForFunction(() => { const c = document.querySelector('main')?.firstElementChild; return c && c.getAttribute('role') !== 'status' && document.querySelector('main h1'); }, null, { timeout: 10000 }).catch(() => {});
  await settle(page);
}
/** Move inside the app to `hash` and wait for that page. */
async function hashTo(page, hash, { wait = true } = {}) {
  await markPage(page);
  await page.evaluate((h) => { location.hash = h; }, hash.replace(/^#/, ''));
  if (!wait) return;
  await pageChanged(page);
  await settle(page);
}
/** Go to a section of the tab that is up (its address, as its link in the rail does) and wait until it shows. */
async function section(page, tab, id) {
  const hash = `#/settings/${tab}/${id}`;
  const name = SECTIONS[tab].find((s) => s.id === id).name;
  await page.evaluate((h) => { location.hash = h; }, hash.slice(1));
  await until(page, (name) => [...document.querySelectorAll('main h2')].some((h) => h.checkVisibility() && h.textContent.trim() === name), name);
  await settle(page);
}
const until = (page, fn, arg, timeout = 5000) => page.waitForFunction(fn, arg, { timeout, polling: 50 }).then(() => true, () => false);
const hashNow = (page) => page.evaluate(() => location.hash);
const isFocused = (loc) => loc.evaluate((el) => el === document.activeElement).catch(() => false);
const focusText = (page) => page.evaluate(() => { const a = document.activeElement; return a ? `${a.tagName.toLowerCase()} "${(a.getAttribute('aria-label') || a.labels?.[0]?.textContent || a.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 50)}"` : 'nothing'; });
const toastCount = (page) => page.evaluate(() => window.__toasts.length);
const toastSince = (page, n, text, timeout = 4000) => until(page, ([n, text]) => window.__toasts.slice(n).some((t) => t.includes(text)), [n, text], timeout);
const mainText = (page) => page.evaluate(() => document.querySelector('main')?.innerText || '');
const tabBar = (page) => page.locator('main nav[aria-label="Settings sections"]');
const sentOf = (page, method, re) => page.__sent.filter((x) => x.method === method && re.test(x.path));

/** The body of the next PATCH /api/me that `action` causes (null if none within `timeout`), once its answer is in. */
async function patchOf(page, action, timeout = 5000) {
  const resp = page.waitForResponse((r) => r.request().method() === 'PATCH' && new URL(r.url()).pathname === '/api/me', { timeout }).catch(() => null);
  await action();
  const r = await resp;
  return r ? r.request().postDataJSON() : null;
}
/** Use a control from the keyboard: focus it, then Enter (buttons) or Space (switches). */
async function press(loc, key = 'Enter') {
  await loc.focus();
  await loc.page().keyboard.press(key);
}
/** The panel: the innermost section with this heading (a card's own, or its section's when it is alone there). */
const panel = (page, name) => page.locator('main section').filter({ has: page.getByRole('heading', { name, exact: typeof name === 'string' }) }).last();
/** A row's action: the labelled button ("Delete Kids") on a wide layout, else from the row's "More options for …" sheet. */
async function rowAct(page, name, label) {
  const wide = page.getByRole('button', { name: `${label} ${name}`, exact: true });
  if (await wide.isVisible().catch(() => false)) return press(wide);
  await press(page.getByRole('button', { name: `More options for ${name}`, exact: true }));
  const item = page.locator('dialog[open]').getByRole('button', { name: label, exact: true });
  await item.waitFor({ timeout: 4000 });
  await press(item);
}
/** The actions a row offers (wide buttons, or the items of its sheet). */
async function rowActions(page, name) {
  const wide = page.locator('main button[aria-label$=" ' + name.replace(/"/g, '\\"') + '"]');
  const shown = [];
  for (const b of await wide.all()) {
    const label = await b.getAttribute('aria-label');
    if (!label.startsWith('More options for ') && (await b.isVisible())) shown.push(label.slice(0, -name.length - 1));
  }
  if (shown.length) return shown;
  const more = page.getByRole('button', { name: `More options for ${name}`, exact: true });
  if (!(await more.isVisible().catch(() => false))) return [];
  await more.click();
  await page.locator('dialog[open] .sheet').waitFor({ timeout: 4000 }).catch(() => {});
  const items = await page.locator('dialog[open]').getByRole('button').allInnerTexts();
  await page.keyboard.press('Escape');
  await until(page, () => !document.querySelector('dialog[open]'), null, 2000);
  return items.map((t) => t.trim()).filter((t) => t && t !== 'Close');
}
const dialog = (page, name) => page.getByRole('dialog', { name, exact: true });
/** Answer GETs of `path` (exactly) on `page` with `fn(route)` until the returned function is called. */
async function override(page, path, fn, method = 'GET') {
  const re = new RegExp(`^${BASE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}${path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\?.*)?$`);
  const handler = (route) => (route.request().method() === method ? fn(route) : route.fallback());
  await page.route(re, handler);
  return () => page.unroute(re, handler);
}
const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
// The four ways a request can fail (the `fail` leg; the requests whose failure a tab shrugs off): [answer, sentence].
const ANSWERS = {
  null: [(route) => json(route, null), (what) => `Atomix didn't get ${what} from the server. Try again in a moment.`],
  empty: [(route) => route.fulfill({ status: 200, contentType: 'application/json', body: '' }), (what) => `Atomix didn't get ${what} from the server. Try again in a moment.`],
  500: [(route) => json(route, { error: 'The database is busy.' }, 500), () => 'The database is busy. Trying again is safe.'],
  network: [(route) => route.abort('failed'), () => "The server didn't answer. Check that Atomix is still running, then try again."],
};
/** Drop the "Failed to load resource" lines a case caused on purpose (from index `from` on); every other error stays. */
const forgiveNoise = (s, from) => {
  const kept = s.errors.slice(from).filter((e) => !NETWORK_NOISE.test(e));
  s.errors.length = from;
  s.errors.push(...kept);
};
const didntGet = (what) => `Atomix didn't get ${what} from the server. Try again in a moment.`;

/** Run one leg in its own browser; then no console errors (unless `allow` matches them), and the prefs put back. */
async function leg(label, theme, opts, fn) {
  const { allow, noErrorCheck, ...rest } = opts;
  let s;
  try {
    s = await start(theme, rest);
  } catch (e) {
    check(`${label} [${theme}]: started`, false, String(e.message || e));
    return;
  }
  const ok = (name, pass, detail) => check(`${label} [${theme}]: ${name}`, pass, detail);
  try {
    await fn(s, ok);
  } catch (e) {
    ok('ran to the end', false, String(e.stack || e).split('\n').slice(0, 3).join(' | '));
  }
  await restore(s);
  if (!noErrorCheck) {
    const errs = s.errors.filter((e) => !(allow && allow.test(e))).map((e) => e.split('\n')[0]);
    ok('no console errors', !errs.length, errs.slice(0, 4).join(' | '));
  }
  await s.browser.close();
}

const desktop = (name) => (LEGS.includes(name) ? THEMES : []);

// ---------------- tabs: who sees what, the redirect, the title ----------------
for (const theme of desktop('tabs')) {
  await leg('tabs: admin', theme, {}, async (s, ok) => {
    const { page } = s;
    await load(page, '#/settings/profile');
    const names = await tabBar(page).getByRole('link').allInnerTexts();
    ok('9 tabs in order', JSON.stringify(names.map((n) => n.trim())) === JSON.stringify(ADMIN_TABS), names.join(', '));
    ok('the heading is "Settings"', (await page.locator('main h1').innerText()).trim() === 'Settings');
    for (const label of ADMIN_TABS) {
      await hashTo(page, `#/settings/${TAB_IDS[label]}`);
      const title = await page.title();
      const current = await tabBar(page).locator('[aria-current="page"]').allInnerTexts();
      const want = { Profile: 'Appearance · Profile', Settings: 'General · Server settings' }[label] || label; // a tab with a rail: its first section
      ok(`${label}: the title starts with "${want}" and only its tab is aria-current="page"`, title.startsWith(`${want} · `) && current.length === 1 && current[0].trim() === label, `${title} | ${current.join(', ')}`);
    }
    // S01-01: the two groups, by name and by what each holds; the Server tab's own name.
    const groups = () => tabBar(page).getByRole('group').evaluateAll((list) => list.map((g) => [document.getElementById(g.getAttribute('aria-labelledby'))?.checkVisibility() && document.getElementById(g.getAttribute('aria-labelledby')).textContent, [...g.querySelectorAll('a')].map((a) => a.textContent.trim())]));
    const held = await groups();
    ok('two groups, their names showing: You (Profile, Household) and Server (the other 7)', isDeepStrictEqual(held, [['You', ADMIN_TABS.slice(0, 2)], ['Server', ADMIN_TABS.slice(2)]]), JSON.stringify(held));
    ok('the last tab says "Settings" and is named "Server settings"', (await tabBar(page).getByRole('link', { name: 'Server settings', exact: true }).innerText()).trim() === 'Settings' && (await tabBar(page).getByRole('link', { name: 'Settings', exact: true }).count()) === 0);
    const bar = await page.evaluate(() => {
      const box = (sel) => document.querySelector(sel).getBoundingClientRect();
      const tabs = [...document.querySelectorAll('main nav[aria-label="Settings sections"] a')].map((a) => a.getBoundingClientRect());
      const cur = document.querySelector('main nav[aria-label="Settings sections"] [aria-current="page"]');
      return { tops: new Set(tabs.map((r) => Math.round(r.top))).size, under: box('main h1').bottom <= tabs[0].top, over: tabs[0].bottom <= box('main nav[aria-label="Server settings"]').top + 1, line: getComputedStyle(cur, '::after').borderBottom, accent: (() => { const p = document.createElement('i'); p.style.color = 'var(--accent)'; document.body.append(p); const c = getComputedStyle(p).color; p.remove(); return c; })() };
    });
    ok('the tab bar is one row between the heading and the rail, the current tab underlined 3 px in the accent', bar.tops === 1 && bar.under && bar.over && bar.line === `3px solid ${bar.accent}`, JSON.stringify(bar));
    await page.evaluate(async () => { const app = await import('/js/app.js'); app.state.live = { ...app.state.live, enabled: false }; app.refreshView(); });
    await until(page, () => document.querySelectorAll('main nav[aria-label="Settings sections"] a').length === 8);
    ok('with Live TV off: 8 tabs, no Live TV', isDeepStrictEqual((await groups()).flatMap((g) => g[1]), ADMIN_TABS.filter((t) => t !== 'Live TV')), JSON.stringify(await groups()));
  });
  for (const who of ['viewer', 'kids']) {
    await leg(`tabs: ${who}`, theme, { who }, async (s, ok) => {
      const { page } = s;
      await load(page, '#/settings');
      ok('the heading is "Profile"', (await page.locator('main h1').innerText()).trim() === 'Profile');
      if (who === 'viewer') {
        const names = await tabBar(page).getByRole('link').allInnerTexts();
        ok('2 tabs: Profile, Household, with no group label', names.map((n) => n.trim()).join() === 'Profile,Household' && (await tabBar(page).getByRole('group').count()) === 0 && (await tabBar(page).innerText()).replace(/\s+/g, ' ').trim() === 'Profile Household', names.join(', '));
      } else {
        ok('no tab bar', (await tabBar(page).count()) === 0);
        await section(page, 'profile', 'account').catch(() => {});
        ok('its Account section is called "Profile"', (await page.locator('main h2').allInnerTexts()).join() === 'Profile' && (await page.title()).startsWith('Profile · Profile · '), await page.title());
        ok('the Profile card says "Kids profile"', await panel(page, 'Profile').getByText('Kids profile', { exact: true }).isVisible().catch(() => false));
      }
      await load(page, '#/settings');
      ok('the title starts with "Appearance · Profile"', (await page.title()).startsWith('Appearance · Profile · '), await page.title());
      for (const tab of ['server', 'users', 'dashboard']) {
        const n = s.requests.length;
        await load(page, `#/settings/${tab}`);
        await until(page, () => location.hash === '#/settings', null, 3000);
        await settle(page);
        const admin = s.requests.slice(n).filter((r) => /^\/api\/(admin\/|users\b|servers\b)/.test(r.path));
        ok(`#/settings/${tab} ends on #/settings with no admin request`, (await hashNow(page)) === '#/settings' && !admin.length, `${await hashNow(page)} | ${admin.map((r) => r.path).join(', ')}`);
      }
    });
  }
}

// ---------------- address (S01-02, S01-03, S01-12): every row of the Address table, Back and reload, the in-place switch ----------------
/** What the page shows of the address: the hash, the title, the section's visible heading(s), the rail's current item. */
const placeNow = (page) => page.evaluate(() => {
  const shown = (el) => el.checkVisibility() && !el.closest('.visually-hidden');
  const text = (sel) => [...document.querySelectorAll(sel)].filter(shown).map((e) => e.textContent.trim());
  return { hash: location.hash, title: document.title, h1: text('main h1'), h2: text('main h2'), rail: text('main nav a[href^="#/settings/"][href*="/"][data-section]').length, current: [...document.querySelectorAll('main a[data-section][aria-current="page"]')].map((a) => a.dataset.section), back: text('main a').find((t) => t.startsWith('‹')) || null };
});
/** Mark the tab's own element (what a remount would replace) and count API requests from here; the function returned tells. */
async function watchTab(s, page) {
  await page.evaluate(() => { document.querySelector('main section[aria-labelledby]').__mark = true; document.querySelector('main section[aria-labelledby] h2').__mark = true; });
  const n = s.requests.length;
  return async () => ({ kept: await page.evaluate(() => Boolean(document.querySelector('main section[aria-labelledby]')?.__mark && document.querySelector('main section[aria-labelledby] h2')?.__mark)), asked: s.requests.slice(n).filter((r) => r.path !== '/api/cast/sessions/current').map((r) => `${r.method} ${r.path}`) }); // the app's own 5 s poll aside
}
for (const theme of desktop('address')) {
  await leg('address: desktop', theme, {}, async (s, ok) => {
    const { page } = s;
    const lands = async (from, want, what) => {
      await load(page, from);
      await sleep(200);
      const p = await placeNow(page);
      ok(`${from}: ${what}`, Object.entries(want).every(([k, v]) => isDeepStrictEqual(p[k], v)) , JSON.stringify(p));
      return p;
    };
    await lands('#/settings', { hash: '#/settings', h2: ['Appearance'], current: ['appearance'], rail: 9 }, 'the first tab, its first section');
    await lands('#/settings/profile', { hash: '#/settings/profile', h2: ['Appearance'], current: ['appearance'] }, 'Appearance, the address as typed');
    await lands('#/settings/server', { hash: '#/settings/server', h2: ['General'], current: ['general'], rail: 11 }, 'General, the address as typed');
    await lands('#/settings/profile/nope', { hash: '#/settings/profile', h2: ['Appearance'] }, 'an unknown section goes to the tab');
    await lands('#/settings/server/appearance', { hash: '#/settings/server', h2: ['General'] }, "another tab's section goes to the tab");
    await lands('#/settings/users/general', { hash: '#/settings/users', rail: 0, current: [] }, 'a section on a tab without a rail goes to the tab');
    await lands('#/settings/nothing/appearance', { hash: '#/settings', h2: ['Appearance'] }, 'an unknown tab goes to #/settings');
    for (const tab of ['profile', 'server']) {
      for (const x of SECTIONS[tab]) {
        const p = await lands(`#/settings/${tab}/${x.id}`, { hash: `#/settings/${tab}/${x.id}`, h2: [x.name], current: [x.id], back: null }, `"${x.name}", one heading, its rail item current`);
        const title = `${x.name} · ${tab === 'server' ? 'Server settings' : 'Profile'} · `;
        ok(`${tab}/${x.id}: the title starts "${title}"`, p.title.startsWith(title), p.title);
      }
    }
    // In place: from the rail, by the address, Back, and a reload. Sections whose cards ask nothing of their own.
    for (const [tab, a, b] of [['profile', 'appearance', 'playback'], ['server', 'general', 'downloads']]) {
      const name = (id) => SECTIONS[tab].find((x) => x.id === id).name;
      await load(page, `#/settings/${tab}/${a}`);
      const seen = await watchTab(s, page);
      const link = page.locator(`main a[data-section="${b}"]`);
      // Scrolled down first (or the checks below say nothing): the switch brings the section's top back. On a low window,
      // where General too is longer than the screen by enough.
      await page.setViewportSize({ width: 1366, height: 500 });
      await page.mouse.move(900, 400);
      await page.mouse.wheel(0, 2000);
      await sleep(150);
      const gone = await page.evaluate(() => Math.round(document.querySelector('main h2').getBoundingClientRect().top));
      await link.evaluate((a) => a.focus({ preventScroll: true }));
      ok(`${tab}: scrolled: the section's top is off screen before the switch`, gone < 0 && await page.evaluate(() => document.querySelector('main h2').getBoundingClientRect().top < 0), `${gone}`);
      await page.keyboard.press('Enter');
      await until(page, (t) => document.querySelector('main h2').textContent === t, name(b));
      let r = await seen();
      ok(`${tab}: ${name(a)} → ${name(b)} in place: 0 requests, the tab still mounted`, r.kept && !r.asked.length, JSON.stringify(r));
      ok(`${tab}: focus stays on the rail item`, await isFocused(link), await focusText(page));
      const top = await page.evaluate(() => Math.round(document.querySelector('main h2').getBoundingClientRect().top));
      ok(`${tab}: the section's top is on screen`, top >= 0 && top < 400, `${top}`);
      await page.setViewportSize({ width: 1366, height: 900 });
      ok(`${tab}: the title follows`, (await page.title()).startsWith(`${name(b)} · `), await page.title());
      ok(`${tab}: read out to a screen reader`, await until(page, (t) => [...document.querySelectorAll('[aria-live]')].some((e) => e.textContent.includes(t)), name(b), 2000));
      await page.goBack();
      ok(`${tab}: Back returns to ${name(a)}`, await until(page, (t) => document.querySelector('main h2').textContent === t, name(a)) && (await hashNow(page)) === `#/settings/${tab}/${a}`);
      r = await seen();
      ok(`${tab}: … in place, focus not lost to the page`, r.kept && !r.asked.length && await page.evaluate(() => document.activeElement !== document.body), JSON.stringify(r));
      await page.goForward();
      await until(page, (t) => document.querySelector('main h2').textContent === t, name(b));
      await page.reload();
      await until(page, (t) => document.querySelector('main h2')?.textContent === t, name(b), 10000);
      ok(`${tab}: a reload returns to ${name(b)}`, (await placeNow(page)).h2.join() === name(b));
      await settle(page);
      // Focus inside the section that goes: to the rail's current item.
      await section(page, tab, a);
      await page.locator('main section[aria-labelledby] :is(input, button):visible').first().focus();
      await page.goBack();
      await until(page, (t) => document.querySelector('main h2').textContent === t, name(b));
      ok(`${tab}: a focus in the section that went goes to the current rail item`, await isFocused(page.locator(`main a[data-section="${b}"]`)), await focusText(page));
    }
    // Typed values in Server survive a switch and are saved; an unknown section typed on the open tab goes back to it, in place.
    await load(page, '#/settings/server/general');
    await page.getByLabel('Server name', { exact: true }).fill('Kept across');
    const seen = await watchTab(s, page);
    await section(page, 'server', 'downloads');
    await page.evaluate(() => { location.hash = '/settings/server/nope'; });
    await until(page, () => location.hash === '#/settings/server' && document.querySelector('main h2').textContent === 'General');
    const r = await seen();
    ok('server: an unknown section typed on the open tab goes to #/settings/server in place, the name typed kept', (await hashNow(page)) === '#/settings/server' && r.kept && !r.asked.length && (await page.getByLabel('Server name', { exact: true }).inputValue()) === 'Kept across', JSON.stringify(r));
    // A save refused for a field in a section that isn't on the page: that section opens and the field has the focus.
    const rescan = page.getByLabel('Rescan every (minutes)', { exact: true });
    const saveChanges = page.getByRole('button', { name: 'Save changes', exact: true });
    await section(page, 'server', 'tasks');
    await rescan.fill('99999');
    await section(page, 'server', 'downloads');
    await saveChanges.click();
    ok('server: a refused save opens the section of the field it is about', await until(page, () => document.querySelector('main h2').textContent === 'Background tasks' && document.activeElement?.type === 'number') && !sentOf(page, 'PUT', /settings$/).length, await focusText(page));
    // Two fields refused: Background tasks' first. It shows: the browser points at it, and the page stays. Not: it opens.
    await section(page, 'server', 'downloads');
    await page.locator('input[name="downloadDeviceGb"]').fill('9999');
    await section(page, 'server', 'tasks');
    const focusedLabel = () => page.evaluate(() => document.activeElement?.labels?.[0]?.textContent.trim() || document.activeElement?.tagName);
    await saveChanges.focus();
    await page.keyboard.press('Enter');
    await sleep(400);
    ok('server: Background tasks showing, its field and a Downloads field both refused: it stays, its field focused', (await hashNow(page)) === '#/settings/server/tasks' && (await focusedLabel()) === 'Rescan every (minutes)' && !sentOf(page, 'PUT', /settings$/).length, `${await hashNow(page)} ${await focusedLabel()}`);
    await section(page, 'server', 'downloads');
    await saveChanges.focus();
    await page.keyboard.press('Enter');
    ok('… Downloads showing: Background tasks opens (its field comes first), that field focused', await until(page, () => document.querySelector('main h2').textContent === 'Background tasks' && document.activeElement?.labels?.[0]?.textContent.trim() === 'Rescan every (minutes)') && !sentOf(page, 'PUT', /settings$/).length, `${await hashNow(page)} ${await focusedLabel()}`);
    await rescan.fill('60');
    await saveChanges.focus();
    await page.keyboard.press('Enter');
    ok('… the first put right: the next save opens Downloads for the second', await until(page, () => document.querySelector('main h2').textContent === 'Downloads' && document.activeElement?.name === 'downloadDeviceGb') && !sentOf(page, 'PUT', /settings$/).length, `${await hashNow(page)} ${await focusedLabel()}`);
    ok('… and the browser says why', await page.locator('input[name="downloadDeviceGb"]').evaluate((e) => !e.validity.valid && e.validationMessage.length > 0));
    // A number the browser can't read, its section left: refused, the field asked for.
    await page.locator('input[name="downloadDeviceGb"]').fill('16');
    await section(page, 'server', 'tasks');
    await rescan.focus();
    await page.keyboard.press('Control+A');
    await page.keyboard.type('1e');
    await section(page, 'server', 'general');
    await saveChanges.click();
    ok('server: a number that is no number, in a section not on the page: refused, its section open, its field focused', await until(page, () => document.querySelector('main h2').textContent === 'Background tasks' && document.activeElement?.labels?.[0]?.textContent.trim() === 'Rescan every (minutes)' && !document.activeElement.validity.valid) && !sentOf(page, 'PUT', /settings$/).length, `${await hashNow(page)} ${await focusedLabel()}`);
    // A change of section while the tab is still loading.
    await load(page, '#/settings/profile');
    const offSlow = await override(page, '/api/admin/settings', async (route) => { await sleep(700); return route.fallback(); });
    await page.evaluate(() => { location.hash = '/settings/server'; });
    await sleep(200);
    await page.evaluate(() => { location.hash = '/settings/server/downloads'; });
    ok('a section chosen while the tab is loading is what shows', await until(page, () => document.querySelector('main section[aria-labelledby] h2')?.textContent === 'Downloads', null, 6000));
    await offSlow();
    await settle(page);
    // refreshView on a section: a full load, the section kept.
    const again = await watchTab(s, page);
    await page.evaluate(async () => (await import('/js/app.js')).refreshView());
    await settle(page);
    const r2 = await again();
    ok('refreshView() on a section loads the page again, on that section', !r2.kept && r2.asked.includes('GET /api/admin/settings') && (await placeNow(page)).h2.join() === 'Downloads', JSON.stringify(r2));
    // Last.fm's redirect names the tab only: the section that says how it went.
    await load(page, '#/settings/profile?lastfm=failed');
    ok("#/settings/profile?lastfm=failed opens Apps and scrobbling and says so", (await placeNow(page)).h2.join() === 'Apps and scrobbling' && await toastSince(page, 0, "Last.fm didn't connect. Try again."), JSON.stringify(await placeNow(page)));
    ok('… the address is then the section\'s own', (await hashNow(page)) === '#/settings/profile/apps', await hashNow(page));
    const said = await toastCount(page);
    const fm = await watchTab(s, page);
    await press(page.locator('main a[data-section="apps"]')); // the same item: no change of address
    await sleep(300);
    const same = await fm();
    await section(page, 'profile', 'playback');
    await page.goBack();
    await until(page, () => document.querySelector('main h2').textContent === 'Apps and scrobbling');
    await settle(page);
    ok('… the same item pressed, and Back to it, say nothing again; the tab stays mounted', same.kept && !same.asked.length && (await fm()).kept && (await toastCount(page)) === said && (await hashNow(page)) === '#/settings/profile/apps', `${JSON.stringify(same)} ${await hashNow(page)} ${(await toastCount(page)) - said} more`);
    // A section whose cards load for themselves keeps the tab mounted too (only its own requests are made).
    await load(page, '#/settings/profile/appearance');
    const own = await watchTab(s, page);
    await section(page, 'profile', 'stats');
    await section(page, 'profile', 'home');
    await section(page, 'profile', 'stats');
    const loads = await own();
    ok('profile: Stats and Home screen, which load themselves: the tab stays mounted, and only they ask', loads.kept && loads.asked.length > 0 && loads.asked.every((x) => /^GET \/api\/(me\/stats|home\/layout)/.test(x)), JSON.stringify(loads));
    // Across 860px and back: nothing breaks, what is typed stays.
    await load(page, '#/settings/server');
    await page.getByLabel('Server name', { exact: true }).fill('Resized');
    const sized = await watchTab(s, page);
    await page.setViewportSize({ width: 600, height: 900 });
    await sleep(300);
    const small = await placeNow(page);
    await page.setViewportSize({ width: 1366, height: 900 });
    await sleep(300);
    const wide = await placeNow(page);
    const r3 = await sized();
    ok('across 860px: the list, then General again, the tab mounted, the name typed kept, focus not lost', !small.h2.length && small.title.startsWith('Server settings · ') && wide.h2.join() === 'General' && wide.title.startsWith('General · Server settings · ') && r3.kept && (await page.getByLabel('Server name', { exact: true }).inputValue()) === 'Resized' && await page.evaluate(() => document.activeElement !== document.body), `${JSON.stringify(small)} ${JSON.stringify(wide)}`);
  });
  await leg('address: phone', theme, { width: 390, height: 844, phone: true }, async (s, ok) => {
    const { page } = s;
    for (const [tab, label] of [['profile', 'Profile'], ['server', 'Server settings']]) {
      await load(page, `#/settings/${tab}`);
      const list = await placeNow(page);
      ok(`#/settings/${tab}: the section list (${SECTIONS[tab].length} items, no section, none current)`, list.rail === SECTIONS[tab].length && !list.h2.length && !list.current.length && list.h1.join() === 'Settings' && list.hash === `#/settings/${tab}`, JSON.stringify(list));
      const seen = await watchTab(s, page);
      const x = SECTIONS[tab][tab === 'profile' ? 1 : 8];
      await page.locator(`main a[data-section="${x.id}"]`).click();
      await until(page, (t) => document.querySelector('main h2').textContent === t, x.name);
      const sec = await placeNow(page);
      ok(`… ${x.name}: alone on the screen, with Back "‹ ${label}"`, sec.h2.join() === x.name && !sec.rail && sec.back === `‹ ${label}` && !sec.h1.length && sec.hash === `#/settings/${tab}/${x.id}`, JSON.stringify(sec));
      ok('… focus on Back, not lost', await isFocused(page.locator('main a', { hasText: `‹ ${label}` })), await focusText(page));
      ok(`… Back is read as "${label}" (the ‹ is hidden from screen readers)`, await page.evaluate(() => document.querySelector('main a.set-back > span[aria-hidden="true"]')?.textContent === '‹'));
      await page.locator('main a', { hasText: `‹ ${label}` }).click();
      await until(page, () => document.querySelector('main a[data-section]'));
      ok('… Back: the list, the item just left focused', (await placeNow(page)).rail === SECTIONS[tab].length && await isFocused(page.locator(`main a[data-section="${x.id}"]`)), await focusText(page));
      const r = await seen();
      ok('… all of it in place: 0 requests, the tab still mounted', r.kept && !r.asked.length, JSON.stringify(r));
      await load(page, `#/settings/${tab}/${x.id}`);
      ok(`#/settings/${tab}/${x.id} opened by address: the section with Back`, (await placeNow(page)).back === `‹ ${label}`);
      await load(page, `#/settings/${tab}/nope`);
      ok(`#/settings/${tab}/nope goes to the list`, (await hashNow(page)) === `#/settings/${tab}` && (await placeNow(page)).rail === SECTIONS[tab].length);
    }
    await load(page, '#/settings');
    ok('#/settings: the first tab\'s list', (await placeNow(page)).rail === 9 && (await hashNow(page)) === '#/settings');
    await load(page, '#/settings/users/general');
    ok('#/settings/users/general goes to #/settings/users', (await hashNow(page)) === '#/settings/users' && (await placeNow(page)).rail === 0);
  });
}

// ---------------- rail (S01-07): one section, the rail beside it, the fade ----------------
for (const theme of desktop('rail')) {
  for (const [label, width, height] of [['desktop', 1366, 900], ['TV', 1917, 992]]) {
    await leg(`rail: ${label}`, theme, { width, height }, async (s, ok) => {
      const { page } = s;
      const tv = width >= 1600;
      for (const tab of ['profile', 'server']) {
        await load(page, `#/settings/${tab}`);
        const several = [];
        for (const x of SECTIONS[tab]) {
          await section(page, tab, x.id);
          const h2 = await page.evaluate(() => [...document.querySelectorAll('main section[aria-labelledby="set-sec-title"] h2')].filter((e) => e.checkVisibility()).map((e) => e.textContent));
          if (h2.join('|') !== x.name) several.push(`${x.id}: ${h2.join('|')}`);
        }
        ok(`${tab}: one visible h2 in the section column, in every section`, !several.length, several.join('; '));
        const links = page.locator(`main nav[aria-label="${tab === 'server' ? 'Server settings' : 'Profile'}"] a`);
        const told = await links.evaluateAll((list) => list.map((a) => ({ id: a.dataset.section, by: document.getElementById(a.getAttribute('aria-labelledby'))?.textContent, desc: document.getElementById(a.getAttribute('aria-describedby') || 'none')?.textContent || null, title: a.title || null, gap: a.previousElementSibling ? Math.round(a.getBoundingClientRect().top - a.previousElementSibling.getBoundingClientRect().bottom) : 0 })));
        const want = SECTIONS[tab].map((x) => ({ id: x.id, by: x.name, desc: x.sub || null, title: x.sub || null }));
        ok(`${tab}: each rail link is named by its section, described by its sub-label (its title too)`, isDeepStrictEqual(told.map(({ gap, ...r }) => r), want), JSON.stringify(told));
        const starts = SECTIONS[tab].map((x, i) => i > 0 && x.group !== SECTIONS[tab][i - 1].group);
        ok(`${tab}: a gap of 12 px more splits the groups`, told.slice(1).every((r, i) => r.gap === (starts[i + 1] ? 16 : 4)), told.map((r) => r.gap).join());
      }
      // The frame's measures, and the rail kept in view down a long section.
      await load(page, '#/settings/server/general');
      const box = (sel) => page.locator(sel).first().evaluate((e) => { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, width: Math.round(r.width) }; });
      const item = await box('main a[data-section="general"]');
      const sec = await box('main section[aria-labelledby="set-sec-title"]');
      ok(`the rail is ${tv ? 300 : 220} px, 32 px from the section (${tv ? 1000 : 760} px)`, item.width === (tv ? 300 : 220) && Math.round(sec.left - item.right) === 32 && sec.width === (tv ? 1000 : 760), JSON.stringify({ item, sec }));
      ok('the section starts at the rail\'s top, 24 px under the tab bar', Math.abs(item.top - sec.top) < 1.5 && Math.abs(sec.top - (await page.locator('main nav[aria-label="Settings sections"] a').first().evaluate((e) => e.getBoundingClientRect().bottom)) - 24) < 1.5, JSON.stringify({ item, sec }));
      await load(page, '#/settings/profile/appearance');
      await page.mouse.move(sec.left + 100, 700);
      await page.mouse.wheel(0, 700);
      await sleep(300);
      const down = await page.evaluate(() => ({ h2: document.querySelector('main h2').getBoundingClientRect().top, first: document.querySelector('main a[data-section="appearance"]').getBoundingClientRect().top, header: parseFloat(getComputedStyle(document.querySelector('.settings-layout')).getPropertyValue('--header-h')) || 0 }));
      ok('scrolled down a long section, the rail stays at the top, under the header', down.h2 < 0 && down.first >= down.header && down.first <= down.header + 24, JSON.stringify(down));
      // A tab bar wider than the window (a narrower one): the current tab is brought into view again.
      await load(page, '#/settings/server/general');
      const inBar = () => until(page, () => { const n = document.querySelector('main nav[aria-label="Settings sections"]'); const c = n.querySelector('[aria-current="page"]').getBoundingClientRect(); const b = n.getBoundingClientRect(); return n.scrollWidth > n.clientWidth && c.left >= b.left - 1 && c.right <= b.right + 1; }, null, 2000);
      await page.setViewportSize({ width: 900, height: 800 });
      ok('resized to 900 px: the row overflows and the Settings tab is in view', await inBar());
      await page.setViewportSize({ width, height });
      // A tab without a rail: from the left edge, at most 1000 px.
      await load(page, '#/settings/users');
      const list = await box('main .settings-content');
      const tabs = await box('main nav[aria-label="Settings sections"] a');
      ok('a tab without a rail starts under the first tab, at most 1000 px wide', Math.abs(list.left - tabs.left) < 1.5 && list.width <= 1000, JSON.stringify({ list, tabs }));
    });
  }
  await leg('rail: fade', theme, { prefs: { reduceMotion: false } }, async (s, ok) => {
    const { page } = s;
    await load(page, '#/settings/profile/appearance');
    // The section's own animations just after a switch (in the page: what a switch starts is read before it ends).
    const fades = (id) => page.evaluate(async (id) => {
      const sec = document.querySelector('main section[aria-labelledby="set-sec-title"]');
      const was = sec.querySelector('h2').textContent;
      location.hash = `/settings/profile/${id}`;
      for (let i = 0; i < 120 && sec.querySelector('h2').textContent === was; i++) await new Promise((r) => setTimeout(r, 2));
      const list = sec.getAnimations();
      const out = list.map((a) => ({ ms: a.effect.getTiming().duration, easing: a.effect.getTiming().easing, from: a.effect.getKeyframes()[0].opacity, to: a.effect.getKeyframes()[1].opacity }));
      return out;
    }, id);
    const none = await fades('playback');
    ok('reduced motion: a section appears at once', !none.length, JSON.stringify(none));
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    ok('(the page is at full motion now)', await until(page, () => document.documentElement.dataset.motion === 'full'));
    const full = await fades('listening');
    ok('full motion: the section fades in, opacity 0 to 1, 150 ms', full.length === 1 && full[0].ms === 150 && full[0].from === '0' && full[0].to === '1', JSON.stringify(full));
    await sleep(300);
    await fades('playback');
    const focused = await page.evaluate(() => { const sec = document.querySelector('main section[aria-labelledby="set-sec-title"]'); sec.querySelector('select, input, button').focus(); return { opacity: getComputedStyle(sec).opacity, running: sec.getAnimations().length }; });
    ok('a control focused while it fades: shown at once, its ring with it', focused.opacity === '1' && !focused.running, JSON.stringify(focused));
    await load(page, '#/settings/profile/appearance');
    const first = await page.evaluate(() => document.querySelector('main section[aria-labelledby="set-sec-title"]').getAnimations().length);
    ok('a page just loaded has no fade of its own', !first, String(first));
  });
}

// ---------------- rail: the remote (S01-04, S01-14): every row of screens/01 "Focus and keys" ----------------
// The page's controls are read here without nav.js: what shows, can be focused and is not one of a group's unchosen.
const PAGE_KEYS = () => {
  const SEL = 'a[href], button, input:not([type="hidden"]), select, textarea, [tabindex]';
  const shows = (e) => { const r = e.getBoundingClientRect(); return (r.width || r.height) && e.checkVisibility({ visibilityProperty: true }) && !e.closest('[hidden], [inert]') && !e.matches(':disabled') && e.getAttribute('tabindex') !== '-1'; };
  window.__controls = (sel) => [...document.querySelector(sel).querySelectorAll(SEL)].filter(shows);
  window.__name = (e) => (!e ? 'nothing' : e === document.body ? 'body' : `${e.tagName.toLowerCase()} "${(e.getAttribute('aria-label') || e.labels?.[0]?.textContent || e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40)}"`);
  window.__at = () => { const a = document.activeElement; const tab = a.closest('nav[aria-label="Settings sections"]'); return { name: window.__name(a), rail: a.closest('main a[data-section]')?.dataset.section || null, current: a.matches('main a[data-section][aria-current="page"]'), tab: tab ? (a.getAttribute('aria-current') === 'page' ? 'current' : 'other') : null, sec: Boolean(a.closest('main section')), menu: !a.closest('main') && a !== document.body }; };
};
const COLUMN = 'main section[aria-labelledby="set-sec-title"]';
const at = (page) => page.evaluate(() => window.__at());
const key = async (page, k) => { await page.keyboard.press(k); await sleep(30); return at(page); };
/** Focus the i-th control of `sel`; is the focus on it? */
const toNth = (page, sel, i) => page.evaluate(([sel, i]) => window.__controls(sel)[i]?.focus(), [sel, i]);
const isNth = (page, sel, i) => page.evaluate(([sel, i]) => document.activeElement === window.__controls(sel)[i], [sel, i]);
const railItem = (page, id) => page.locator(`main a[data-section="${id}"]`);
const openItem = async (page, id) => {
  await railItem(page, id).focus();
  await page.keyboard.press('Enter');
  await until(page, (id) => location.hash.endsWith(`/${id}`) && document.querySelector('main a[data-section][aria-current="page"]')?.dataset.section === id, id);
  await settle(page, 100);
};
for (const theme of desktop('rail')) {
  for (const [label, width, height] of [['desktop', 1366, 900], ['TV', 1917, 992]]) {
    await leg(`rail: keys ${label}`, theme, { width, height, prefs: { textScale: null } }, async (s, ok) => {
      const { page } = s;
      await page.addInitScript(PAGE_KEYS);
      // A page just drawn: any arrow goes to the section's first control; drawn while the remote is in use, it has it already.
      for (const [hash, sel, k] of [['#/settings', COLUMN, 'ArrowDown'], ['#/settings/profile/playback', COLUMN, 'ArrowLeft'], ['#/settings/server', COLUMN, 'ArrowUp'], ['#/settings/server/downloads', COLUMN, 'ArrowRight'], ['#/settings/users', 'main .settings-content', 'ArrowDown']]) {
        await load(page, hash);
        // (The first one seen now: once the focus is in the theme grid, its other cards can take it too.)
        const before = await page.evaluate((sel) => { window.__first = window.__controls(sel)[0]; return document.activeElement.matches('body, main'); }, sel);
        const now = await key(page, k);
        ok(`${hash} just drawn: ${k} goes to the first control`, before && (await page.evaluate(() => document.activeElement === window.__first)), `${before} ${now.name}`);
      }
      await load(page, '#/settings/profile/playback');
      await key(page, 'ArrowDown');
      for (const [tab, sel] of [['Users', 'main .settings-content'], ['Server settings', COLUMN]]) {
        await tabBar(page).getByRole('link', { name: tab, exact: true }).focus();
        await markPage(page);
        await page.keyboard.press('Enter');
        await pageChanged(page);
        await settle(page);
        ok(`the ${tab} tab opened with the remote starts on its first control`, await isNth(page, sel, 0), (await at(page)).name);
      }
      // Left from every control of every section: what is left of it on its line in the section, else the current rail
      // item; a text field keeps the key; pills pass it on at their first only.
      const firstPills = [];
      let pressed = 0;
      for (const tab of ['profile', 'server']) {
        await load(page, `#/settings/${tab}`);
        await key(page, 'ArrowDown');
        const wrong = [];
        for (const x of SECTIONS[tab]) {
          await section(page, tab, x.id);
          const n = await page.evaluate((c) => window.__controls(c).length, COLUMN);
          for (let i = 0; i < n; i++) {
            const c = await page.evaluate(([sel, i]) => {
              const all = window.__controls(sel);
              const e = all[i];
              e?.focus();
              if (!e || document.activeElement !== e) return null;
              const r = e.getBoundingClientRect();
              window.__e = e;
              window.__left = window.__controls(sel).filter((o) => { const b = o.getBoundingClientRect(); return o !== e && b.right <= r.left + r.width / 2 && Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top) > 0; });
              const group = e.closest('.kind-pills[role="radiogroup"]');
              return { name: window.__name(e), left: window.__left.length, pill: group ? [...group.children].indexOf(e) : null, value: e.value, stays: e.matches('textarea, input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="color"])') };
            }, [COLUMN, i]);
            if (!c) continue;
            const now = await key(page, 'ArrowLeft');
            pressed++;
            const on = await page.evaluate(() => ({ same: document.activeElement === window.__e, value: window.__e.value, left: window.__left.includes(document.activeElement), group: Boolean(window.__e.closest('[role="radiogroup"]')?.contains(document.activeElement)) }));
            if (c.pill === 0) firstPills.push(c.name);
            const good = c.stays ? on.same : c.pill > 0 ? on.group && !on.same : c.left ? on.left : now.current;
            if (c.value !== on.value) wrong.push(`${x.id}: ${c.name} changed its value`);
            if (!good) wrong.push(`${x.id}: ${c.name} → ${now.name}${c.left ? ' (something to its left)' : ''}`);
          }
        }
        ok(`${tab}: Left from every control: what is left of it in the section, else the current rail item; text fields keep it`, !wrong.length, `${wrong.length}: ${wrong.slice(0, 6).join('; ')}`);
      }
      ok('(Left was pressed on at least 60 controls, first pills among them)', pressed >= 60 && firstPills.length >= 1, `${pressed}, ${firstPills.join(', ')}`);
      // … the CURRENT item, from a control level with another one.
      await load(page, '#/settings/profile/appearance');
      const level = await page.evaluate((c) => {
        const items = () => [...document.querySelectorAll('main a[data-section]:not([aria-current])')].map((a) => a.getBoundingClientRect());
        return window.__controls(c).some((o) => {
          if (!o.matches('input[type="checkbox"]')) return false;
          o.focus();
          const r = o.getBoundingClientRect();
          return items().some((b) => Math.min(r.bottom, b.bottom) > Math.max(r.top, b.top));
        });
      }, COLUMN);
      const toCurrent = await key(page, 'ArrowLeft');
      ok('Left from a control level with another rail item: the current one', level && toCurrent.rail === 'appearance' && toCurrent.current, `${level} ${toCurrent.name}`);
      // Text fields, lists, sliders and pills keep Left and Right; Up and Down leave a field and a slider.
      await load(page, '#/settings/server/general');
      const field = page.getByLabel('Server name', { exact: true });
      await field.focus();
      await page.keyboard.press('End');
      for (const [k, where] of [['ArrowLeft', 'at its end'], ['ArrowRight', 'at its end'], ['Home', ''], ['ArrowLeft', 'at its start']]) {
        await key(page, k);
        if (where) ok(`${k} in a text field (${where}) stays in it`, await isFocused(field), await focusText(page));
      }
      const walk = [];
      for (let i = 0; i < 3; i++) walk.push((await key(page, 'ArrowDown')).sec);
      for (let i = 0; i < 2; i++) walk.push((await key(page, 'ArrowUp')).sec);
      ok('Down and Up walk the section\'s controls, not over to the rail', walk.every(Boolean), walk.join());
      await field.focus();
      const fell = await key(page, 'ArrowDown');
      ok('Down leaves a text field', !(await isFocused(field)) && fell.sec, fell.name);
      await load(page, '#/settings/profile/playback');
      // A closed list: the arrows move on, nothing chosen, nothing saved; Enter opens it; open, its keys are its own.
      const saves = () => s.requests.filter((r) => r.method !== 'GET').map((r) => `${r.method} ${r.path}`);
      const quiet = saves().length;
      const values = () => page.evaluate((c) => window.__controls(c).map((e) => `${e.value} ${e.checked ?? ''}`).join(), COLUMN);
      const wasValues = await values();
      await toNth(page, COLUMN, 0);
      const count = await page.evaluate((c) => window.__controls(c).length, COLUMN);
      const lists = await page.evaluate((c) => window.__controls(c).map((e, i) => (e.tagName === 'SELECT' ? i : -1)).filter((i) => i >= 0), COLUMN);
      const stuck = [];
      const walked = [];
      for (const k of ['ArrowDown', 'ArrowUp']) {
        await toNth(page, COLUMN, k === 'ArrowDown' ? 0 : count - 1);
        for (let i = 0; i < count; i++) {
          await page.evaluate(() => (window.__e = document.activeElement));
          const now = await key(page, k);
          if (await page.evaluate(() => window.__e === document.activeElement)) {
            if (i === count - 1) break; // the last control: there may be nothing lower on the page
            stuck.push(`${k} on ${now.name}`);
          }
          if (!now.sec) break;
          walked.push(now.name);
        }
      }
      ok('Playback on the arrows alone: Down and Up walk through it, never held', !stuck.length && walked.length >= 3, `${stuck.join('; ')} | ${walked.join(', ')}`);
      const held = [];
      for (const i of lists) {
        for (const k of ['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp']) {
          await toNth(page, COLUMN, i);
          const to = await key(page, k);
          if (k === 'ArrowLeft' && i === 0 && !(to.rail === 'playback' && to.current)) held.push(`Left ${i}: ${to.name}`);
          if ((k === 'ArrowLeft' || k === 'ArrowDown') && (await isNth(page, COLUMN, i))) held.push(`${k} ${i} stays`);
        }
      }
      await settle(page);
      ok('Left from a list at the left edge: the current rail item; the arrows leave every list', lists.length > 0 && !held.length, held.join('; '));
      ok('… no value changed, 0 saves', (await values()) === wasValues && saves().length === quiet, saves().slice(quiet).join());
      const list = page.locator(`${COLUMN} select`).first();
      const isOpen = () => list.evaluate((e) => e.matches(':open'));
      await list.focus();
      const value = await list.inputValue();
      await key(page, 'Enter');
      await sleep(150);
      const opened = await isOpen();
      await key(page, 'ArrowLeft');
      await key(page, 'ArrowRight');
      ok('Enter opens the list; Left and Right in it go nowhere else', opened && (await isFocused(list)), `${opened} ${await focusText(page)}`);
      await page.keyboard.press('Escape');
      await sleep(150);
      ok('Escape closes it, nothing saved', !(await isOpen()) && (await isFocused(list)) && saves().length === quiet, saves().slice(quiet).join());
      await key(page, 'Enter');
      await sleep(150);
      await key(page, value === (await list.evaluate((e) => e.options[0].value)) ? 'ArrowDown' : 'ArrowUp');
      await page.keyboard.press('Enter');
      await settle(page);
      ok('a value chosen in it: one save, the focus on the list', (await list.inputValue()) !== value && saves().length === quiet + 1 && (await isFocused(list)), saves().slice(quiet).join());
      await key(page, 'ArrowDown');
      ok('… and closed again: Down moves on', !(await isFocused(list)) && saves().length === quiet + 1, await focusText(page));
      await list.focus();
      await page.keyboard.press('Space');
      await sleep(150);
      ok('Space opens it too', await isOpen());
      await page.keyboard.press('Escape');
      await load(page, '#/settings/server/general');
      const sent = page.__sent.length;
      const withList = await (async () => {
        for (const x of SECTIONS.server) {
          await section(page, 'server', x.id);
          if (await page.evaluate((c) => { const e = window.__controls(c).find((o) => o.tagName === 'SELECT' && o.form); e?.focus(); return Boolean(e); }, COLUMN)) return x.id;
        }
        return null;
      })();
      await key(page, 'Enter');
      await sleep(150);
      const form = await page.evaluate(() => { const a = document.activeElement; return a.tagName === 'SELECT' && a.matches(':open'); });
      await page.keyboard.press('Escape');
      await settle(page);
      const puts = page.__sent.slice(sent).filter((x) => x.method !== 'GET');
      ok(`Enter on a list in Server's form (${withList}) opens it and saves nothing`, withList && form && !puts.length, `${form} ${puts.map((x) => x.path).join()}`);
      await load(page, '#/settings/profile/playback');
      // (Settings has no slider of its own: one put in the section.)
      await page.evaluate((c) => { const i = document.createElement('input'); i.type = 'range'; i.id = 'probe-range'; i.value = 50; document.querySelector(`${c} h2`).after(i); }, COLUMN);
      const range = page.locator('#probe-range');
      await range.focus();
      await key(page, 'ArrowLeft');
      ok('Left on a slider moves the slider and stays', (await range.inputValue()) === '49' && (await isFocused(range)), await range.inputValue());
      await key(page, 'ArrowDown');
      ok('Down leaves a slider', !(await isFocused(range)), await focusText(page));
      await load(page, '#/settings/profile/appearance');
      const size = page.getByRole('radiogroup', { name: 'Text size', exact: true });
      const normal = size.getByRole('radio', { name: 'Normal', exact: true });
      await normal.focus();
      await key(page, 'ArrowRight');
      const second = await isFocused(size.getByRole('radio', { name: 'Large', exact: true }));
      await key(page, 'ArrowLeft');
      const first = await isFocused(normal);
      const out = await key(page, 'ArrowLeft');
      ok('pills: Right and Left move in the group; Left at the first pill goes to the current rail item', second && first && out.rail === 'appearance' && out.current, `${second} ${first} ${out.name}`);
      await settle(page);
      for (const tab of ['profile', 'server']) {
        const ids = SECTIONS[tab].map((x) => x.id);
        const [a, b] = tab === 'profile' ? ['playback', 'listening'] : ['general', 'downloads'];
        await load(page, `#/settings/${tab}/${a}`);
        await key(page, 'ArrowDown');
        // Rail Up / Down: each item in turn, nothing switched; first item Up: the current tab; every tab's Down: the current item.
        await railItem(page, ids[0]).focus();
        const down = [];
        for (let i = 1; i < ids.length; i++) down.push((await key(page, 'ArrowDown')).rail);
        const up = [];
        for (let i = 1; i < ids.length; i++) up.push((await key(page, 'ArrowUp')).rail);
        ok(`${tab}: Down and Up walk the rail item by item, without switching`, isDeepStrictEqual(down, ids.slice(1)) && isDeepStrictEqual(up, ids.slice(0, -1).reverse()) && (await hashNow(page)) === `#/settings/${tab}/${a}`, `${down} | ${up}`);
        const top = await key(page, 'ArrowUp');
        ok(`${tab}: Up from the first item: the current tab`, top.tab === 'current', top.name);
        await railItem(page, ids.at(-1)).focus();
        const last = await key(page, 'ArrowDown');
        ok(`${tab}: Down from the last item stays on it`, last.rail === ids.at(-1), last.name);
        const strays = [];
        for (let i = 0; i < 9; i++) {
          await tabBar(page).getByRole('link').nth(i).focus();
          const to = await key(page, 'ArrowDown');
          if (to.rail !== a || !to.current) strays.push(`${i}: ${to.name}`);
        }
        ok(`${tab}: Down from each of the 9 tabs: the current rail item`, !strays.length, strays.join('; '));
        // Enter: the section switches, the focus stays on the item, and is never on the body on the way.
        await railItem(page, ids[0]).focus();
        await page.evaluate(() => { window.__lost = []; const see = () => { if (document.activeElement?.matches('body, main')) window.__lost.push(location.hash); if (!window.__stop) requestAnimationFrame(see); }; see(); document.addEventListener('focusout', (e) => { if (!e.relatedTarget) window.__lost.push(`out ${location.hash}`); }); });
        const bad = [];
        for (const id of [...ids].reverse()) {
          await openItem(page, id);
          const now = await at(page);
          if (now.rail !== id || !now.current) bad.push(`${id}: ${now.name}`);
        }
        const lost = await page.evaluate(() => ((window.__stop = true), window.__lost));
        ok(`${tab}: Enter on each item switches, the focus stays on it, never on the body`, !bad.length && !lost.length, `${bad.join('; ')} ${lost.join()}`);
        // Right: the section's first control, then the control last focused in this section.
        await load(page, `#/settings/${tab}/${a}`);
        await railItem(page, a).focus();
        await key(page, 'ArrowRight');
        ok(`${tab}: Right, nothing focused in the section yet: its first control`, await isNth(page, COLUMN, 0), (await at(page)).name);
        await toNth(page, COLUMN, 2);
        await railItem(page, ids[3]).focus(); // any item: the section that shows is what counts
        await key(page, 'ArrowRight');
        ok(`${tab}: Right comes back to the control last focused`, await isNth(page, COLUMN, 2), (await at(page)).name);
        await openItem(page, b);
        await key(page, 'ArrowRight');
        ok(`${tab}: another section: Right goes to its own first control`, await isNth(page, COLUMN, 0), (await at(page)).name);
        await openItem(page, a);
        await key(page, 'ArrowRight');
        // Server's fields are still there (mounted until P4-5); Profile's were drawn again: the first one.
        const back = await page.evaluate((c) => window.__controls(c).indexOf(document.activeElement), COLUMN);
        ok(`${tab}: the first section again: Right goes to the control it had, or (drawn again) its first`, back === 0 || (tab === 'server' && back === 2), String(back));
        for (const how of ['disabled', 'hidden', 'gone']) {
          await toNth(page, COLUMN, 1);
          await railItem(page, a).focus();
          await page.evaluate(([c, how]) => { const e = (window.__e = window.__controls(c)[1]); if (how === 'disabled') e.disabled = true; else if (how === 'hidden') e.style.display = 'none'; else e.replaceWith((window.__new = e.cloneNode(true))); }, [COLUMN, how]);
          await key(page, 'ArrowRight');
          ok(`${tab}: the control last focused is ${how}: Right goes to the first`, await isNth(page, COLUMN, 0), (await at(page)).name);
          await page.evaluate((how) => { if (how === 'disabled') window.__e.disabled = false; else if (how === 'hidden') window.__e.style.display = ''; else window.__new.replaceWith(window.__e); }, how);
        }
        // Left from the rail: the menu.
        for (const id of [ids[0], b, ids.at(-1)]) {
          await railItem(page, id).focus();
          const menu = await key(page, 'ArrowLeft');
          if (theme === 'orbit') {
            const open = await page.evaluate(() => document.documentElement.classList.contains('menu-open'));
            const again = await key(page, 'ArrowRight');
            ok(`${tab}: Left from the rail's ${id} opens Orbit's menu; Right comes back to the item`, menu.menu && open && again.rail === id, `${menu.name} ${again.name}`);
          } else ok(`${tab}: Left from the rail's ${id} goes to the menu`, menu.menu, menu.name);
        }
      }
      // Tabs without a rail: Down goes to the first control.
      for (const tab of ['users', 'libraries', 'profiles']) {
        await load(page, `#/settings/${tab}`);
        const strays = [];
        for (let i = 0; i < 9; i++) {
          await tabBar(page).getByRole('link').nth(i).focus();
          await key(page, 'ArrowDown');
          if (!(await isNth(page, 'main .settings-content', 0))) strays.push(`${i}: ${(await at(page)).name}`);
        }
        ok(`${tab}: Down from each of the 9 tabs: the first control`, !strays.length, strays.join('; '));
      }
      // Server's hidden sections: arrows never reach them, and the focus is never lost.
      await load(page, '#/settings/server/general');
      await key(page, 'ArrowDown');
      const astray = [];
      for (const k of ['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft']) {
        await toNth(page, COLUMN, 0);
        for (let i = 0; i < 25; i++) {
          await page.keyboard.press(k);
          const t = await page.evaluate(() => { const a = document.activeElement; return a.matches('body, main') || a.closest('[hidden]') || !a.checkVisibility() ? window.__name(a) : null; });
          if (t) astray.push(`${k}: ${t}`);
        }
      }
      ok('server: 25 presses each way never reach a hidden section or lose the focus', !astray.length, astray.slice(0, 3).join('; '));
    });
  }
  // A side menu (Arctic Side): Left from the rail goes to it, as from any left edge.
  if (theme !== 'orbit') {
    await leg('rail: keys side menu', 'arctic-side', {}, async (s, ok) => {
      const { page } = s;
      await page.addInitScript(PAGE_KEYS);
      for (const tab of ['profile', 'server']) {
        await load(page, `#/settings/${tab}`);
        const strays = [];
        for (const { id } of SECTIONS[tab]) {
          await railItem(page, id).focus();
          const menu = await key(page, 'ArrowLeft');
          if (!menu.menu) strays.push(`${id}: ${menu.name}`);
        }
        ok(`${tab}: Left from every rail item goes to the menu`, !strays.length, strays.join('; '));
        if (tab === 'server') continue; // its first control is a text field
        await section(page, tab, 'playback');
        await toNth(page, COLUMN, 0);
        const cur = await key(page, 'ArrowLeft');
        ok(`${tab}: Left from the section goes to the current rail item`, cur.current, cur.name);
      }
    });
  }
  // Without showPicker a list is as it was (its arrows are its own); with it but without :open, as with it.
  for (const how of ['no showPicker', 'no :open']) {
    await leg(`rail: lists, ${how}`, theme, {}, async (s, ok) => {
      const { page } = s;
      await page.addInitScript(PAGE_KEYS);
      await page.addInitScript((how) => {
        if (how === 'no showPicker') delete HTMLSelectElement.prototype.showPicker;
        else { const was = CSS.supports.bind(CSS); CSS.supports = (...a) => (String(a[0]).includes(':open') ? false : was(...a)); }
      }, how);
      await load(page, '#/settings/profile/playback');
      const list = page.locator(`${COLUMN} select`).first();
      const saves = () => s.requests.filter((r) => r.method === 'PATCH').length;
      await list.focus();
      const value = await list.inputValue();
      const n = saves();
      if (how === 'no showPicker') {
        await page.evaluate(() => { window.__used = []; window.addEventListener('keydown', (e) => window.__used.push(`${e.key} ${e.defaultPrevented}`)); });
        for (const k of ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight']) await key(page, k);
        ok('the four arrows stay on it and are left to the browser', (await isFocused(list)) && (await page.evaluate(() => window.__used.length > 0 && window.__used.every((x) => x.endsWith('false')))), `${await focusText(page)} ${await page.evaluate(() => window.__used.join())}`);
        await page.keyboard.press('Escape');
        return;
      }
      ok('closed: Left goes to the rail', (await key(page, 'ArrowLeft')).rail === 'playback' && (await list.inputValue()) === value);
      for (const k of ['Enter', 'Space', 'Alt+ArrowDown']) {
        await list.focus();
        await page.keyboard.press(k);
        await sleep(150);
        // (A browser that sends the page an open list's keys: this one doesn't, so the key is made.)
        const kept = await list.evaluate((e) => { const ev = new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }); e.dispatchEvent(ev); return { open: e.matches(':open'), prevented: ev.defaultPrevented, on: document.activeElement === e }; });
        ok(`${k} opens it; an arrow that reaches the page is left to it`, kept.open && !kept.prevented && kept.on, JSON.stringify(kept));
        await sleep(300);
        await page.keyboard.press('Escape');
        await sleep(150);
        ok(`… Escape closes it: Left moves again`, (await key(page, 'ArrowLeft')).rail === 'playback', await focusText(page));
      }
      ok('nothing was saved', saves() === n && (await list.inputValue()) === value, String(saves() - n));
    });
  }
  await leg('rail: keys phone', theme, { width: 390, height: 844, phone: true }, async (s, ok) => {
    const { page } = s;
    await page.addInitScript(PAGE_KEYS);
    const onSection = (id) => until(page, (id) => location.hash.endsWith(`/${id}`) && [...document.querySelectorAll('main a')].some((a) => a.textContent.startsWith('‹')), id);
    const onList = () => until(page, () => document.querySelectorAll('main a[data-section]').length > 0);
    const back = (k) => (k.endsWith('Back') ? page.evaluate((k) => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })), k) : page.keyboard.press(k));
    for (const [tab, id] of [['profile', 'playback'], ['server', 'tasks']]) {
      const ids = SECTIONS[tab].map((x) => x.id);
      await load(page, `#/settings/${tab}`);
      const first = await key(page, 'ArrowDown');
      ok(`${tab}: the list just drawn: the first arrow goes to its first item`, first.rail === ids[0], first.name);
      const chip = await key(page, 'ArrowUp');
      ok(`${tab}: Up from it: the current chip`, chip.tab === 'current', chip.name);
      const strays = [];
      for (let i = 0; i < 9; i++) {
        await tabBar(page).getByRole('link').nth(i).focus();
        const to = await key(page, 'ArrowDown');
        if (to.rail !== ids[0]) strays.push(`${i}: ${to.name}`);
      }
      ok(`${tab}: Down from each chip: the first item`, !strays.length, strays.join('; '));
      for (const k of ['Escape', 'Backspace', 'BrowserBack', 'GoBack']) {
        for (const from of ['the list', 'a control', 'its address', 'the list at #/settings', 'another page']) {
          if (from.endsWith('#/settings') && tab !== 'profile') continue;
          if (from === 'its address') await load(page, `#/settings/${tab}/${id}`);
          else if (from === 'another page') {
            await load(page, '#/settings/users');
            await hashTo(page, `#/settings/${tab}/${id}`);
          } else {
            await load(page, from.endsWith('#/settings') ? '#/settings' : `#/settings/${tab}`);
            await key(page, 'ArrowDown');
            await railItem(page, id).focus();
            await page.keyboard.press('Enter');
          }
          await onSection(id);
          await settle(page, 100);
          if (from === 'a control') await page.evaluate((c) => window.__controls(c).find((e) => e.matches('button, input[type="checkbox"]')).focus(), COLUMN);
          const len = await page.evaluate(() => history.length);
          await back(k);
          const there = await onList();
          await sleep(150);
          const now = await at(page);
          const hash = await hashNow(page);
          ok(`${tab}/${id} from ${from}: ${k} goes to the list, ${id} focused, no new history entry`, there && now.rail === id && hash === (from.endsWith('#/settings') ? '#/settings' : `#/settings/${tab}`) && (await page.evaluate(() => history.length)) === len, `${hash} ${now.name}`);
        }
      }
      // From the list, Back goes on to the page before it, not to the section again.
      await load(page, '#/settings/users');
      await hashTo(page, `#/settings/${tab}/${id}`);
      await page.keyboard.press('Escape');
      await onList();
      await page.keyboard.press('Backspace');
      ok(`${tab}: Back again, from the list: the page before`, await until(page, () => location.hash === '#/settings/users'), await hashNow(page));
    }
    // Back from a focus outside the screen (a player at the bottom, say): the list's item.
    for (const k of ['Escape', 'Backspace', 'BrowserBack']) {
      await load(page, '#/settings/profile/playback');
      await page.evaluate(() => { const b = document.createElement('button'); b.id = 'probe-mini'; b.textContent = 'Player'; document.body.append(b); b.focus(); });
      await back(k);
      ok(`${k} from the player: the list, its item focused`, (await onList()) && (await until(page, () => window.__at().rail === 'playback', null, 1000)), (await at(page)).name);
    }
    // A text field: Backspace deletes; Escape goes back. A dialog or a question open over the screen: Escape closes only that.
    await load(page, '#/settings/server/general');
    const name = page.getByLabel('Server name', { exact: true });
    await name.focus();
    await page.keyboard.press('End');
    const was = await name.inputValue();
    await page.keyboard.press('Backspace');
    ok('Backspace in a text field deletes there', (await name.inputValue()) === was.slice(0, -1) && (await isFocused(name)), await name.inputValue());
    await page.evaluate(() => { const d = document.createElement('dialog'); d.id = 'probe-dialog'; d.innerHTML = '<button>OK</button>'; document.body.append(d); d.showModal(); });
    await page.keyboard.press('Escape');
    await sleep(150);
    ok('Escape with a dialog open closes the dialog only', (await page.evaluate(() => !document.querySelector('#probe-dialog').open)) && (await hashNow(page)) === '#/settings/server/general', await hashNow(page));
    await name.focus();
    await page.keyboard.press('Escape');
    ok('Escape in a text field: the list, its item focused', (await onList()) && (await at(page)).rail === 'general', (await at(page)).name);
    await load(page, '#/settings/profile/apps');
    const revoke = page.getByRole('button', { name: 'Revoke Symfonium on my phone', exact: true });
    await revoke.focus();
    await page.keyboard.press('Enter');
    const asked = await page.getByRole('group', { name: 'Revoke Symfonium on my phone?' }).isVisible();
    await page.keyboard.press('Escape');
    await sleep(150);
    ok('Escape on an open question closes the question, the screen stays', asked && (await hashNow(page)) === '#/settings/profile/apps' && (await isFocused(revoke)), `${asked} ${await hashNow(page)} ${await focusText(page)}`);
    // Escape from inside a text field leaves the page: the field loses the focus first, so what was typed is saved.
    await load(page, '#/settings/profile/playback');
    const lang = page.getByLabel('Preferred audio language', { exact: true });
    await lang.focus();
    const saved = await patchOf(page, async () => { await lang.fill('de'); await page.keyboard.press('Escape'); });
    ok('Escape in a Playback language field: one PATCH with the value, and the list shown', saved && isDeepStrictEqual(saved.prefs, { audioLanguage: 'de' }) && (await onList()), JSON.stringify(saved));
    await load(page, '#/settings/profile/playback');
    await page.getByLabel('Preferred audio language', { exact: true }).focus();
    const none = await patchOf(page, () => page.keyboard.press('Escape'), 700);
    ok('Escape in a field left as it was: no PATCH, the list shown', !none && (await onList()), JSON.stringify(none));
  });
}

// ---------------- appearance: each control saves the right pref ----------------
for (const theme of desktop('appearance')) {
  const prefs = { accent: null, glass: 'tinted', reduceEffects: null, oled: null, contrast: null, textScale: null, cardPreviews: null, reduceMotion: false };
  await leg('appearance', theme, { prefs }, async (s, ok) => {
    const { page } = s;
    await page.addInitScript(PAGE_KEYS);
    await load(page, '#/settings/profile');
    // S02-02, the rows as they are read: each control's name is its row's label, its description the row's hint and note.
    const ROWS = [
      ['radiogroup', 'Theme', ''],
      ['group', 'Accent colour', /Each colour is adjusted so it stays readable in this theme\.$/],
      ['radiogroup', 'Glass', 'How see-through menus and panels are. Solid is easiest to read and fastest on TVs.'],
      ['switch', 'True black', 'A black page with thin edges on panels. Saves power on OLED TVs and phones.'],
      ['switch', 'Reduce motion', 'Nothing grows, slides or zooms. Fades stay, so you can still see what changed.'],
      ['switch', 'Play previews on cards', 'After a moment on a title, a few silent seconds of it play on the card. Never on kids profiles or with Reduce motion on.'],
      ['radiogroup', 'Text size', 'Makes the words bigger everywhere in Atomix.'],
      ['switch', 'More contrast', 'Stronger text, solid panels and clear edges on buttons and cards.'],
    ];
    const spoken = (loc) => loc.evaluate((e) => {
      const read = (a) => (e.getAttribute(a) || '').split(/\s+/).filter(Boolean).map((id) => document.getElementById(id)?.textContent ?? `(no #${id})`).join(' ');
      // Words a screen reader meets on its way through the row: none of them the label a second time.
      let again = 0;
      const box = e.closest('label') || e.parentElement;
      const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) if (n.textContent.trim() === read('aria-labelledby') && !n.parentElement.closest('[aria-hidden="true"]')) again++;
      return { by: e.hasAttribute('aria-labelledby') && !e.hasAttribute('aria-label'), desc: read('aria-describedby'), again };
    });
    const order = [];
    for (const [role, name, hint] of ROWS) {
      const loc = page.locator('main').getByRole(role, { name, exact: true });
      const n = role === 'group' && name === 'Accent colour' ? loc.first() : loc;
      const got = await spoken(n);
      ok(`${name}: named by its row's label, once, and described by its hint`, got.by && !got.again && (hint instanceof RegExp ? hint.test(got.desc) : got.desc === hint), JSON.stringify(got));
      order.push(await n.evaluate((e) => Math.round(e.getBoundingClientRect().top)));
    }
    ok('the rows are in order', order.every((y, i) => !i || y > order[i - 1]), order.join());
    ok('one h2, then the groups Theme, Effects, Reading', isDeepStrictEqual(await page.locator('main :is(h2, h3)').evaluateAll((l) => l.map((e) => `${e.tagName} ${e.textContent}`)), ['H2 Appearance', 'H3 Theme', 'H3 Effects', 'H3 Reading']), (await page.locator('main :is(h2, h3)').allTextContents()).join());
    await page.locator('main').getByText('Reduce motion', { exact: true }).first().click();
    ok('a press on a row\'s words flips its switch', await until(page, () => document.querySelector('main [role=switch]:checked') !== null, null, 2000));
    await until(page, () => window.__toasts.length > 0, null, 3000);
    await page.getByRole('switch', { name: 'Reduce motion', exact: true }).uncheck({ force: true });
    await until(page, () => window.__toasts.length > 1, null, 3000);
    // The remote in the theme grid: from outside one stop; inside every card; Left at the first of a line reaches the
    // rail, Down past the last line leaves, Tab leaves at once. Nothing is chosen on the way.
    const asked = () => s.requests.filter((r) => r.method !== 'GET').length;
    const was = asked();
    const grid = page.getByRole('radiogroup', { name: 'Theme', exact: true });
    const cards = grid.getByRole('radio');
    const focused = () => cards.evaluateAll((l) => l.indexOf(document.activeElement));
    const stops = () => cards.evaluateAll((l) => l.filter((e) => e.tabIndex === 0).length);
    const count = await cards.count();
    ok('theme grid: one tab stop from outside, the chosen theme', (await stops()) === 1 && (await cards.evaluateAll((l) => l.find((e) => e.tabIndex === 0).getAttribute('aria-checked'))) === 'true');
    await grid.getByRole('radio', { checked: true }).focus();
    await cards.first().focus();
    const seen = new Set([0]);
    for (let line = 0; line < count; line++) {
      for (let i = 0; i < count; i++) {
        const before = await focused();
        const y = await cards.nth(before).evaluate((e) => e.offsetTop);
        await key(page, 'ArrowRight');
        const now = await focused();
        if (now < 0 || (await cards.nth(now).evaluate((e) => e.offsetTop)) !== y) {
          await cards.nth(before).focus();
          break;
        }
        seen.add(now);
      }
      for (let i = 0; i < count; i++) {
        const before = await focused();
        const now = await key(page, 'ArrowLeft');
        if ((await focused()) < 0) {
          ok(`theme grid: Left from card ${before + 1}, the first of its line: the current rail item`, now.rail === 'appearance' && now.current, now.name);
          const back = await key(page, 'ArrowRight');
          ok('… and Right comes back to that card', (await focused()) === before, back.name);
          break;
        }
      }
      await key(page, 'ArrowDown');
      if ((await focused()) < 0) break;
      seen.add(await focused());
    }
    ok('theme grid: the arrows reach every card', seen.size === count, [...seen].join());
    ok('theme grid: Down past the last line goes on to the accent colours', (await page.evaluate(() => Boolean(document.activeElement.closest('main [role=group]')))) && (await stops()) === 1, await focusText(page));
    await cards.nth(1).focus();
    await page.keyboard.press('Tab');
    ok('theme grid: Tab leaves it', (await focused()) < 0 && (await stops()) === 1, await focusText(page));
    ok('theme grid: nothing chosen on the way', asked() === was);
    // S02-03 and S02-04: the strip. What the page has on <html>, and what the strip's parts show.
    const accentGroup = page.locator('main').getByRole('group', { name: 'Accent colour', exact: true }).first();
    const strip = () => page.evaluate(() => {
      const play = [...document.querySelectorAll('main [aria-hidden="true"] *')].find((e) => e.textContent === 'Play');
      const chip = play.parentElement.lastElementChild;
      const c = getComputedStyle(play);
      return { play: c.backgroundColor, ink: c.color, chip: getComputedStyle(chip).color, still: [play, chip].every((e) => getComputedStyle(e).transitionDuration.split(',').every((d) => parseFloat(d) === 0)) };
    });
    const html = () => page.evaluate(() => [document.documentElement, document.body, document.querySelector('main')].map((e) => e.getAttribute('style')).join(' | '));
    const rgb = (hex) => `rgb(${(hex.length === 4 ? hex.replace(/[^#]/g, '$&$&') : hex).match(/[^#]{2}/g).map((x) => parseInt(x, 16)).join(', ')})`;
    const atRest = await strip();
    const htmlWas = await html();
    const red = accentGroup.getByRole('button', { name: ACCENT_SWATCHES[0].name, exact: true });
    await red.focus();
    const walkWrong = [];
    for (let i = 0; i < ACCENT_SWATCHES.length; i++) {
      const on = await page.evaluate(() => document.activeElement.getAttribute('aria-label'));
      const now = await strip();
      const shown = clampAccent(ACCENT_SWATCHES[i].hex, 'dark');
      if (on !== ACCENT_SWATCHES[i].name || now.play !== rgb(shown) || now.chip !== rgb(shown) || now.ink !== rgb(onAccent(shown)) || !now.still || (await html()) !== htmlWas) walkWrong.push(`${on}: ${JSON.stringify(now)}`);
      if (i < ACCENT_SWATCHES.length - 1) await key(page, 'ArrowRight');
    }
    ok('Right ×9 from the first swatch stays on the swatches: each one is on the strip, clamped, and <html> as it was', !walkWrong.length, walkWrong.join('; '));
    for (let i = 0; i < 9; i++) await key(page, 'ArrowLeft');
    await key(page, 'ArrowLeft');
    ok('… Left from the first: Theme default; the strip is the page\'s', (await isFocused(page.getByRole('button', { name: 'Theme default', exact: true }))) && isDeepStrictEqual(await strip(), atRest), await focusText(page));
    const toRail = await key(page, 'ArrowLeft');
    ok('… and Left again: the current rail item', toRail.rail === 'appearance' && toRail.current, toRail.name);
    await red.focus();
    await page.getByRole('switch', { name: 'True black', exact: true }).focus();
    ok('leaving the group: the strip is the page\'s again', isDeepStrictEqual(await strip(), atRest), JSON.stringify(await strip()));
    const custom = page.getByLabel('Custom…', { exact: true });
    await custom.focus();
    await page.keyboard.type('#00');
    const part = await strip();
    await page.keyboard.type('ff00');
    const full = await strip();
    await page.keyboard.press('Backspace'); // #00ff0: not a colour
    const invalid = await strip();
    ok('Custom: a valid colour is on the strip, an unfinished one changes nothing', isDeepStrictEqual(part, atRest) && full.play === rgb(clampAccent('#00ff00', 'dark')) && isDeepStrictEqual(invalid, full) && (await html()) === htmlWas, JSON.stringify([part, full, invalid]));
    ok('… nothing sent', asked() === was);
    await custom.fill('');
    const saved = async (what, loc, act, want, toast) => {
      const n = await toastCount(page);
      const body = await patchOf(page, act);
      ok(`${what} sends ${JSON.stringify(want)}`, body && isDeepStrictEqual(body.prefs, want), JSON.stringify(body));
      if (toast) await toastSince(page, n, toast);
      else await until(page, (n) => window.__toasts.length > n, n, 3000);
      await sleep(150);
      ok(`${what}: focus stays on the control used`, await isFocused(loc), await focusText(page));
    };
    // Accent: a swatch, Theme default, a typed colour.
    const sw = ACCENT_SWATCHES[2];
    const swatch = page.getByRole('button', { name: sw.name, exact: true });
    await saved(`the ${sw.name} swatch`, swatch, () => press(swatch), { accent: sw.hex }, 'Accent colour saved');
    const def = page.getByRole('button', { name: 'Theme default', exact: true });
    await saved('Theme default', def, () => press(def), { accent: null }, 'Accent colour: theme default');
    const hex = page.getByLabel('Custom…', { exact: true });
    await hex.fill('3A7BFF');
    await saved('3A7BFF typed, then Enter', hex, () => hex.press('Enter'), { accent: '#3a7bff' }, 'Accent colour saved');
    await hex.fill('#12a594');
    const apply = page.getByRole('button', { name: 'Apply', exact: true });
    await saved('#12a594 typed, then Apply', apply, () => press(apply), { accent: '#12a594' }, 'Accent colour saved');
    ok('picked: the page takes the colour', (await page.evaluate(() => document.documentElement.style.getPropertyValue('--a-9'))) === clampAccent('#12a594', 'dark'));
    await def.focus();
    const deflt = await strip();
    ok('Theme default focused while a colour is chosen: the strip shows another', deflt.play !== rgb(clampAccent('#12a594', 'dark')), deflt.play);
    await hex.fill('blue');
    const bad = await patchOf(page, () => hex.press('Enter'), 800);
    ok('a bad colour says "Enter a colour like #3a7bff." and sends nothing', !bad && (await page.getByText('Enter a colour like #3a7bff.', { exact: true }).first().isVisible()), JSON.stringify(bad));
    ok('a bad colour: the field is aria-invalid="true"', (await hex.getAttribute('aria-invalid')) === 'true');
    // Switches.
    const sw1 = page.getByRole('switch', { name: /^Reduce motion/ });
    await saved('Reduce motion', sw1, () => press(sw1, 'Space'), { reduceMotion: true });
    const oled = page.getByRole('switch', { name: /^True black/ });
    const oledWas = await oled.isChecked();
    await saved('True black', oled, () => press(oled, 'Space'), { oled: !oledWas });
    const more = page.getByRole('switch', { name: /^More contrast/ });
    await saved('More contrast on', more, () => press(more, 'Space'), { contrast: 'more' });
    const locked = page.getByRole('radiogroup', { name: 'Glass', exact: true });
    const said = await spoken(locked);
    ok('Glass is locked on Solid, and says why', (await locked.getAttribute('aria-disabled')) === 'true' && /fastest on TVs\. Solid while More contrast is on\.$/.test(said.desc) && (await locked.getByRole('radio', { name: 'Solid', exact: true }).getAttribute('aria-checked')) === 'true', said.desc);
    await page.getByText('Solid while More contrast is on.', { exact: true }).waitFor();
    const none = await patchOf(page, async () => { await locked.getByRole('radio', { name: 'Clear', exact: true }).click({ force: true }); await locked.getByRole('radio', { name: 'Solid', exact: true }).focus(); await page.keyboard.press('Enter'); await page.keyboard.press('ArrowLeft'); }, 800);
    ok('… a press, Enter or Left on it sends nothing; Left goes to the rail', !none && (await at(page)).rail === 'appearance', JSON.stringify(none));
    await saved('More contrast off', more, () => press(more, 'Space'), { contrast: 'normal' });
    ok('Glass is free again, the note gone', (await locked.getAttribute('aria-disabled')) === null && (await page.getByText('Solid while More contrast is on.').count()) === 0);
    const clips = page.getByRole('switch', { name: /^Play previews on cards/ });
    await saved('Play previews on cards', clips, () => press(clips, 'Space'), { cardPreviews: false });
    // Pills: a click, and Right/Left moving and choosing.
    const glass = page.getByRole('radiogroup', { name: 'Glass', exact: true });
    const clear = glass.getByRole('radio', { name: 'Clear', exact: true });
    await saved('Glass: Clear', clear, () => press(clear), { glass: 'clear', reduceEffects: null });
    const tinted = glass.getByRole('radio', { name: 'Tinted', exact: true });
    await saved('Glass: Right from Clear', tinted, () => page.keyboard.press('ArrowRight'), { glass: 'tinted', reduceEffects: null });
    ok('Glass: Right moved the choice to Tinted', (await tinted.getAttribute('aria-checked')) === 'true');
    await saved('Glass: Left from Tinted', clear, () => page.keyboard.press('ArrowLeft'), { glass: 'clear', reduceEffects: null });
    const size = page.getByRole('radiogroup', { name: 'Text size', exact: true });
    const normal = size.getByRole('radio', { name: 'Normal', exact: true });
    const large = size.getByRole('radio', { name: 'Large', exact: true });
    await normal.focus();
    await saved('Text size: Right from Normal', large, () => page.keyboard.press('ArrowRight'), { textScale: 1.15 });
    ok('Text size: Right moved the choice to Large', (await large.getAttribute('aria-checked')) === 'true');
    await saved('Text size: Left from Large', normal, () => page.keyboard.press('ArrowLeft'), { textScale: 1 });
    await saved('Text size: Large', large, () => press(large), { textScale: 1.15 });
    // Theme last: Daylight, then a fresh load has no True black switch.
    const day = page.getByRole('radio', { name: /^Daylight/ });
    await saved('the Daylight theme', day, () => press(day), { theme: 'daylight' }, 'Theme: Daylight');
    ok('on Daylight True black goes at once, the focus stays', (await page.getByRole('switch', { name: 'True black' }).count()) === 0 && (await isFocused(day)), await focusText(page));
    await load(page, '#/settings/profile');
    ok('on Daylight there is no True black switch', (await page.getByRole('switch', { name: /^True black/ }).count()) === 0 && (await page.getByRole('switch', { name: /^More contrast/ }).count()) === 1);
  });
}

// Theme default on the strip: what picking it gives (the theme's own accent), and after it the strip follows the page.
for (const theme of LEGS.includes('appearance') ? ['arctic', 'arctic-side', ...THEMES] : []) {
  await leg('appearance: theme default', theme, { prefs: { accent: '#d6409f', contrast: null, glass: 'tinted' } }, async (s, ok) => {
    const { page } = s;
    await load(page, '#/settings/profile/appearance');
    const look = () => page.evaluate(() => {
      const play = [...document.querySelectorAll('main [aria-hidden="true"] *')].find((e) => e.textContent === 'Play');
      const x = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d');
      const read = (c) => { x.fillStyle = c; x.fillRect(0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data.slice(0, 3)]; };
      const page = document.body.appendChild(Object.assign(document.createElement('i'), { style: 'color: var(--accent)' })); // the page's own, beside the strip
      const its = read(getComputedStyle(page).color);
      page.remove();
      return { rgb: read(getComputedStyle(play).backgroundColor), page: its, own: play.parentElement.style.getPropertyValue('--accent') };
    });
    const def = page.getByRole('button', { name: 'Theme default', exact: true });
    await def.focus();
    const before = await look();
    const n = await toastCount(page);
    await press(def);
    await toastSince(page, n, 'Accent colour: theme default');
    await sleep(1500); // Orbit's --tint eases
    const after = await look();
    ok('picked with the focus on it: the strip has no colour of its own', after.own === '' && (await isFocused(def)), after.own);
    ok('the preview was the colour it gives', before.own !== '' && before.rgb.every((v, i) => Math.abs(v - after.page[i]) <= 3), `${before.rgb} | ${after.page}`);
    ok('… and the strip shows what the page has', after.rgb.every((v, i) => Math.abs(v - after.page[i]) <= 3), `${after.rgb} | ${after.page}`);
  });
}

// ---------------- menu: Pin, Move up, Move down ----------------
for (const theme of desktop('menu')) {
  await leg('menu', theme, { prefs: { pinnedLibraries: [2, 1] } }, async (s, ok) => {
    const { page } = s;
    await load(page, '#/settings/profile/menu');
    const row = (name) => page.locator('main div').filter({ has: page.getByRole('switch', { name: `Pin ${name}`, exact: true }) }).last();
    const ids = { Films: 1, TV: 2, Music: 3 };
    let pinned = [2, 1];
    const step = async (lib, control, dir, focusWant) => {
      const loc = control === 'Pin' ? row(lib).getByRole('switch') : row(lib).getByRole('button', { name: control, exact: true });
      const want = movePinned(pinned, ids[lib], dir);
      const n = await toastCount(page);
      const body = await patchOf(page, () => press(loc, control === 'Pin' ? 'Space' : 'Enter'));
      ok(`${lib} ${control}${control === 'Pin' ? ` (${dir})` : ''} sends pinnedLibraries ${JSON.stringify(want)}`, body && isDeepStrictEqual(body.prefs, { pinnedLibraries: want }), JSON.stringify(body));
      pinned = want;
      await toastSince(page, n, 'Menu saved');
      const target = focusWant === 'Pin' ? row(lib).getByRole('switch') : row(lib).getByRole('button', { name: focusWant, exact: true });
      await sleep(150);
      ok(`${lib} ${control}: focus on ${lib}'s ${focusWant}`, await isFocused(target), await focusText(page));
    };
    await step('Films', 'Move up', -1, 'Pin'); // [1, 2]: Films first, its Move up now disabled
    await step('Films', 'Move down', 1, 'Pin'); // [2, 1]: Films last, its Move down now disabled
    await step('Music', 'Pin', 'pin', 'Pin'); // [2, 1, 3]
    await step('Music', 'Move up', -1, 'Move up'); // [2, 3, 1]: still not first
    await step('TV', 'Move down', 1, 'Move down'); // [3, 2, 1]
    await step('Music', 'Pin', 'unpin', 'Pin'); // [2, 1]
  });
}

// ---------------- profile: Playback, Listening, Account, the password form; Kids ----------------
for (const theme of desktop('profile')) {
  const prefs = { quality: null, subtitleSize: null, subtitleLanguage: null, audioLanguage: null, autoplayNext: null, skipIntros: null, levelVolume: null, spokenBack: null, spokenForward: null };
  await leg('profile', theme, { prefs }, async (s, ok) => {
    const { page } = s;
    await load(page, '#/settings/profile/playback');
    // S02-01: the rail's sections in the spec's order; one h2, no panel inside a panel, in every one.
    ok('the rail lists the sections in order', isDeepStrictEqual(await page.locator('main a[data-section]').evaluateAll((l) => l.map((a) => a.dataset.section)), ['appearance', 'playback', 'menu', 'home', 'listening', 'stats', 'apps', 'devices', 'account']));
    for (const x of SECTIONS.profile) {
      await section(page, 'profile', x.id);
      const heads = await page.locator('main h2').allTextContents();
      ok(`${x.id}: one h2`, heads.length === 1, heads.join());
    }
    // S02-05: every Playback row has its hint, and reads as label, then hint.
    await section(page, 'profile', 'playback');
    const HINTS = [
      ['Default quality', 'Lower quality converts video on the server to save bandwidth.'],
      ['Subtitle size', 'How big subtitles are, on every device.'],
      ['Preferred subtitle language', 'Two-letter code. Leave empty to only show forced subtitles.'],
      ['Preferred audio language', "Two-letter code, for example en. Leave empty to use each title's own."],
      ['Play the next episode automatically', 'When an episode ends, the next one starts.'],
      ['Skip intros automatically', 'You can still choose Watch it when it skips.'],
    ];
    const read = await page.locator('main section :is(select, input)').evaluateAll((l) => l.map((e) => ['aria-labelledby', 'aria-describedby'].map((a) => (e.getAttribute(a) || '').split(' ').map((id) => document.getElementById(id)?.textContent).join(' '))));
    ok('Playback: every row has its label and hint, in order', isDeepStrictEqual(read, HINTS), JSON.stringify(read));
    const sends = async (what, act, want) => {
      const body = await patchOf(page, act);
      ok(`${what} sends ${JSON.stringify(want)}`, body && isDeepStrictEqual(body.prefs, want), JSON.stringify(body));
    };
    await sends('Default quality 720p', () => page.getByLabel('Default quality', { exact: true }).selectOption('720'), { quality: '720' });
    await sends('Subtitle size Large', () => page.getByLabel('Subtitle size', { exact: true }).selectOption({ label: 'Large' }), { subtitleSize: 1.3 });
    await sends('Preferred subtitle language "EN"', async () => { await page.getByLabel('Preferred subtitle language', { exact: true }).fill('EN'); await page.keyboard.press('Tab'); }, { subtitleLanguage: 'en' });
    await sends('Preferred audio language "fr"', async () => { await page.getByLabel('Preferred audio language', { exact: true }).fill('fr'); await page.keyboard.press('Tab'); }, { audioLanguage: 'fr' });
    await sends('Play the next episode automatically (off)', () => press(page.getByRole('switch', { name: /^Play the next episode automatically/ }), 'Space'), { autoplayNext: false });
    await sends('Skip intros automatically (on)', () => press(page.getByRole('switch', { name: /^Skip intros automatically/ }), 'Space'), { skipIntros: true });
    await section(page, 'profile', 'listening');
    await sends('Even out volume between songs (off)', () => press(page.getByRole('switch', { name: /^Even out volume between songs/ }), 'Space'), { levelVolume: false });
    await sends('Skip back 30 seconds', () => page.getByLabel('Skip back', { exact: true }).selectOption({ label: '30 seconds' }), { spokenBack: 30 });
    await sends('Skip forward 60 seconds', () => page.getByLabel('Skip forward', { exact: true }).selectOption({ label: '60 seconds' }), { spokenForward: 60 });
    await section(page, 'profile', 'account');
    const name = page.getByLabel('Display name', { exact: true });
    const body = await patchOf(page, async () => { await name.fill('Settings check'); await page.keyboard.press('Tab'); });
    ok('Display name sends PATCH /api/me { displayName }', body?.displayName === 'Settings check', JSON.stringify(body));
    // The password form: new passwords that don't match.
    await page.getByLabel('Current password', { exact: true }).fill('not-the-password');
    await page.getByLabel('New password', { exact: true }).fill('abcdefgh1');
    await page.getByLabel('Confirm new password', { exact: true }).fill('abcdefgh2');
    const n = await toastCount(page);
    const before = s.requests.length;
    await page.getByRole('button', { name: 'Change password', exact: true }).click();
    ok('mismatched new passwords: the toast "New passwords don\'t match"', await toastSince(page, n, "New passwords don't match"));
    await sleep(300);
    ok('mismatched new passwords: nothing sent', !s.requests.slice(before).some((r) => /password/.test(r.path)), s.requests.slice(before).map((r) => r.path).join(', '));
    ok('an Account card (not the Kids "Profile" card)', (await panel(page, 'Account').count()) === 1 && (await page.getByRole('heading', { name: 'Profile', level: 2, exact: true }).count()) === 0);
    // Left while a request is on its way: when its answer comes, the toast today's page gave still shows, and nothing
    // else does (no error toast, no error in the console). The answer is held until the page has gone to Search.
    const leftMidway = async (what, method, path, id, act, want) => {
      await load(page, `#/settings/profile/${id}`);
      let release;
      const held = new Promise((r) => (release = r));
      const re = new RegExp(`/api${path.replace(/[/]/g, '\\/')}$`);
      const hold = async (route) => (route.request().method() === method ? (await held, route.fallback()) : route.fallback());
      await page.route(re, hold);
      const asked = page.waitForRequest((r) => r.method() === method && re.test(new URL(r.url()).pathname), { timeout: 5000 }).then(() => true, () => false);
      await act();
      const sentIt = await asked;
      await hashTo(page, '#/search');
      const n = await toastCount(page);
      const errs = s.errors.length;
      release();
      await sleep(800);
      await page.unroute(re, hold);
      const toasts = [...new Set(await page.evaluate((n) => window.__toasts.slice(n), n))]; // a toast can be noted twice as it is put up
      const newErrs = s.errors.slice(errs).map((e) => e.split('\n')[0]);
      ok(`${what}, page left before the answer: toasts ${JSON.stringify(want)}, no error in the console`, sentIt && isDeepStrictEqual(toasts, want) && !newErrs.length, `sent=${sentIt} toasts=${JSON.stringify(toasts)} errors=${newErrs.join(' | ')}`);
      s.errors.splice(errs); // reported here, not again at the end of the leg
    };
    await leftMidway('Revoke an app password', 'DELETE', '/me/app-passwords/9701', 'apps', async () => {
      await press(page.getByRole('button', { name: 'Revoke Symfonium on my phone', exact: true }));
      await press(page.getByRole('group', { name: 'Revoke Symfonium on my phone?' }).getByRole('button', { name: 'Revoke', exact: true }));
    }, ['Revoked Symfonium on my phone']);
    await leftMidway('Make an app password', 'POST', '/me/app-passwords', 'apps', async () => {
      await panel(page, 'Apps').getByLabel('Name', { exact: true }).fill('Left midway');
      await press(page.getByRole('button', { name: 'Add an app password', exact: true }));
    }, []);
    await leftMidway('Approve a Quick Connect code', 'POST', '/quickconnect/approve', 'devices', async () => {
      await page.getByLabel('Code', { exact: true }).fill('ABC123');
      await press(page.getByRole('button', { name: 'Approve', exact: true }));
    }, ['Signed in Lounge TV']);
    await leftMidway('Change password', 'POST', '/me/password', 'account', async () => {
      await page.getByLabel('Current password', { exact: true }).fill('not-the-password');
      await page.getByLabel('New password', { exact: true }).fill('abcdefgh1');
      await page.getByLabel('Confirm new password', { exact: true }).fill('abcdefgh1');
      await press(page.getByRole('button', { name: 'Change password', exact: true }));
    }, ['Password changed. Other devices were signed out.']);
  });
  await leg('profile: kids', theme, { who: 'kids' }, async (s, ok) => {
    const { page } = s;
    // S02-01: Quick Connect only when the server has it.
    const heads = () => page.locator('main h3').allTextContents();
    await load(page, '#/settings/profile/devices');
    const withIt = await heads();
    const off = await override(page, '/api/status', async (route) => { const r = await route.fetch(); json(route, { ...(await r.json()), quickConnect: false }); });
    await load(page, '#/settings/profile/devices');
    const without = await heads();
    await off();
    ok('Devices: Quick Connect and Install Atomix; without Quick Connect on the server, Install Atomix alone', isDeepStrictEqual(withIt, ['Quick Connect', 'Install Atomix']) && isDeepStrictEqual(without, ['Install Atomix']), `${withIt} | ${without}`);
    await load(page, '#/settings/profile/account');
    ok('Kids: the rail calls Account "Profile"', ((await page.locator('main a[data-section="account"]').textContent()) || '').startsWith('Profile'));
    const card = panel(page, 'Profile');
    ok('the "Profile" card with "Kids profile" and Switch profile', (await card.getByText('Kids profile', { exact: true }).isVisible()) && (await card.getByRole('link', { name: 'Switch profile' }).isVisible()));
    ok('no Account card and no password form', (await page.getByRole('heading', { name: 'Account', exact: true }).count()) === 0 && (await page.getByRole('button', { name: 'Change password' }).count()) === 0 && (await page.getByLabel('Current password').count()) === 0);
  });
}

// ---------------- household ----------------
for (const theme of desktop('household')) {
  await leg('household', theme, {}, async (s, ok) => {
    const { page } = s;
    const meName = s.status.profile.name;
    await load(page, '#/settings/profile');
    await page.keyboard.press('ArrowDown'); // the remote: pages start with a control focused
    await hashTo(page, '#/settings/profiles');
    ok('first focus (keyboard) on "Add profile"', await isFocused(page.getByRole('button', { name: 'Add profile', exact: true })), await focusText(page));
    await rowAct(page, 'Rowan', 'Edit');
    ok('Edit opens the "Edit Rowan" dialog', await dialog(page, 'Edit Rowan').waitFor({ timeout: 4000 }).then(() => true, () => false));
    await page.keyboard.press('Escape');
    await until(page, () => !document.querySelector('dialog[open]'), null, 3000);
    // Delete Kids: asked first, then sent; the list that comes back no longer has it.
    const list = await page.evaluate(() => fetch('/api/profiles').then((r) => r.json()));
    const off = await override(page, '/api/profiles', (route) => json(route, list.filter((p) => p.id !== 9101)));
    await rowAct(page, 'Kids', 'Delete');
    const ask = dialog(page, 'Delete Kids?');
    ok('Delete asks "Delete Kids?" first, and nothing is sent yet', (await ask.waitFor({ timeout: 4000 }).then(() => true, () => false)) && !sentOf(page, 'DELETE', /profiles/).length);
    await press(ask.getByRole('button', { name: 'Delete profile', exact: true }));
    await sleep(500);
    ok('Delete sends DELETE /api/profiles/9101', sentOf(page, 'DELETE', /^\/api\/profiles\/9101$/).length === 1, JSON.stringify(page.__sent.slice(-2)));
    await until(page, () => ![...document.querySelectorAll('main button')].some((b) => /(^| )Kids$/.test(b.getAttribute('aria-label') || '')), null, 4000);
    await settle(page);
    const next = await page.evaluate(() => { const a = document.activeElement; return (a?.getAttribute('aria-label') || a?.textContent || '').trim(); });
    ok('(new) after Delete, focus is on the next row ("Little one"), not "Add profile"', / Little one$/.test(next), await focusText(page));
    await off();
    // Saving the profile in use as a Kids profile: Household goes at once.
    const mine = list.map((p) => (p.id === s.status.profile.id ? { ...p, isPrimary: false } : p));
    const off2 = await override(page, '/api/profiles', (route) => json(route, mine));
    await load(page, '#/settings/profiles');
    await rowAct(page, meName, 'Edit');
    const edit = dialog(page, `Edit ${meName}`);
    await edit.waitFor({ timeout: 4000 });
    await edit.getByRole('checkbox', { name: 'Kids profile', exact: true }).check();
    const beforeSave = s.requests.length;
    await edit.getByRole('button', { name: 'Save', exact: true }).click();
    await until(page, () => location.hash === '#/settings' && !document.querySelector('dialog[open]'), null, 4000);
    await settle(page);
    const asked = s.requests.slice(beforeSave).filter((r) => r.method === 'GET' && /^\/api\/profiles(\?|$)/.test(r.path)).length;
    ok('… and the Household tab, gone, asks nothing more (no GET /api/profiles)', asked === 0, `${asked} asked`);
    const hasHousehold = await page.getByRole('link', { name: 'Household', exact: true }).count();
    const kidsSent = sentOf(page, 'PATCH', new RegExp(`^/api/profiles/${s.status.profile.id}$`)).some((x) => x.body?.kids === true);
    // Not "(new)" as the brief has it: today's refreshView() rebuild already does this (the spec keeps it on purpose).
    ok('saving the profile in use as a Kids profile lands on #/settings with no Household tab', kidsSent && (await hashNow(page)) === '#/settings' && !hasHousehold, `kids sent ${kidsSent}, ${await hashNow(page)}, Household links: ${hasHousehold}`);
    await off2();
  });
}

// ---------------- libraries ----------------
for (const theme of desktop('libraries')) {
  await leg('libraries', theme, {}, async (s, ok) => {
    const { page } = s;
    await load(page, '#/settings/profile');
    await page.keyboard.press('ArrowDown');
    await hashTo(page, '#/settings/libraries');
    ok('first focus (keyboard) on "Add library"', await isFocused(page.getByRole('button', { name: 'Add library', exact: true })), await focusText(page));
    const films = panel(page, 'Films');
    let n = await toastCount(page);
    await films.getByRole('button', { name: 'Scan now', exact: true }).click();
    ok('Scan now: POST /api/libraries/1/scan and the toast "Scan started"', (await toastSince(page, n, 'Scan started')) && sentOf(page, 'POST', /^\/api\/libraries\/1\/scan$/).length === 1);
    n = await toastCount(page);
    await panel(page, 'Lake house films').getByRole('button', { name: 'Sync now', exact: true }).click();
    ok('Sync now (a remote library): POST /api/libraries/5/scan and the toast "Sync started"', (await toastSince(page, n, 'Sync started')) && sentOf(page, 'POST', /^\/api\/libraries\/5\/scan$/).length === 1);
    // Remove missing titles: the question in the panel, focus on Remove; Cancel puts it back on the panel's first action.
    await films.getByRole('button', { name: 'More options for Films', exact: true }).click();
    await page.locator('dialog[open]').getByRole('button', { name: 'Remove missing titles', exact: true }).click();
    const question = films.getByRole('group', { name: 'Remove missing titles' });
    ok('Remove missing titles: "Remove 2 titles whose files are gone?" in the panel', await question.getByText('Remove 2 titles whose files are gone?', { exact: true }).waitFor({ timeout: 4000 }).then(() => true, () => false));
    ok('Remove missing titles: focus on Remove', await until(page, () => document.activeElement?.textContent.trim() === 'Remove', null, 2000) && (await isFocused(question.getByRole('button', { name: 'Remove', exact: true }))), await focusText(page));
    await question.getByRole('button', { name: 'Cancel', exact: true }).click();
    ok('Remove missing titles: Cancel puts focus on the panel\'s first action (Scan now)', await isFocused(films.getByRole('button', { name: 'Scan now', exact: true })), await focusText(page));
    ok('Cancel: the question goes and nothing is removed', (await question.count()) === 0 && !sentOf(page, 'POST', /remove-missing/).some((x) => !x.body?.dryRun));
    // Asked again, then Remove: sent, the toast, the menus and the tab read again; the focus on the panel's first action.
    await films.getByRole('button', { name: 'More options for Films', exact: true }).click();
    await page.locator('dialog[open]').getByRole('button', { name: 'Remove missing titles', exact: true }).click();
    await question.getByRole('button', { name: 'Remove', exact: true }).waitFor({ timeout: 4000 });
    n = await toastCount(page);
    const libReads = () => s.requests.filter((x) => x.method === 'GET' && x.path === '/api/libraries').length;
    const reads = libReads();
    await question.getByRole('button', { name: 'Remove', exact: true }).click();
    ok('Remove: POST remove-missing (not a dry run), the toast "Removed 2 titles", the question goes', (await toastSince(page, n, 'Removed 2 titles')) && sentOf(page, 'POST', /^\/api\/admin\/libraries\/1\/remove-missing$/).some((x) => !x.body?.dryRun) && (await question.count()) === 0);
    await settle(page);
    ok('Remove: the libraries are read again (the menus, then the tab)', libReads() >= reads + 2, `${libReads() - reads} reads`);
    ok('(new) Remove: focus on the panel\'s first action (Scan now)', await isFocused(films.getByRole('button', { name: 'Scan now', exact: true })), await focusText(page));
    // Delete: asked, then sent.
    await films.getByRole('button', { name: 'Delete library', exact: true }).click();
    const ask = dialog(page, 'Delete Films?');
    ok('Delete asks "Delete Films?" first, and nothing is sent yet', (await ask.waitFor({ timeout: 4000 }).then(() => true, () => false)) && !sentOf(page, 'DELETE', /libraries/).length);
    await ask.getByRole('button', { name: 'Delete library', exact: true }).click();
    ok('Delete sends DELETE /api/libraries/1', await until(page, () => !document.querySelector('dialog[open]'), null, 3000) && (await sleep(300), sentOf(page, 'DELETE', /^\/api\/libraries\/1$/).length === 1));
    await settle(page);
    // The made-up answers still list what was deleted; the focus goes where it would go had it gone (the next one).
    ok('(new) after Delete, focus on the next library\'s first action (TV: Scan now)', await isFocused(panel(page, 'TV').getByRole('button', { name: 'Scan now', exact: true })), await focusText(page));
    await panel(page, 'Connected servers').locator('.server-row').first().getByRole('button', { name: 'Disconnect', exact: true }).click();
    await dialog(page, 'Disconnect Lake house?').getByRole('button', { name: 'Disconnect', exact: true }).click();
    await until(page, () => !document.querySelector('dialog[open]'), null, 3000);
    await settle(page);
    ok('Disconnect a server sends DELETE /api/servers/9401', sentOf(page, 'DELETE', /^\/api\/servers\/9401$/).length === 1);
    ok('(new) after removing a server, focus on the next server\'s first action (Studio: Sign in again)', await isFocused(panel(page, 'Connected servers').getByRole('button', { name: 'Sign in again', exact: true })), await focusText(page));
    const rowOf = (name) => page.getByRole('row').filter({ has: page.getByRole('cell', { name, exact: true }) });
    await rowOf('Rainy Sunday films').getByRole('button', { name: 'Delete', exact: true }).click();
    await dialog(page, 'Delete this collection?').getByRole('button', { name: 'Delete collection', exact: true }).click();
    await until(page, () => !document.querySelector('dialog[open]'), null, 3000);
    await settle(page);
    ok('Delete a collection sends DELETE /api/collections/9501', sentOf(page, 'DELETE', /^\/api\/collections\/9501$/).length === 1);
    ok('(new) after deleting a collection, focus on the next row\'s first action (The Long Road Collection: Rename)', await isFocused(rowOf('The Long Road Collection').getByRole('button', { name: 'Rename', exact: true })), await focusText(page));
    // The connected servers' state lines.
    const servers = await panel(page, 'Connected servers').innerText();
    const lines = ['No longer on Lake house: Lake house shows', 'Sign in again', "Can't reach Garage", 'Not synced yet', 'via Plex relay (slow)'];
    const missing = lines.filter((l) => !servers.includes(l));
    ok('server rows show their state lines (synced, gone, sign in again, can\'t reach, not synced, relay)', !missing.length && /Synced \S+/.test(servers), missing.join(' | '));
    // Collections: Hide and Show send PATCH.
    const row = (name) => page.getByRole('row').filter({ has: page.getByRole('cell', { name, exact: true }) });
    await row('The Long Road Collection').getByRole('button', { name: 'Hide', exact: true }).click();
    await sleep(400);
    ok('Hide sends PATCH /api/collections/9502 { hidden: true }', sentOf(page, 'PATCH', /^\/api\/collections\/9502$/).some((x) => isDeepStrictEqual(x.body, { hidden: true })));
    await settle(page);
    await row('Harbour Lights Saga').getByRole('button', { name: 'Show', exact: true }).click();
    await sleep(400);
    ok('Show sends PATCH /api/collections/9503 { hidden: false }', sentOf(page, 'PATCH', /^\/api\/collections\/9503$/).some((x) => isDeepStrictEqual(x.body, { hidden: false })));
    await settle(page);
    // Focus after Rename collection and after Hide (keyboard).
    await page.keyboard.press('ArrowDown');
    await press(row('The Long Road Collection').getByRole('button', { name: 'Rename', exact: true }));
    const rename = dialog(page, 'Rename collection');
    await rename.waitFor({ timeout: 4000 });
    await rename.getByLabel('Name', { exact: true }).fill('The Long Road Films');
    await page.keyboard.press('Enter');
    await until(page, () => !document.querySelector('dialog[open]'), null, 4000);
    ok('Rename sends PATCH /api/collections/9502 { name }', sentOf(page, 'PATCH', /^\/api\/collections\/9502$/).some((x) => x.body?.name === 'The Long Road Films'));
    await settle(page);
    const inRow = (name) => row(name).evaluate((r) => r.contains(document.activeElement)).catch(() => false);
    ok('(new) after Rename collection, focus stays on that row', await inRow('The Long Road Collection'), await focusText(page));
    await press(row('The Long Road Collection').getByRole('button', { name: 'Hide', exact: true }));
    await sleep(300);
    await settle(page);
    ok('(new) after Hide, focus stays on that row', await inRow('The Long Road Collection'), await focusText(page));
    // No libraries: no Collections panel.
    const p2 = await preparePage(s, await s.context.newPage(), { noLibraries: true });
    await load(p2, '#/settings/libraries');
    ok('no libraries: "No libraries yet" and no Collections panel', (await p2.getByText('No libraries yet', { exact: true }).isVisible()) && (await p2.getByRole('heading', { name: 'Collections' }).count()) === 0);
  });
}

// ---------------- users ----------------
for (const theme of desktop('users')) {
  await leg('users', theme, {}, async (s, ok) => {
    const { page } = s;
    const me = s.status.user.username;
    await load(page, '#/settings/users');
    const people = await page.getByRole('table').getByRole('row').allInnerTexts();
    const want = [s.status.user.displayName, 'Sam', 'Rowan', 'Nana', 'Jo'];
    ok('a row for each person', people.length === 6 && want.every((w) => people.some((r) => r.startsWith(w))), people.map((r) => r.split('\n')[0]).join(', '));
    const mine = await rowActions(page, me);
    const sams = await rowActions(page, 'sam');
    ok('your own row has Edit and no Delete', mine.includes('Edit') && !mine.includes('Delete'), mine.join(', '));
    ok('another person\'s row has Delete', sams.includes('Delete'), sams.join(', '));
    await rowAct(page, 'sam', 'Delete');
    const ask = dialog(page, 'Delete sam?');
    ok('Delete asks "Delete sam?" first, and nothing is sent yet', (await ask.waitFor({ timeout: 4000 }).then(() => true, () => false)) && !sentOf(page, 'DELETE', /users/).length);
    await ask.getByRole('button', { name: 'Delete user', exact: true }).click();
    await until(page, () => !document.querySelector('dialog[open]'), null, 3000);
    await sleep(300);
    ok('Delete sends DELETE /api/users/9201', sentOf(page, 'DELETE', /^\/api\/users\/9201$/).length === 1);
    await settle(page);
    // An edit saved, then the list read again fails (500, then null): the sentence as a toast, the rows stay, the focus
    // stays where the dialog left it, nothing in the console.
    for (const [kind, answer, text] of [['500', (route) => json(route, { error: 'The database is busy.' }, 500), "Couldn't load the people. The database is busy."], ['null', (route) => json(route, null), "Couldn't load the people. Try again in a moment."]]) {
      await load(page, '#/settings/users');
      const rowsBefore = await page.getByRole('table').getByRole('row').count();
      await rowAct(page, 'sam', 'Edit');
      const edit = dialog(page, 'Edit sam');
      await edit.waitFor({ timeout: 4000 });
      const off = await override(page, '/api/users', answer);
      const n = await toastCount(page);
      const e0 = s.errors.length;
      await edit.getByRole('button', { name: 'Save', exact: true }).click();
      const said = await toastSince(page, n, text);
      await until(page, () => !document.querySelector('dialog[open]'), null, 3000);
      await sleep(300);
      forgiveNoise(s, e0);
      const errs = s.errors.slice(e0).map((e) => e.split('\n')[0]);
      const rows = await page.getByRole('table').getByRole('row').count();
      const focused = (await isFocused(page.getByRole('button', { name: 'Edit sam', exact: true }))) || (await isFocused(page.getByRole('button', { name: 'More options for sam', exact: true })));
      ok(`an edit saved, then the list's re-read answered ${kind}: the toast "${text}", the rows stay, focus on sam's row, nothing in the console`,
        sentOf(page, 'PATCH', /^\/api\/users\/9201$/).length > 0 && said && rows === rowsBefore && rows > 1 && focused && !errs.length,
        `toast ${said}, rows ${rowsBefore} -> ${rows}, focus ${await focusText(page)}, errors: ${errs.join(' | ') || 'none'}`);
      await off();
    }
  });
}

// ---------------- plugins ----------------
for (const theme of desktop('plugins')) {
  await leg('plugins', theme, {}, async (s, ok) => {
    const { page } = s;
    await load(page, '#/settings/plugins');
    const attic = panel(page, /^Attic TV\b/);
    // The settings form: every field.
    await attic.getByText('Settings', { exact: true }).click();
    await attic.getByRole('button', { name: 'Save settings', exact: true }).click();
    await sleep(500);
    const cfg = sentOf(page, 'PUT', /^\/api\/admin\/plugins\/attic-tv\/config$/).at(-1)?.body;
    const want = { playlist: 'D:\\Media\\Live\\attic.m3u', token: 'made-up-token-0000', startNumber: '1', refresh: '6', numbering: 'order', skip: 'Shop TV\nTraffic Now', radio: true };
    ok('the settings form sends every field (boolean as true/false, the rest as strings)', isDeepStrictEqual(cfg, want), JSON.stringify(cfg));
    // An action: disabled while it runs, then its message.
    const off = await override(page, '/api/admin/plugins/attic-tv/actions/tidy', async (route) => { await sleep(900); return route.fallback(); }, 'POST');
    const tidy = attic.getByRole('button', { name: 'Tidy the logo cache', exact: true });
    const n = await toastCount(page);
    await tidy.click();
    ok('an action button is disabled while it runs', await until(page, () => [...document.querySelectorAll('main button')].some((b) => b.textContent.trim() === 'Tidy the logo cache' && b.disabled), null, 600));
    ok('the action\'s message is toasted ("Tidied 12 logos.")', await toastSince(page, n, 'Tidied 12 logos.'));
    ok('the action button is enabled again', await until(page, () => [...document.querySelectorAll('main button')].some((b) => b.textContent.trim() === 'Tidy the logo cache' && !b.disabled), null, 2000));
    await off();
    // Refresh now.
    await attic.getByRole('button', { name: 'Refresh now', exact: true }).first().click();
    await sleep(500);
    ok('Refresh now posts to /api/live/sources/attic-tv%2Fplaylist/refresh', sentOf(page, 'POST', /^\/api\/live\/sources\/attic-tv(%2F|\/)playlist\/refresh$/).length === 1, JSON.stringify(page.__sent.map((x) => x.path)));
    await settle(page);
    // The switch.
    await press(panel(page, /^Attic TV\b/).getByRole('switch'), 'Space');
    await sleep(500);
    ok('the switch sends POST /api/admin/plugins/attic-tv/enabled { enabled: false }', sentOf(page, 'POST', /^\/api\/admin\/plugins\/attic-tv\/enabled$/).some((x) => isDeepStrictEqual(x.body, { enabled: false })));
    await settle(page);

    // The settings form as drawn: values are properties (no value/checked/selected attribute), the textarea's text is its child.
    await load(page, '#/settings/plugins');
    const markup = await page.evaluate(() => {
      const area = document.querySelector('main .plugin-form textarea');
      return {
        attrs: document.querySelectorAll('main input[value], main textarea[value], main input[checked], main option[selected]').length,
        area: area ? [area.childNodes.length, area.firstChild?.nodeType, area.firstChild?.data] : null,
        password: [...document.querySelectorAll('main .plugin-form input')].filter((i) => i.type === 'password').length,
      };
    });
    ok('the plugin forms: no value/checked/selected attribute, the textarea\'s text is its one child, the two secrets are password fields', markup.attrs === 0 && isDeepStrictEqual(markup.area, [1, 3, 'Shop TV\nTraffic Now']) && markup.password === 2, JSON.stringify(markup));

    // Another plugin's switch: the list is read again (and nothing else), and what is being typed in a form stays.
    const attic2 = panel(page, /^Attic TV\b/);
    await attic2.getByText('Settings', { exact: true }).click();
    const playlist = attic2.getByLabel('Playlist address', { exact: true });
    const skip = attic2.getByLabel('Channels to leave out (one per line)', { exact: true });
    await playlist.fill('E:\\Typed\\while.m3u');
    await skip.fill('Typed TV');
    const reads = s.requests.length;
    await press(panel(page, /^Night Sky Subtitles\b/).getByRole('switch'), 'Space');
    await sleep(600);
    await settle(page);
    const after = s.requests.slice(reads).filter((r) => r.method === 'GET');
    ok('another plugin\'s switch reads the plugins again', after.some((r) => r.path === '/api/admin/plugins'), JSON.stringify(after.map((r) => r.path)));
    ok('… and not the libraries (the Live TV tab waits for the next refreshLibraries, as before)', !after.some((r) => r.path.startsWith('/api/libraries')), JSON.stringify(after.map((r) => r.path)));
    const typed = [await playlist.inputValue(), await skip.inputValue()];
    ok('(new) what is being typed in a plugin\'s settings survives another plugin\'s switch', isDeepStrictEqual(typed, ['E:\\Typed\\while.m3u', 'Typed TV']), JSON.stringify(typed));

    // A switch whose save fails, as before: the person is told, nothing is read again, the switch stays as flipped.
    const offFail = await override(page, '/api/admin/plugins/night-sky/enabled', (route) => json(route, { error: 'The database is busy.' }, 500), 'POST');
    const sky = panel(page, /^Night Sky Subtitles\b/).getByRole('switch');
    const n2 = await toastCount(page);
    const r2 = s.requests.length;
    const e3 = s.errors.length;
    await press(sky, 'Space');
    ok(`a switch whose save fails says what failed, then why (Couldn't enable Night Sky Subtitles. The database is busy.)`, await toastSince(page, n2, "Couldn't enable Night Sky Subtitles. The database is busy."));
    await sleep(500);
    await settle(page);
    forgiveNoise(s, e3); // the 500 itself
    const rereads = s.requests.slice(r2).filter((r) => r.method === 'GET' && r.path === '/api/admin/plugins').length;
    ok('… nothing is read again, and the switch still shows what the person chose (On)', rereads === 0 && (await sky.isChecked()) === true, `re-reads ${rereads}, checked ${await sky.isChecked()}`);
    const e4 = s.errors.slice(e3).map((e) => e.split('\n')[0]);
    ok('(new) … and nothing in the console', !e4.length, e4.slice(0, 2).join(' | '));
    await offFail();

    // /api/live/status failing, or not what it should be: the plugins still draw (without the live source's block).
    const liveCases = [
      ...Object.entries(ANSWERS).map(([kind, [answer]]) => [kind, answer, 0]),
      ['{ sources: "x" }', (route) => json(route, { sources: 'x' }), 0],
      ['rows that are not rows, lists that are not lists', (route) => json(route, { sources: [null, { id: 'attic-tv/playlist', lastRefresh: FIXED_NOW - 3600000, unmatched: 'A', unmatchedRadio: { count: 2, names: 'B' } }] }), 1],
    ];
    for (const [kind, answer, blocks] of liveCases) {
      const off = await override(page, '/api/live/status', answer);
      const e0 = s.errors.length;
      await load(page, '#/settings/plugins');
      const drawn = await panel(page, /^Attic TV\b/).isVisible().catch(() => false);
      const problem = (await mainText(page)).includes("Couldn't load the plugins");
      const live = await page.locator('main .plugin-live').count();
      forgiveNoise(s, e0); // the 500 or aborted request itself
      const errs = s.errors.slice(e0).map((e) => e.split('\n')[0]);
      const name = `/api/live/status answered ${kind}: the plugins draw, ${blocks} live source block${blocks === 1 ? '' : 's'}, no console error`;
      ok(kind.startsWith('{') || kind.startsWith('rows') ? `(new) ${name}` : name, drawn && !problem && live === blocks && !errs.length, `drawn ${drawn}, problem ${problem}, blocks ${live}, errors: ${errs.slice(0, 2).join(' | ') || 'none'}`);
      await off();
    }
  });
}

// ---------------- server ----------------
for (const theme of desktop('server')) {
  await leg('server', theme, {}, async (s, ok) => {
    const { page } = s;
    await load(page, '#/settings/server');
    // S03-01: the rail's sections, in order, each with the controls listed for it (as named for a screen reader).
    const LISTED = {
      general: ['Server name', 'Sign-in page message', 'Default theme', "Ask who's watching after"],
      https: ['Use Tailscale (recommended)', 'Use Atomix’s own certificate', 'Off', 'Copy', 'HTTPS port', 'Save port'],
      metadata: ['TMDB API key', 'Test key', 'Language', 'Age ratings from'],
      playback: ['Convert video when needed', 'Hardware acceleration', 'CPU encoder speed', 'Max simultaneous conversions', 'Max software conversion height', 'Default quality for everyone', 'VAAPI device'],
      casting: ['Enable casting', 'Address the TV uses', 'Remove', 'Find devices again', 'Add a device by address…'],
      tasks: ['Rescan every (minutes)', 'Sync connected servers every (hours)', 'Check podcast feeds every (hours)', 'Picture cache (MB)', 'Seek-bar previews', 'Make preview clips for cards', 'Find TV intros, recaps and credits', 'Use shared skip times from TheIntroDB'],
      extras: ['Online trailers', 'Online lyrics', 'Make an API account at last.fm', 'API key', 'Shared secret'],
      signin: ['Quick Connect'],
      downloads: ['Allow downloads', 'Folder for prepared copies', 'Keep prepared copies under (GB)', 'Default quality', 'Downloads last offline (days)', 'Space per device (GB)'],
      arr: ['Copy address', 'Make a new address', 'Request address', 'Save request address'],
      home: ['Arrange the household’s Home', 'Add a web app'],
    };
    // Each web app's own buttons, or its "…" where they are folded.
    const webApps = (names) => ['Router', 'Homework help'].flatMap((x) => (names.includes(`More options for ${x}`) ? [`More options for ${x}`] : [`Edit ${x}`, `Remove from Home ${x}`]));
    const NEW_HINTS = {
      'Server name': 'Shown on the sign-in page and to casting devices.',
      'Sign-in page message': 'A line under the sign-in form, for example who to ask for an account.',
      'Default quality for everyone': 'Each profile can choose its own in Profile → Playback.',
      'Default quality': 'The quality new downloads are prepared in. Each download can choose another.',
      'Space per device (GB)': 'The most one device can keep for offline viewing.',
      'API key': 'From your Last.fm API account. Lets profiles scrobble what they play.',
      'Shared secret': 'Shown next to the API key on Last.fm.',
    };
    const rail = await page.locator('main a[data-section]').evaluateAll((l) => l.map((a) => a.dataset.section));
    ok('S03-01: the rail shows the 11 sections in order', isDeepStrictEqual(rail, Object.keys(LISTED)), rail.join());
    const given = {};
    const bare = [];
    for (const [id, want] of Object.entries(LISTED)) {
      await section(page, 'server', id);
      const got = await page.evaluate(() => {
        const sec = document.querySelector('main section[aria-labelledby="set-sec-title"]');
        const by = (e, a) => (e.getAttribute(a) || '').split(/\s+/).filter(Boolean).map((x) => document.getElementById(x)?.textContent || '').join(' ');
        const name = (e) => (by(e, 'aria-labelledby') || e.getAttribute('aria-label') || e.labels?.[0]?.textContent || e.textContent || '').trim();
        const all = [...sec.querySelectorAll('a[href], button, input, select')].filter((e) => e.checkVisibility({ visibilityProperty: true }));
        return { names: all.map(name), fields: all.filter((e) => e.matches('input, select, [role="radio"]')).map((e) => ({ name: name(e), hint: by(e, 'aria-describedby') || by(e.closest('[role="radiogroup"]') || e, 'aria-describedby') })), own: [...sec.querySelectorAll('[id$="-hint"], .set-row-hint')].map((e) => e.textContent.trim()).filter((x) => x.endsWith('Saves on its own.')).length, words: sec.innerText };
      });
      ok(`S03-01: ${id} holds its controls`, isDeepStrictEqual([...got.names].sort(), [...want, ...(id === 'home' ? webApps(got.names) : [])].sort()), got.names.join(' | '));
      bare.push(...got.fields.filter((f) => !f.hint).map((f) => `${id}: ${f.name}`));
      for (const f of got.fields) if (f.name in NEW_HINTS) given[f.name] = f.hint;
      const wantOwn = { https: 2, casting: 1, arr: 2, home: 2 }[id] || 0; // the rows that save on their own
      ok(`S03-05: ${id}: ${wantOwn || 'no'} row${wantOwn === 1 ? '' : 's'} say "Saves on its own."`, got.own === wantOwn, String(got.own));
    }
    ok('S03-05: every form control has a hint', !bare.length, bare.join('; '));
    ok('S03-05: the seven new hints', isDeepStrictEqual(given, NEW_HINTS), JSON.stringify(given));
    // An untouched form (Enter in a text field): the body sent equals today's. Every section has been on the page.
    await section(page, 'server', 'general');
    ok('untouched: no save bar', !(await page.getByRole('button', { name: 'Save changes', exact: true }).count()));
    await page.getByLabel('Server name', { exact: true }).press('Enter');
    await sleep(800);
    const body = sentOf(page, 'PUT', /^\/api\/admin\/settings$/).at(-1)?.body;
    if (process.env.RECORD === '1' && body) {
      fs.writeFileSync(PAYLOAD, `${JSON.stringify(body, null, 2)}\n`);
      console.log(`  (recorded ${PAYLOAD.pathname})`);
    }
    const recorded = fs.existsSync(PAYLOAD) ? JSON.parse(fs.readFileSync(PAYLOAD, 'utf8')) : null;
    ok('saving the untouched form sends the body recorded from today\'s page', recorded && isDeepStrictEqual(body, recorded), !recorded ? 'no recording: run with RECORD=1' : isDeepStrictEqual(body, recorded) ? '' : JSON.stringify(body));
    await settle(page);
    // Find devices again, and removing a device added by address.
    await section(page, 'server', 'casting');
    const before = s.requests.length;
    await page.getByRole('button', { name: 'Find devices again', exact: true }).click();
    ok('Find devices again asks with ?refresh=1 and lists the devices', await until(page, () => /Lounge TV/.test(document.querySelector('main').innerText) && !/Looking for devices/.test(document.querySelector('main').innerText), null, 4000) && s.requests.slice(before).some((r) => r.path === '/api/cast/devices?refresh=1'));
    const n = await toastCount(page);
    await page.locator("xpath=//main//button[normalize-space(.)='Remove'][contains(.., 'Bedroom TV')]").click();
    const ask = dialog(page, 'Remove Bedroom TV from cast devices?');
    ok('Remove (a device added by address) asks first', await ask.waitFor({ timeout: 4000 }).then(() => true, () => false));
    await ask.getByRole('button', { name: 'Remove from cast devices', exact: true }).click();
    ok('Remove sends DELETE /api/cast/devices/manual%3A10.0.0.41 and toasts "Bedroom TV removed from cast devices"', (await toastSince(page, n, 'Bedroom TV removed from cast devices')) && sentOf(page, 'DELETE', /^\/api\/cast\/devices\/manual(%3A|:)10\.0\.0\.41$/).length === 1, JSON.stringify(page.__sent.map((x) => x.path)));
    await settle(page);
    await section(page, 'server', 'metadata');
    const n2 = await toastCount(page);
    await page.getByRole('button', { name: 'Test key', exact: true }).click();
    ok('Test key toasts "Key works — found “The Long Road”"', await toastSince(page, n2, 'Key works — found “The Long Road”'));
    // Typing in Server name while the cast devices and the HTTPS card are still answering.
    const slow = async (route) => { await sleep(1500); return route.fallback(); };
    const off1 = await override(page, '/api/cast/devices', slow);
    const off2 = await override(page, '/api/admin/https', slow);
    await page.goto('about:blank');
    await page.goto(`${BASE}/#/settings/server`);
    await page.keyboard.press('Escape').catch(() => {});
    const name = page.getByLabel('Server name', { exact: true });
    await name.waitFor({ timeout: 10000 });
    await name.fill('Typed while loading');
    await settle(page, 1800); // both answers in, while General shows
    const kept = await name.inputValue();
    await section(page, 'server', 'casting');
    const lounge = /Lounge TV/.test(await mainText(page));
    await section(page, 'server', 'https');
    const secure = /Secure address:/.test(await mainText(page));
    await section(page, 'server', 'general');
    ok('S03-07: typing in Server name survives the cast devices and HTTPS answers', lounge && secure && kept === 'Typed while loading' && (await name.inputValue()) === 'Typed while loading', `${lounge} ${secure} "${kept}" "${await name.inputValue()}"`);
    await off1();
    await off2();

    // A save keeps what is typed; then, in today's order, the cast devices are asked for again, /api/status is read and
    // its server name goes in the brand.
    await load(page, '#/settings/server');
    const login = page.getByLabel('Sign-in page message', { exact: true });
    await login.fill('Typed before saving');
    const r0 = s.requests.length;
    const n3 = await toastCount(page);
    await page.getByRole('button', { name: 'Save changes', exact: true }).click();
    const saved = await toastSince(page, n3, 'Server settings saved');
    await settle(page);
    const asked = s.requests.slice(r0).map((r) => `${r.method} ${r.path}`);
    const at = (x) => asked.indexOf(x);
    const brand = (await page.locator('.brand-name').first().textContent().catch(() => null))?.trim();
    ok('a save toasts "Server settings saved" and keeps what was typed; then GET /api/cast/devices, then GET /api/status, and the brand shows its server name',
      saved && (await login.inputValue()) === 'Typed before saving' && at('PUT /api/admin/settings') >= 0 && at('PUT /api/admin/settings') < at('GET /api/cast/devices') && at('GET /api/cast/devices') < at('GET /api/status') && brand === s.status.serverName,
      `${saved} "${await login.inputValue()}" ${asked.join(', ')} brand "${brand}"`);
    // Filled by a script or a password manager, which say so with either event: sent. (The save reads the store, never the page.)
    for (const event of ['input', 'change']) {
      await load(page, '#/settings/server');
      await page.getByLabel('Server name', { exact: true }).evaluate((el, event) => { el.value = 'Filled'; el.dispatchEvent(new Event(event, { bubbles: true })); }, event);
      const n = page.__sent.length;
      await page.getByRole('button', { name: 'Save changes', exact: true }).click();
      await until(page, () => window.__toasts.some((t) => t.includes('Server settings saved')), null, 4000);
      const sent = page.__sent.slice(n).filter((x) => x.method === 'PUT' && x.path === '/api/admin/settings').at(-1)?.body;
      ok(`a field filled by a script that says so (${event}) is sent`, sent?.serverName === 'Filled', sent?.serverName);
      await settle(page);
    }
    // A failed save says what went wrong, and nothing reaches the console.
    await load(page, '#/settings/server');
    const e1 = s.errors.length;
    const offPut = await override(page, '/api/admin/settings', (route) => json(route, { error: 'The database is busy.' }, 500), 'PUT');
    const n4 = await toastCount(page);
    await page.getByLabel('Server name', { exact: true }).press('Enter');
    const failedSave = await toastSince(page, n4, "Couldn't save server settings. The database is busy.");
    await sleep(500);
    forgiveNoise(s, e1);
    ok(`(new) a failed save toasts "Couldn't save server settings. The database is busy." and nothing in the console`, failedSave && s.errors.length === e1, s.errors.slice(e1).map((e) => e.split('\n')[0]).join(' | '));
    await offPut();

    // Web apps: Remove asks first, sends the DELETE and reads the list again; Edit → Save reads it again and puts focus
    // on the row's first button.
    await load(page, '#/settings/server/home');
    await rowAct(page, 'Router', 'Edit');
    const edit = dialog(page, 'Edit Router');
    await edit.waitFor({ timeout: 4000 });
    const w0 = s.requests.length;
    await edit.getByRole('button', { name: 'Save', exact: true }).click();
    await until(page, () => !document.querySelector('dialog[open]'), null, 4000);
    await settle(page);
    // Focus: Edit Router where the row's buttons show (as today); where they are folded into "…" (Orbit), the row's "…"
    // (new: today's rebuilt list dropped the "…" the dialog returns focus to, so focus fell to the page).
    const editRouter = page.getByRole('button', { name: 'Edit Router', exact: true });
    const wide = await editRouter.isVisible().catch(() => false);
    const routerFocus = wide ? editRouter : page.getByRole('button', { name: 'More options for Router', exact: true });
    ok(wide ? 'Edit Router → Save sends PATCH /api/admin/web-apps/9601, reads the list again and focuses Edit Router' : '(new) Edit Router → Save sends PATCH /api/admin/web-apps/9601, reads the list again and focus stays on the row\'s "…"',
      sentOf(page, 'PATCH', /^\/api\/admin\/web-apps\/9601$/).length === 1 && s.requests.slice(w0).some((r) => r.method === 'GET' && r.path === '/api/admin/web-apps') && (await isFocused(routerFocus)),
      await focusText(page));
    await rowAct(page, 'Router', 'Remove from Home');
    const removeApp = dialog(page, 'Remove Router from Home?');
    ok('Remove (a web app) asks first', await removeApp.waitFor({ timeout: 4000 }).then(() => true, () => false));
    const w1 = s.requests.length;
    await removeApp.getByRole('button', { name: 'Remove from Home', exact: true }).click();
    await settle(page);
    ok('… then sends DELETE /api/admin/web-apps/9601 and reads the list again',
      sentOf(page, 'DELETE', /^\/api\/admin\/web-apps\/9601$/).length === 1 && s.requests.slice(w1).some((r) => r.method === 'GET' && r.path === '/api/admin/web-apps'));

    // The HTTPS card while the secure address is starting: it asks again every 2 s, what is typed stays (the form's
    // fields and the port), and the asking stops once it has started, and when the page is left.
    let busy = true;
    const httpsAsks = () => s.requests.filter((r) => r.path === '/api/admin/https').length;
    const offH = await override(page, '/api/admin/https', (route) => json(route, { mode: 'own', port: 9443, listening: false, secureUrl: null, sentence: null, command: null, name: null, portFixed: false, busy, own: null }));
    await load(page, '#/settings/server');
    const name2 = page.getByLabel('Server name', { exact: true });
    const port = page.getByLabel('HTTPS port', { exact: true });
    await name2.fill('Typed while starting');
    await section(page, 'server', 'https');
    await port.fill('9555');
    const h0 = httpsAsks();
    await sleep(4500);
    const polled = httpsAsks() - h0;
    ok('(new) … and the HTTPS port keeps what is typed', (await port.inputValue()) === '9555', `"${await port.inputValue()}"`);
    await section(page, 'server', 'general');
    ok('S03-07: while the secure address is starting, the card asks again every 2 s (2 or more in 4.5 s) and Server name keeps what is typed', polled >= 2 && (await name2.inputValue()) === 'Typed while starting', `${polled} asks, "${await name2.inputValue()}"`);
    const h9 = httpsAsks();
    await sleep(4500);
    ok('… and goes on while another section shows', httpsAsks() - h9 >= 2, `${httpsAsks() - h9}`);
    await section(page, 'server', 'https');
    ok('… the typed port still there', (await port.inputValue()) === '9555', `"${await port.inputValue()}"`);
    // Own saves are the card's: a change of mode shows in the section when it is opened again, and the request address too.
    await section(page, 'server', 'arr');
    const request = page.getByLabel('Request address', { exact: true });
    await request.fill('http://10.9.9.9:5055');
    await section(page, 'server', 'home');
    await section(page, 'server', 'arr');
    const typedRequest = await request.inputValue();
    const nReq = await toastCount(page);
    await request.press('Enter');
    ok('a request address typed is kept over a change of section; Enter saves it alone', typedRequest === 'http://10.9.9.9:5055' && (await toastSince(page, nReq, 'Request address saved')) && isDeepStrictEqual(sentOf(page, 'PUT', /settings$/).at(-1).body, { requestUrl: 'http://10.9.9.9:5055' }), typedRequest);
    ok('… the save bar counts only the Server name', (await page.locator('main form [role="status"]').first().textContent()) === 'You changed 1 setting in General.', await page.locator('main form [role="status"]').first().textContent());
    await section(page, 'server', 'https');
    busy = false;
    await sleep(2500);
    const h1 = httpsAsks();
    await sleep(4500);
    ok('… and stops asking once it has started', httpsAsks() === h1, `${httpsAsks() - h1} more`);
    busy = true;
    await load(page, '#/settings/server');
    await hashTo(page, '#/search');
    const h2 = httpsAsks();
    await sleep(4500);
    ok('… and stops asking when the page is left', httpsAsks() === h2, `${httpsAsks() - h2} more`);
    await offH();

    // The cards arrive with the page, each in its section: their first reads start before the web apps are asked for and are not
    // waited for. Here the three card requests are answered first (the cast devices twice: the address hint, then the
    // list) and /api/admin/web-apps only then; the first frame that shows the section (watched with
    // requestAnimationFrame from before the move) already has the HTTPS card's body, the devices or the webhook address.
    const cardPaths = ['/api/cast/devices', '/api/admin/https', '/api/admin/arr'];
    const CARD = { https: '.https-card', casting: '.cast-devices', arr: '.arr-card' };
    const firstFrame = async ({ at = 'https', hold = null, leave = false } = {}) => {
      await load(page, '#/settings/profile');
      const got = { '/api/cast/devices': 0, '/api/admin/https': 0, '/api/admin/arr': 0 };
      let release;
      const answered = new Promise((r) => (release = r));
      const offs = [];
      for (const p of cardPaths) {
        offs.push(await override(page, p, async (route) => {
          if (hold?.path === p) await hold.until;
          await (hold?.path === p && hold.answer ? hold.answer(route) : route.fallback());
          got[p]++;
          if (got['/api/cast/devices'] >= 2 && got['/api/admin/https'] && got['/api/admin/arr']) release();
        }));
      }
      offs.push(await override(page, '/api/admin/web-apps', async (route) => {
        if (leave) await hold.until; // the page is left before it shows
        else await Promise.race([answered, sleep(hold ? 0 : 3000)]);
        await sleep(hold ? 0 : 300);
        return route.fallback();
      }));
      await page.evaluate((sel) => {
        window.__firstFrame = null;
        const look = () => {
          const card = document.querySelector(`main ${sel}`);
          if (!card) return requestAnimationFrame(look);
          const text = (sel) => document.querySelector(sel)?.innerText.trim() || '';
          window.__firstFrame = { https: card.querySelector('.stack')?.children.length || 0, devices: text('main .cast-devices'), webhook: text('main .arr-address') };
        };
        requestAnimationFrame(look);
      }, CARD[at]);
      if (leave) {
        await page.evaluate(() => { location.hash = '/settings/server'; });
        await sleep(200);
        await hashTo(page, '#/search');
      } else await hashTo(page, `#/settings/server/${at}`);
      const frame = await page.evaluate(() => window.__firstFrame);
      return { frame, done: async () => { for (const off of offs) await off(); } };
    };
    for (const [at, right] of [['https', (f) => f.https > 0], ['casting', (f) => /Lounge TV/.test(f.devices) && !/Looking for devices/.test(f.devices)], ['arr', (f) => /\/api\/hooks\/arr\?key=made-up-webhook-key-0001$/.test(f.webhook)]]) {
      const { frame, done } = await firstFrame({ at });
      ok(`the cards' answers in before the web apps: the first frame of ${at} has its card filled in`, frame && right(frame), JSON.stringify(frame));
      await done();
    }
    {
      // A slow card does not hold the page: the HTTPS answer held 2 s; the page shows first, the card fills in after.
      let open;
      const gate = new Promise((r) => (open = r));
      const { frame, done } = await firstFrame({ hold: { path: '/api/admin/https', until: gate } });
      open();
      const filled = await until(page, () => /Secure address:|This page isn’t secure/.test(document.querySelector('main .https-card')?.innerText || ''), null, 4000);
      ok('a slow HTTPS answer does not hold the page (the form shows before it, the card fills in when it comes)', frame && frame.https === 0 && filled, `${JSON.stringify(frame)} filled ${filled}`);
      await done();
    }
    {
      // Left before the page shows, with the HTTPS card's first read failing after that: nothing in the console.
      const e0 = s.errors.length;
      let open;
      const gate = new Promise((r) => (open = r));
      const { done } = await firstFrame({ hold: { path: '/api/admin/https', until: gate, answer: (route) => json(route, { error: 'The database is busy.' }, 500) }, leave: true });
      const n = await toastCount(page);
      open();
      await sleep(800);
      forgiveNoise(s, e0);
      const errs = s.errors.slice(e0).map((e) => e.split('\n')[0]);
      const toasts = (await toastCount(page)) - n;
      ok('left before the page shows, the HTTPS card\'s first read then failing: still on Search, no toast, nothing in the console', (await hashNow(page)) === '#/search' && !toasts && !errs.length, `${await hashNow(page)} toasts ${toasts}, errors: ${errs.join(' | ') || 'none'}`);
      await done();
    }

    // The cards that load themselves shrug off a failed or odd answer: the form is drawn and nothing reaches the console.
    const odd = [
      ['/api/cast/devices', '500', ANSWERS[500][0], 'The database is busy. Trying again is safe.'],
      ['/api/cast/devices', 'network', ANSWERS.network[0], "The server didn't answer. Check that Atomix is still running, then try again."],
      ['/api/cast/devices', 'null', ANSWERS.null[0], null],
      ['/api/admin/https', 'null', ANSWERS.null[0], null],
      ['/api/admin/arr', 'null', ANSWERS.null[0], null],
    ];
    for (const [path, kind, answer, says] of odd) {
      const e0 = s.errors.length;
      const off = await override(page, path, answer);
      await load(page, '#/settings/server/casting');
      const drawn = await page.getByLabel('Address the TV uses', { exact: true }).isVisible().catch(() => false);
      const list = page.locator('main .cast-devices');
      const said = !says || ((await list.getByRole('heading', { name: "Couldn't look for devices", exact: true }).isVisible().catch(() => false)) && (await list.locator('p').innerText().catch(() => '')) === says && (await list.getByRole('button', { name: 'Try again', exact: true }).isVisible()));
      if (kind === '500') {
        const r0 = s.requests.length;
        await press(list.getByRole('button', { name: 'Try again', exact: true }));
        ok('… Try again searches the network again, the focus on Find devices again', (await until(page, () => document.activeElement.textContent.trim() === 'Find devices again')) && s.requests.slice(r0).some((r) => r.path === '/api/cast/devices?refresh=1'), await focusText(page));
        await settle(page);
      }
      await sleep(300);
      forgiveNoise(s, e0);
      const errs = s.errors.slice(e0).map((e) => e.split('\n')[0]);
      ok(`${kind !== '500' ? '(new) ' : ''}${path} answered ${kind}: the form is drawn${says ? `, the Devices list says "Couldn't look for devices", "${says}" and offers Try again` : ''}, nothing in the console`, drawn && said && !errs.length, `drawn ${drawn}, said ${said}, errors: ${errs.join(' | ') || 'none'}`);
      await off();
    }
  });
}

/** Keep editing however the address left: the history as it was with the Navigation API (`api`); without it, the page and its edits kept. */
async function historyChecks(s, ok, api = true) {
  const { page } = s;
  const S = '#/settings/server/general';
  const name = page.getByLabel('Server name', { exact: true });
  const ask = dialog(page, 'Discard 1 unsaved change?');
  const index = () => page.evaluate(() => window.navigation?.currentEntry.index);
  const visit = async (...hashes) => {
    await load(page, hashes[0]);
    for (const h of hashes.slice(1)) await hashTo(page, h);
  };
  const cases = [
    ['a link', ['#/settings/users', S], null, (p) => p.evaluate(() => { location.hash = '/settings/libraries'; }), '#/settings/users'],
    ['a link to the page it came from', ['#/lists', '#/settings/users', S], null, (p) => p.evaluate(() => { location.hash = '/settings/users'; }), '#/settings/users', '#/lists'],
    ['Back', ['#/lists', '#/settings/users', S], null, (p) => p.evaluate(() => history.back()), '#/settings/users', '#/lists'],
    ['reloaded, then Back', ['#/lists', '#/settings/users', S], 'reload', (p) => p.evaluate(() => history.back()), '#/settings/users', '#/lists'],
    ['reloaded, then Back to the first page of the tab', ['#/settings/users', S], 'reload', (p) => p.evaluate(() => history.back()), '#/settings/users'],
    ['two entries back', ['#/lists', '#/settings/users', S], null, (p) => p.evaluate(() => history.go(-2)), '#/settings/users', '#/lists'],
    ['Forward', ['#/settings/users', S, '#/lists'], 'back', (p) => p.evaluate(() => history.forward()), '#/settings/users'],
    ['an address replaced', ['#/settings/users', S], null, (p) => p.evaluate(async () => (await import('/js/app.js')).navigate('#/lists', { replace: true })), '#/settings/users'],
  ];
  for (const [what, way, before, leave, ...backs] of cases) {
    await page.goto('about:blank');
    await visit(...way);
    if (before === 'reload') {
      await page.reload();
      await name.waitFor({ timeout: 10000 });
      await settle(page);
    }
    if (before === 'back') {
      await markPage(page);
      await page.evaluate(() => history.back());
      await pageChanged(page);
      await settle(page);
    }
    await name.fill('Edited');
    const was = await index();
    for (let round = 1; round <= (api ? 2 : 1); round++) { // twice: nothing is left over from the first
      await leave(page);
      const asked = await ask.waitFor({ timeout: 3000 }).then(() => true, () => false);
      if (asked) await ask.getByRole('button', { name: 'Keep editing', exact: true }).click();
      await until(page, (h) => location.hash === h && !document.querySelector('dialog[open]'), S, 3000);
      await sleep(250);
      const now = await page.evaluate(() => ({ hash: location.hash, index: window.navigation?.currentEntry.index, open: document.querySelectorAll('dialog[open]').length }));
      ok(`${what}, Keep editing (${round}): asked, the address and the edit back${api ? ', the same history entry' : ''}`, asked && now.hash === S && !now.open && (await name.inputValue().catch(() => null)) === 'Edited' && (!api || now.index === was), `asked ${asked} ${JSON.stringify(now)} was ${was}`);
    }
    if (!api) continue;
    await page.getByRole('button', { name: 'Undo changes', exact: true }).click();
    for (const to of backs) {
      await page.evaluate(() => history.back());
      ok(`${what}: … then Back: ${to}`, await until(page, (h) => location.hash === h, to, 3000), await hashNow(page));
      await settle(page);
    }
  }
  if (!api) return;
  // A save on its way when the person leaves: it closes the question once it is in; a failed one leaves it.
  await visit('#/settings/users', S);
  let release;
  let gate = new Promise((r) => (release = r));
  let fails = false;
  const off = await override(page, '/api/admin/settings', async (route) => { await gate; return fails ? json(route, { error: 'The database is busy.' }, 500) : route.fallback(); }, 'PUT');
  await name.fill('Edited');
  await name.press('Enter');
  await page.evaluate(() => { location.hash = '/lists'; });
  const asked = await ask.waitFor({ timeout: 3000 }).then(() => true, () => false);
  release();
  ok('leaving while it saves: asked; saved, the question closes and the person goes on', asked && (await until(page, () => !document.querySelector('dialog[open]') && location.hash === '#/lists' && !document.querySelector('.server-form'))), await hashNow(page));
  await settle(page);
  await visit('#/settings/users', S);
  fails = true;
  gate = new Promise((r) => (release = r));
  await name.fill('Edited');
  await name.press('Enter');
  await page.evaluate(() => { location.hash = '/lists'; });
  await ask.waitFor({ timeout: 3000 }).catch(() => {});
  release();
  await sleep(500);
  ok('… the save fails: the question stays', (await ask.count()) === 1);
  await ask.getByRole('button', { name: 'Keep editing', exact: true }).click();
  await until(page, (h) => location.hash === h, S);
  ok('… and the edit', (await name.inputValue()) === 'Edited');
  await off();
  // Discard with the address already on its way into the tab again: nothing discarded, and leaving is still asked.
  await page.evaluate(() => { location.hash = '/lists'; });
  await ask.waitFor({ timeout: 3000 }).catch(() => {});
  await page.evaluate(() => {
    location.hash = '/settings/server/downloads';
    [...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent === 'Discard changes').click();
  });
  await until(page, () => document.querySelector('#set-sec-title')?.textContent === 'Downloads');
  await sleep(300);
  await page.evaluate(() => { location.hash = '/lists'; });
  ok('Discard as the address comes back into the tab: the edits kept, leaving asked again', await ask.waitFor({ timeout: 3000 }).then(() => true, () => false));
  await ask.getByRole('button', { name: 'Discard changes', exact: true }).click();
  await until(page, () => !document.querySelector('.server-form'));
  // A refused save's way to its field, overtaken: the field is not pointed at later.
  await load(page, '#/settings/server/tasks');
  await page.getByLabel('Rescan every (minutes)', { exact: true }).fill('99999');
  await section(page, 'server', 'general');
  await page.evaluate(() => {
    document.querySelector('.server-form').requestSubmit();
    location.hash = '/settings/server/general';
  });
  await sleep(400);
  const here = await page.evaluate(() => document.querySelector('#set-sec-title').textContent);
  await railItem(page, 'tasks').focus();
  await page.keyboard.press('Enter');
  await until(page, () => document.querySelector('#set-sec-title')?.textContent === 'Background tasks');
  await sleep(300);
  ok('a refused save overtaken by another address: opening the field\'s section later takes no focus', here === 'General' && (await isFocused(railItem(page, 'tasks'))), `${here} ${await focusText(page)}`);
}

// ---------------- savebar (S03-03, S03-04): every row of screens/03's save bar table, and leaving with changes (ruling 2a) ----------------
for (const theme of desktop('savebar')) {
  await leg('savebar', theme, { allow: NETWORK_NOISE }, async (s, ok) => {
    const { page } = s;
    const save = page.getByRole('button', { name: 'Save changes', exact: true });
    const undo = page.getByRole('button', { name: 'Undo changes', exact: true });
    const name = page.getByLabel('Server name', { exact: true });
    const said = () => page.evaluate(() => document.querySelector('main form [role="status"]')?.textContent);
    const says = (text) => until(page, (t) => document.querySelector('main form [role="status"]')?.textContent === t, text, 2000);
    const shows = () => save.isVisible();
    const puts = () => sentOf(page, 'PUT', /^\/api\/admin\/settings$/);
    const heading = () => page.evaluate(() => document.activeElement?.id === 'set-sec-title');
    await load(page, '#/settings/server/general');
    const loaded = await name.inputValue();
    ok('nothing changed: no bar, nothing to press, nothing said', !(await shows()) && !(await undo.count()) && (await said()) === '');
    await name.fill(`  ${loaded}  `);
    ok('… spaces the save trims away are no change', !(await shows()));
    await name.fill('Kitchen');
    ok('a field changed: "You changed 1 setting in General."', (await says('You changed 1 setting in General.')) && (await shows()), await said());
    await sleep(400);
    const look = await page.evaluate(() => {
      const bar = document.querySelector('.save-bar');
      const cs = getComputedStyle(bar);
      const probe = document.createElement('i');
      probe.style.background = 'var(--surface-2)';
      document.body.append(probe);
      const want = getComputedStyle(probe).backgroundColor;
      probe.remove();
      const r = bar.getBoundingClientRect();
      return { want, image: cs.backgroundImage, base: cs.backgroundColor, blur: cs.backdropFilter, top: document.elementFromPoint(r.left + 8, r.top + 8)?.closest('.save-bar') === bar, status: Boolean(bar.querySelector('[role="status"]')) };
    });
    ok('… said politely (role="status"), on a solid --surface-2, no blur under it', look.status && look.top && look.blur === 'none' && look.image.includes(look.want) && !/rgba|\//.test(look.base) && look.want !== 'rgba(0, 0, 0, 0)', JSON.stringify(look));
    await name.fill(loaded);
    ok('changed back to what was loaded: the bar goes', (await says('')) && !(await shows()));
    // Over sections.
    await name.fill('Kitchen');
    await page.getByLabel('Sign-in page message', { exact: true }).fill('Hello');
    const r0 = s.requests.length;
    await section(page, 'server', 'downloads');
    ok('S03-04: another section: still counted, its own fields as loaded', (await says('You changed 2 settings in General.')) && (await page.locator('input[name="downloadDeviceGb"]').inputValue()) === '16', await said());
    await page.locator('input[name="downloadDeviceGb"]').fill('20');
    ok('changes in two sections: "… in General and Downloads."', await says('You changed 3 settings in General and Downloads.'), await said());
    await section(page, 'server', 'signin');
    await press(page.getByRole('switch', { name: 'Quick Connect', exact: true }), 'Space');
    ok('… in three', await says('You changed 4 settings in General, Signing in and Downloads.'), await said());
    await section(page, 'server', 'playback');
    await page.getByLabel('CPU encoder speed', { exact: true }).selectOption('fast');
    ok('… past three: two names and how many more', await says('You changed 5 settings in General, Playback and transcoding and 2 more.'), await said());
    ok('… the sections switched asked the server nothing', !s.requests.slice(r0).some((r) => r.path !== '/api/cast/sessions/current'), s.requests.slice(r0).map((r) => r.path).join());
    for (const x of SECTIONS.server) await section(page, 'server', x.id);
    await section(page, 'server', 'playback');
    const list = await page.getByLabel('CPU encoder speed', { exact: true }).inputValue();
    await section(page, 'server', 'signin');
    const flipped = await page.getByRole('switch', { name: 'Quick Connect', exact: true }).isChecked();
    await section(page, 'server', 'general');
    ok('S03-04: every section visited: all the values still there', (await name.inputValue()) === 'Kitchen' && list === 'fast' && flipped === false, `${await name.inputValue()} ${list} ${flipped}`);
    // Undo.
    await undo.click();
    ok('Undo changes: the loaded values, the bar gone, the focus on the heading', (await name.inputValue()) === loaded && !(await shows()) && (await heading()), `${await name.inputValue()} ${await focusText(page)}`);
    await page.keyboard.press('ArrowDown');
    ok('… Down from there: the section\'s first control', await isFocused(name), await focusText(page));
    await section(page, 'server', 'signin');
    const off = await page.getByRole('switch', { name: 'Quick Connect', exact: true }).isChecked();
    await press(page.getByRole('switch', { name: 'Quick Connect', exact: true }), 'Space');
    await undo.click();
    ok('… a switch too, flipped while it shows', off === true && (await page.getByRole('switch', { name: 'Quick Connect', exact: true }).isChecked()) === true);
    // Saving: both disabled, Save loading and as wide; then the bar goes and the focus is on the heading (it had it).
    await section(page, 'server', 'general');
    await name.fill('Saved name');
    let release;
    const gate = new Promise((r) => (release = r));
    const offSlow = await override(page, '/api/admin/settings', async (route) => { await gate; return route.fallback(); }, 'PUT');
    const width = () => save.evaluate((e) => Math.round(e.getBoundingClientRect().width * 10));
    const wide = await width();
    const n = await toastCount(page);
    await save.focus();
    await page.keyboard.press('Enter');
    await until(page, () => document.querySelector('.save-bar [aria-busy="true"]'));
    const during = await page.evaluate(() => { const [u, b] = document.querySelectorAll('.save-bar button'); return { undo: u.disabled, save: b.getAttribute('aria-disabled'), busy: b.getAttribute('aria-busy'), ring: Boolean(b.querySelector('.btn-spinner')) }; });
    ok('saving: Undo disabled, Save aria-busy with its ring, as wide as before, the focus still on it', during.undo && during.save === 'true' && during.busy === 'true' && during.ring && (await width()) === wide && (await isFocused(save)), JSON.stringify(during));
    await page.keyboard.press('Enter');
    await name.press('Enter');
    await save.focus();
    release();
    ok('saved: "Server settings saved", the bar goes, the focus (it was in the bar) on the heading', (await toastSince(page, n, 'Server settings saved')) && (await until(page, () => !document.querySelector('.save-bar'))) && (await heading()) && (await name.inputValue()) === 'Saved name', await focusText(page));
    ok('… one PUT, every field in it', puts().length === 1 && puts()[0].body.serverName === 'Saved name' && puts()[0].body.downloadDeviceGb === 16 && Object.keys(puts()[0].body).length === 35, JSON.stringify(puts().map((p) => p.body.serverName)));
    await offSlow();
    await settle(page);
    ok('… and it is what is loaded now: typing the first name back is a change', (await name.fill(loaded), await says('You changed 1 setting in General.')));
    // Enter in a text field saves; the focus stays there. S03-04: the body.
    await section(page, 'server', 'metadata');
    await page.getByLabel('Language', { exact: true }).fill('fr-FR');
    await page.getByLabel('Language', { exact: true }).press('Enter');
    await until(page, () => !document.querySelector('.save-bar'));
    const recorded = JSON.parse(fs.readFileSync(PAYLOAD, 'utf8'));
    ok('Enter in a text field saves; the focus stays in it; an untouched field in a section not visited is sent unchanged', (await isFocused(page.getByLabel('Language', { exact: true }))) && isDeepStrictEqual(puts().at(-1).body, { ...recorded, serverName: loaded, metadataLanguage: 'fr-FR' }), await focusText(page));
    await settle(page);
    // A failed save.
    await page.getByLabel('Language', { exact: true }).fill('de-DE');
    const offPut = await override(page, '/api/admin/settings', (route) => json(route, { error: 'The database is busy.' }, 500), 'PUT');
    const n2 = await toastCount(page);
    await save.click();
    ok('a failed save: the toast, the values and the bar stay, Save can be pressed again', (await toastSince(page, n2, "Couldn't save server settings. The database is busy.")) && (await shows()) && (await page.getByLabel('Language', { exact: true }).inputValue()) === 'de-DE' && (await until(page, () => !document.querySelector('.save-bar [aria-busy]'))));
    await offPut();
    // Reloading, closing the tab or typing an address: the browser asks while there are changes (and only then).
    const unloadAsks = () => page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; });
    ok('with changes, reloading or closing the tab asks first (beforeunload)', await unloadAsks());
    // A save that went through is said as saved, even when reading the server's status afterwards fails.
    const offStatus = await override(page, '/api/status', (route) => json(route, { error: 'The database is busy.' }, 500));
    const n3 = await toastCount(page);
    await save.click();
    ok('a save that went through, then a failed status read: "Server settings saved", the bar goes', (await toastSince(page, n3, 'Server settings saved')) && (await until(page, () => !document.querySelector('.save-bar'))));
    await offStatus();
    await settle(page);
    ok('… nothing changed now: reloading asks nothing', !(await unloadAsks()));
    await page.getByLabel('Language', { exact: true }).fill('es-ES'); // a change again, for the bar below
    // With the remote: Down from the last row to the bar, Up back; the rows below the screen come before it.
    await page.evaluate(PAGE_KEYS);
    await section(page, 'server', 'playback');
    const last = page.getByLabel('VAAPI device', { exact: true });
    await last.focus();
    await key(page, 'ArrowDown');
    const onBar = await page.evaluate(() => Boolean(document.activeElement.closest('.save-bar')));
    await key(page, 'ArrowUp');
    ok('Down from the last row: the save bar; Up: the last row', onBar && (await isFocused(last)), await focusText(page));
    await section(page, 'server', 'tasks');
    await page.setViewportSize({ width: 1366, height: 520 });
    const walked = [];
    await page.getByLabel('Rescan every (minutes)', { exact: true }).focus();
    const covered = [];
    for (let i = 0; i < 8; i++) {
      walked.push(await page.evaluate(() => (document.activeElement.closest('.save-bar') ? 'bar' : 'row')));
      const r = await page.evaluate(() => ({ bottom: document.activeElement.getBoundingClientRect().bottom, bar: document.querySelector('.save-bar').getBoundingClientRect().top, in: Boolean(document.activeElement.closest('.save-bar')) }));
      if (!r.in && r.bottom > r.bar + 0.5) covered.push(`${i}: ${Math.round(r.bottom)} > ${Math.round(r.bar)}`);
      await key(page, 'ArrowDown');
      await sleep(250);
    }
    ok('a low window: Down goes through all 8 rows before the bar, none under it', walked.join() === Array(8).fill('row').join() && !covered.length && (await page.evaluate(() => Boolean(document.activeElement.closest('.save-bar')))), `${walked.join()} ${covered.join('; ')}`);
    await key(page, 'ArrowLeft');
    ok('Left from the bar\'s first button: the rail\'s current item; Right comes back to it', (await at(page)).rail === 'tasks' && ((await key(page, 'ArrowRight')), await isFocused(undo)), await focusText(page));
    await page.setViewportSize({ width: 1366, height: 900 });
    await undo.click();
    await settle(page);
  });

  await leg('savebar: leaving', theme, { allow: NETWORK_NOISE }, async (s, ok) => {
    const { page } = s;
    const name = page.getByLabel('Server name', { exact: true });
    const ask = (n = 1) => dialog(page, n === 1 ? 'Discard 1 unsaved change?' : `Discard ${n} unsaved changes?`);
    const asked = (n) => ask(n).waitFor({ timeout: 3000 }).then(() => true, () => false);
    const closed = () => until(page, () => !document.querySelector('dialog[open]'), null, 3000);
    const keep = () => ask().getByRole('button', { name: 'Keep editing', exact: true });
    const discard = () => ask().getByRole('button', { name: 'Discard changes', exact: true });
    const still = async () => (await hashNow(page)) === '#/settings/server/general' && (await name.inputValue().catch(() => null)) === 'Edited';
      const go = (hash) => page.evaluate((h) => { location.hash = h; }, hash.slice(1));
    const edit = async () => {
      await load(page, '#/settings/users');
      await hashTo(page, '#/settings/server/general');
      await name.fill('Edited');
    };
    const ways = [
      ['a tab', () => tabBar(page).getByRole('link', { name: 'Libraries', exact: true }).click(), '#/settings/libraries'],
      ['the menu', () => page.locator('#nav [data-nav="home"]').first().evaluate((a) => a.click()), '#/'],
      ['a link to another profile', () => page.locator('#nav a[href="#/profiles"]').first().evaluate((a) => a.click()), '#/profiles'],
      ['a page the app opens itself', () => page.evaluate(async () => (await import('/js/app.js')).navigate('#/search?q=x')), '#/search?q=x'],
      ['an address replaced', () => page.evaluate(async () => (await import('/js/app.js')).navigate('#/settings/activity', { replace: true })), '#/settings/activity'],
      ["the browser's Back", () => page.goBack(), '#/settings/users'],
      ["the remote's Back", () => page.evaluate(() => { document.activeElement.blur(); document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'GoBack', bubbles: true, cancelable: true })); }), '#/settings/users'],
    ];
    for (const [what, leave, to] of ways) {
      await edit();
      await page.evaluate(() => (document.querySelector('main section[aria-labelledby]').__mark = true));
      await leave();
      const is = await asked();
      ok(`${what}: "Discard 1 unsaved change?", the danger button solid, the focus on Keep editing`, is && (await isFocused(keep())) && (await discard().evaluate((b) => b.classList.contains('btn-danger-solid'))), `${is} ${await focusText(page)}`);
      if (!is) continue;
      await keep().click();
      await closed();
      await sleep(300);
      const now = await page.evaluate(() => ({ mark: Boolean(document.querySelector('main section[aria-labelledby]')?.__mark), body: document.activeElement === document.body && !document.activeElement.matches('main *') }));
      ok(`${what}, Keep editing: the address back, the value there, the same page`, (await still()) && now.mark, `${await hashNow(page)} ${JSON.stringify(now)}`);
      ok(`${what}: … and not asked twice`, !(await page.locator('dialog[open]').count()));
      await page.evaluate(() => document.querySelector('main section[aria-labelledby] input').focus());
      await leave();
      await asked();
      await markPage(page);
      await discard().click();
      await pageChanged(page);
      await settle(page);
      ok(`${what}, Discard changes: on to ${to}`, (await hashNow(page)) === to && !(await page.locator('dialog[open]').count()), await hashNow(page));
      if (to === '#/profiles') continue;
      await hashTo(page, '#/settings/server/general');
      ok(`${what}: … nothing of it left, nothing saved`, (await name.inputValue()) !== 'Edited' && !sentOf(page, 'PUT', /settings$/).length, await name.inputValue());
    }
    // The history after Keep editing.
    await load(page, '#/settings/users');
    await hashTo(page, '#/settings/dashboard');
    await hashTo(page, '#/settings/server/general');
    await name.fill('Edited');
    await go('#/search');
    await asked();
    await keep().click();
    await closed();
    await until(page, () => location.hash === '#/settings/server/general');
    await sleep(200);
    await page.goBack();
    ok('Keep editing after a link, then Back: the page before (asked again, for that)', (await asked()) && (await hashNow(page)) === '#/settings/dashboard', await hashNow(page));
    await keep().click();
    await closed();
    await sleep(200);
    ok('… Keep editing after Back puts the address back', await still(), await hashNow(page));
    await historyChecks(s, ok);
    // Rapid Backs, and an address that comes back while it asks: one question.
    await load(page, '#/settings/activity');
    await hashTo(page, '#/settings/users');
    await hashTo(page, '#/settings/server/general');
    await name.fill('Edited');
    await go('#/search');
    await asked();
    await page.goBack();
    ok('Back while it asks, to the page itself: the question closes, the value there', (await closed()) && (await sleep(200), await still()), await hashNow(page));
    await page.evaluate(() => { history.back(); history.back(); });
    await sleep(600);
    ok('two Backs at once: one question', (await page.locator('dialog[open]').count()) === 1, String(await page.locator('dialog[open]').count()));
    await page.keyboard.press('Escape');
    await closed();
    await sleep(300);
    ok('… Escape keeps editing', (await still()) && !(await page.locator('dialog[open]').count()), await hashNow(page));
    // In the tab: never asked.
    await hashTo(page, '#/settings/server/downloads', { wait: false });
    await until(page, () => document.querySelector('#set-sec-title').textContent === 'Downloads');
    await page.goBack();
    await until(page, () => document.querySelector('#set-sec-title').textContent === 'General');
    ok('sections of the tab, and Back between them: not asked', !(await page.locator('dialog[open]').count()) && (await still()));
    // A redraw of the page (refreshView).
    await page.evaluate(() => { import('/js/app.js').then((m) => m.refreshView()); });
    ok('the page drawn again: asked', await asked());
    await keep().click();
    await closed();
    ok('… Keep editing: the value there', await still());
    // Another dialog open when the browser goes Back.
    await page.evaluate(() => { const d = document.createElement('dialog'); d.id = 'probe-dialog'; document.body.append(d); d.showModal(); });
    await go('#/search');
    ok('a dialog that is open closes; the question is the only one', (await asked()) && (await page.locator('dialog[open]').count()) === 1);
    // With the remote: Keep editing goes back to the control that was being changed.
    await page.keyboard.press('Enter');
    await closed();
    await name.focus();
    await page.keyboard.press('Tab');
    const tabLink = tabBar(page).getByRole('link', { name: 'Libraries', exact: true });
    await tabLink.focus();
    await page.keyboard.press('Enter');
    await asked();
    await page.keyboard.press('Enter'); // Keep editing has the focus
    await closed();
    ok('with the remote, Keep editing: back to the control last used in the section', await isFocused(page.getByLabel('Sign-in page message', { exact: true })), await focusText(page));
    // Nothing unsaved: not asked; saved: not asked.
    await page.getByRole('button', { name: 'Undo changes', exact: true }).click();
    await go('#/settings/users');
    await until(page, () => /^Users/.test(document.title));
    ok('nothing unsaved: not asked', !(await page.locator('dialog[open]').count()) && (await hashNow(page)) === '#/settings/users');
    // Who may never be asked: the picker after idle time, a session that ended, signing out.
    for (const [what, act, gone] of [
      ['the profile is asked for again (428)', () => page.evaluate(async () => { const { api } = await import('/js/api.js'); return api.get('/api/probe-428').catch(() => {}); }), () => document.body.dataset.view === 'auth'],
      ['the session ended (401)', () => page.evaluate(async () => { const { api } = await import('/js/api.js'); return api.get('/api/probe-401').catch(() => {}); }), () => document.body.dataset.view === 'auth' && !document.body.classList.contains('signed-in')],
      ['signing out', () => page.evaluate(async () => (await import('/js/app.js')).signOut()), () => document.body.dataset.view === 'auth' && !document.body.classList.contains('signed-in')],
    ]) {
      const offs = [];
      for (const [p, status, body] of [['/api/probe-428', 428, { error: 'Choose a profile', details: { code: 'PROFILE_REQUIRED' } }], ['/api/probe-401', 401, { error: 'Sign in' }]]) offs.push(await override(page, p, (route) => json(route, body, status)));
      const offOut = await override(page, '/api/auth/logout', (route) => json(route, {}), 'POST');
      await edit();
      await act();
      const left = await until(page, gone, null, 4000);
      ok(`${what}: goes on, not asked`, left && !(await page.locator('dialog[open]').count()), `${left}`);
      for (const off of offs) await off();
      await offOut();
      await page.goto('about:blank');
    }
  });

  // Without the Navigation API: the address comes back by replacing, and the edits with it.
  await leg('savebar: leaving, no Navigation API', theme, { allow: NETWORK_NOISE }, async (s, ok) => {
    await s.page.addInitScript(() => { Object.defineProperty(window, 'navigation', { value: undefined, configurable: true }); });
    await historyChecks(s, ok, false);
  });

  if (theme === THEMES[0]) {
    await leg('savebar: phone', theme, { width: 390, height: 844, phone: true, allow: NETWORK_NOISE }, async (s, ok) => {
      const { page } = s;
      await load(page, '#/settings/server');
      await page.locator('main a[data-section="general"]').tap();
      const name = page.getByLabel('Server name', { exact: true });
      await name.waitFor({ timeout: 4000 });
      await name.fill('Edited');
      ok('phone: the bar shows over the section', await page.getByRole('button', { name: 'Save changes', exact: true }).isVisible());
      await page.locator('main a', { hasText: '‹' }).tap();
      await until(page, () => document.querySelectorAll('main a[data-section]').length > 0);
      ok('phone: Back to the list is not asked; no bar on the list', !(await page.locator('dialog[open]').count()) && !(await page.getByRole('button', { name: 'Save changes', exact: true }).isVisible().catch(() => false)));
      await page.locator('main a[data-section="downloads"]').tap();
      await until(page, () => document.querySelector('#set-sec-title').textContent === 'Downloads');
      ok('phone: in another section the change still counts', (await page.evaluate(() => document.querySelector('main form [role="status"]').textContent)) === 'You changed 1 setting in General.');
      await page.locator('main a', { hasText: '‹' }).tap();
      await until(page, () => document.querySelectorAll('main a[data-section]').length > 0);
      await tabBar(page).getByRole('link', { name: 'Users', exact: true }).tap();
      const ask = dialog(page, 'Discard 1 unsaved change?');
      ok('phone: leaving from the list is asked', await ask.waitFor({ timeout: 3000 }).then(() => true, () => false));
      await ask.getByRole('button', { name: 'Keep editing', exact: true }).tap();
      await until(page, () => location.hash === '#/settings/server');
      await page.locator('main a[data-section="general"]').tap();
      ok('phone: kept: the value is there', await until(page, () => [...document.querySelectorAll('main input')].some((i) => i.value === 'Edited')));
    });
  }
}

// ---------------- live ----------------
for (const theme of desktop('live')) {
  await leg('live', theme, { allow: NETWORK_NOISE }, async (s, ok) => {
    const { page } = s;
    await load(page, '#/settings/live');
    const pre = page.getByLabel('Start early (minutes)', { exact: true });
    const folder = page.getByLabel('Recordings folder', { exact: true });
    const save = page.getByRole('button', { name: 'Save', exact: true });
    await pre.fill('');
    await save.click();
    ok('an emptied Start early says "Start early and End late need a number of minutes"', await page.getByText('Start early and End late need a number of minutes', { exact: true }).isVisible().catch(() => false));
    ok('… and focuses Start early', await isFocused(pre), await focusText(page));
    ok('… and sends nothing', !sentOf(page, 'PUT', /admin\/settings/).length);
    await pre.fill('2');
    const off = await override(page, '/api/admin/settings', (route) => json(route, { error: 'That folder could not be made: X:\\Nowhere' }, 400), 'PUT');
    await save.click();
    ok('a folder error is shown', await page.getByText("Couldn't save the recording settings. That folder could not be made: X:\\Nowhere.", { exact: true }).waitFor({ timeout: 4000 }).then(() => true, () => false));
    ok('… and focuses the folder field', await isFocused(folder), await focusText(page));
    await off();
    const n = await toastCount(page);
    await save.click();
    ok('a save toasts "Recording settings saved"', await toastSince(page, n, 'Recording settings saved'));
  });
}

// ---------------- dashboard (the clock installed, so the 5-second refresh can be driven) ----------------
for (const theme of desktop('dashboard')) {
  await leg('dashboard', theme, { clock: 'install' }, async (s, ok) => {
    const { page } = s;
    await load(page, '#/settings/dashboard');
    const counts = [['Movies', 412], ['Shows', 37], ['Episodes', 1290], ['Albums', 128], ['Songs', 1544], ['Users', 5]];
    const shown = await page.evaluate((counts) => counts.filter(([label, n]) => ![...document.querySelectorAll('main *')].some((e) => !e.children.length && e.textContent.trim() === String(n) && e.parentElement.textContent.includes(label))).map(([l]) => l), counts);
    ok('the counts (Movies 412, Shows 37, Episodes 1290, Albums 128, Songs 1544, Users 5)', !shown.length, shown.join(', '));
    const table = page.getByRole('table').filter({ has: page.getByRole('columnheader', { name: 'Who' }) });
    const rows = await table.getByRole('row').allInnerTexts();
    ok('the sessions table: Sam watching The Long Road, Rowan Harbour Lights (paused)', rows.length === 3 && /Sam/.test(rows[1]) && /The Long Road/.test(rows[1]) && /Rowan/.test(rows[2]) && /paused/.test(rows[2]), rows.join(' / '));
    await table.getByRole('button', { name: 'Stop this stream' }).first().click();
    await sleep(400);
    ok('Stop this stream posts /api/admin/sessions/made-up-1/stop', sentOf(page, 'POST', /^\/api\/admin\/sessions\/made-up-1\/stop$/).length === 1);
    await settle(page);
    const tick = async () => {
      const r = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/admin/dashboard', { timeout: 4000 }).then(() => true, () => false);
      await page.clock.fastForward(5000);
      const got = await r;
      await sleep(250);
      return got;
    };
    // The Comics path typed survives three refreshes.
    const path = page.getByLabel('7-Zip or unrar path', { exact: true });
    await until(page, () => [...document.querySelectorAll('main input')].some((i) => i.value), null, 4000);
    await path.fill('E:\\Tools\\7z.exe');
    let refreshed = 0;
    for (let i = 0; i < 3; i++) refreshed += (await tick()) ? 1 : 0;
    ok('the Comics path typed survives three refreshes', refreshed === 3 && (await path.inputValue()) === 'E:\\Tools\\7z.exe', `${refreshed} refreshes, "${await path.inputValue()}"`);
    // Focus on Scan all libraries across a refresh.
    await page.getByRole('button', { name: 'Scan all libraries', exact: true }).focus();
    const again = await tick();
    ok('(new) focus on "Scan all libraries" survives a refresh', again && (await isFocused(page.getByRole('button', { name: 'Scan all libraries', exact: true }))), await focusText(page));
    // A refresh answered with the wrong shape keeps what is shown, and says nothing in the console.
    for (const [path, kind, body] of [['/api/admin/dashboard', '{}', {}], ['/api/admin/tasks', 'null', null]]) {
      const errs = s.errors.length;
      const off = await override(page, path, (route) => json(route, body));
      const asked = await tick();
      const kept = await page.evaluate(() => {
        const text = document.querySelector('main')?.innerText || '';
        return ['1290', 'Now playing', 'Background tasks', 'Making seek-bar previews for The Long Road.', 'Scan all libraries'].every((t) => text.includes(t));
      });
      const fresh = s.errors.slice(errs).map((e) => e.split('\n')[0]);
      ok(`(new) a refresh answered ${kind} on ${path} keeps what is shown, no console error`, asked && kept && !fresh.length, `refreshed ${asked}, kept ${kept}, errors: ${fresh.slice(0, 2).join(' | ') || 'none'}`);
      await off();
    }
    // A slow link: each refresh answer takes 6 s, so the next read is asked before it lands; the page still updates.
    const real = await page.evaluate(() => fetch('/api/admin/dashboard').then((r) => r.json()));
    const withMovies = (n) => ({ ...real, counts: { ...real.counts, movies: n } });
    const movies = () => page.evaluate(() => [...document.querySelectorAll('main .stat')].find((e) => e.querySelector('.stat-label')?.textContent === 'Movies')?.querySelector('.stat-value')?.textContent);
    {
      let pending = 0;
      const off = await override(page, '/api/admin/dashboard', async (route) => {
        pending++;
        await sleep(6000);
        await json(route, withMovies(413)).catch(() => {});
        pending--;
      });
      let shown = null;
      for (let i = 0; i < 4 && shown !== '413'; i++) {
        await page.clock.fastForward(5000);
        await sleep(2500);
        shown = await movies();
      }
      ok('answers that each take 6 s (the next asked before each lands): the page still updates (Movies 413)', shown === '413', `Movies ${shown}`);
      await off();
      for (let t = 0; pending && t < 100; t++) await sleep(100);
    }
    {
      // … and an older answer never replaces a newer one: the first read (414) held 3 s, the next (415) at once.
      let n = 0;
      const off = await override(page, '/api/admin/dashboard', async (route) => {
        if (++n === 1) {
          await sleep(3000);
          return json(route, withMovies(414)).catch(() => {});
        }
        return json(route, withMovies(415));
      });
      await page.clock.fastForward(5000);
      await sleep(300);
      await page.clock.fastForward(5000);
      await sleep(3500);
      const shown = await movies();
      ok('… and an answer older than the one shown is dropped (Movies 415, not 414)', shown === '415', `Movies ${shown}`);
      await off();
      await tick();
    }
    // A failed read after Stop this stream, Re-check ffmpeg, Try again, or 800 ms after Scan all libraries: dropped
    // quietly, as the 5-second read is (what is shown stays, nothing in the console).
    {
      const e0 = s.errors.length;
      const off = await override(page, '/api/admin/dashboard', (route) => json(route, { error: 'The database is busy.' }, 500));
      const reads = () => s.requests.filter((r) => r.path === '/api/admin/dashboard').length;
      const r0 = reads();
      const was = await movies();
      await page.getByRole('table').filter({ has: page.getByRole('columnheader', { name: 'Who' }) }).getByRole('button', { name: 'Stop this stream' }).first().click();
      await sleep(400);
      await page.getByRole('button', { name: 'Re-check ffmpeg', exact: true }).click();
      await sleep(400);
      await panel(page, 'Background tasks').getByRole('button', { name: 'Try again', exact: true }).click();
      await sleep(400);
      await page.getByRole('button', { name: 'Scan all libraries', exact: true }).click();
      await sleep(300);
      await page.clock.fastForward(800);
      await sleep(500);
      forgiveNoise(s, e0);
      const errs = s.errors.slice(e0).map((e) => e.split('\n')[0]);
      const kept = Boolean(was) && (await movies()) === was;
      ok('(new) a failed read after Stop this stream, Re-check ffmpeg, Try again and Scan all libraries: what is shown stays, nothing in the console', reads() - r0 >= 4 && kept && !errs.length, `${reads() - r0} reads, kept ${kept}, errors: ${errs.slice(0, 3).join(' | ') || 'none'}`);
      await off();
      await tick();
    }
    // Leaving the tab stops the refresh.
    await hashTo(page, '#/settings/profile');
    const count = () => s.requests.filter((r) => r.path === '/api/admin/dashboard').length;
    const n0 = count();
    for (let i = 0; i < 3; i++) {
      await page.clock.fastForward(5000);
      await sleep(200);
    }
    ok('leaving the tab stops the /api/admin/dashboard requests', count() === n0, `${n0} -> ${count()}`);
    // A Comics path typed before the saved one arrives is kept.
    let release;
    const held = new Promise((r) => (release = r));
    const offHeld = await override(page, '/api/admin/settings', async (route) => { await held; return route.fallback(); });
    await hashTo(page, '#/settings/dashboard');
    await path.fill('F:\\7z.exe');
    release();
    await sleep(500);
    ok('(new) a Comics path typed before the saved one arrives is kept', (await path.inputValue()) === 'F:\\7z.exe', `"${await path.inputValue()}"`);
    await offHeld();
  });
}

// ---------------- activity ----------------
for (const theme of desktop('activity')) {
  await leg('activity', theme, {}, async (s, ok) => {
    const { page } = s;
    await load(page, '#/settings/activity');
    const rows = () => page.getByRole('table').getByRole('row').count().then((n) => n - 1);
    ok('the first page: 50 entries', (await rows()) === 50, String(await rows()));
    const asked = async (act, re) => {
      const before = s.requests.length;
      await act();
      await sleep(500);
      const got = s.requests.slice(before).find((r) => r.path.startsWith('/api/admin/activity'));
      await settle(page);
      return got && re.test(got.path) ? got.path : `no match: ${got?.path}`;
    };
    let p = await asked(() => page.getByLabel('Show', { exact: true }).selectOption({ label: 'Sign-ins' }), /[?&]type=sign-in(&|$)/);
    ok('Show "Sign-ins" asks again with type=sign-in', !p.startsWith('no match'), p);
    const texts = await page.getByRole('table').getByRole('row').allInnerTexts();
    ok('… and shows only sign-ins', texts.length > 1 && texts.slice(1).every((t) => /signed in/.test(t)), String(texts.length));
    p = await asked(() => page.getByLabel('Profile', { exact: true }).selectOption({ index: 2 }), /[?&]profile=\d+/);
    ok('Profile asks again with profile=<id>', !p.startsWith('no match'), p);
    p = await asked(() => page.getByLabel('Day', { exact: true }).fill('2026-11-20'), /[?&]day=2026-11-20/);
    ok('Day asks again with day=2026-11-20', !p.startsWith('no match'), p);
    ok('an empty page says "Nothing happened on that day."', await page.getByText('Nothing happened on that day.', { exact: true }).isVisible());
    await load(page, '#/settings/activity');
    p = await asked(() => page.getByRole('button', { name: 'Load more', exact: true }).click(), /[?&]before=1951(&|$)/);
    ok('Load more asks for the entries before the last one shown (before=1951)', !p.startsWith('no match'), p);
    ok('… and adds them below: 62 entries', (await rows()) === 62, String(await rows()));

    const show = () => page.getByLabel('Show', { exact: true });
    // A filter whose answer fails: what went wrong, as a toast, and the rows shown stay.
    await load(page, '#/settings/activity');
    let off = await override(page, '/api/admin/activity', (route) => json(route, { error: 'The database is busy.' }, 500));
    let n = await toastCount(page);
    const eF = s.errors.length;
    await show().selectOption({ label: 'Scans' });
    ok('a filter whose answer fails toasts what went wrong ("Couldn\'t load the activity. The database is busy.")', await toastSince(page, n, "Couldn't load the activity. The database is busy."));
    await settle(page);
    forgiveNoise(s, eF); // the 500 itself
    ok('… and the rows shown stay (50)', (await rows()) === 50, String(await rows()));
    await off();

    // A next page that isn't one: the sentence, as a toast; the rows shown stay.
    await load(page, '#/settings/activity');
    off = await override(page, '/api/admin/activity', (route) => json(route, {}));
    n = await toastCount(page);
    const e0 = s.errors.length;
    await page.getByRole('button', { name: 'Load more', exact: true }).click();
    ok('(new) a next page that is not one toasts "Couldn\'t load the activity. Try again in a moment."', await toastSince(page, n, "Couldn't load the activity. Try again in a moment."));
    await settle(page);
    const errs = s.errors.slice(e0).map((e) => e.split('\n')[0]);
    ok('(new) … the rows shown stay (50), no console error', (await rows()) === 50 && !errs.length, `${await rows()} ${errs.slice(0, 2).join(' | ')}`);
    await off();

    // An answer for an earlier filter is dropped: Sign-ins asked (and held), then Playing; Sign-ins answers last.
    await load(page, '#/settings/activity');
    let release;
    let held = new Promise((r) => (release = r));
    off = await override(page, '/api/admin/activity', async (route) => (new URL(route.request().url()).searchParams.get('type') === 'sign-in' ? (await held, route.fallback()) : route.fallback()));
    await show().selectOption({ label: 'Sign-ins' });
    await sleep(300);
    await show().selectOption({ label: 'Playing' });
    await sleep(500);
    release();
    await sleep(500);
    await settle(page);
    const played = (await page.getByRole('table').getByRole('row').allInnerTexts()).slice(1);
    ok('(new) an answer for an earlier filter is dropped: the rows are Playing\'s', played.length > 0 && played.every((t) => /Played /.test(t)), `${played.length} ${played[0] || ''}`);
    await off();

    // Load more while a filter's answer is on its way does nothing: the filter's rows show, not old and new mixed.
    await load(page, '#/settings/activity');
    held = new Promise((r) => (release = r));
    off = await override(page, '/api/admin/activity', async (route) => (new URL(route.request().url()).searchParams.get('type') === 'scan' ? (await held, route.fallback()) : route.fallback()));
    await show().selectOption({ label: 'Scans' });
    await sleep(300);
    await page.getByRole('button', { name: 'Load more', exact: true }).click();
    await sleep(500);
    release();
    await sleep(500);
    await settle(page);
    const scans = (await page.getByRole('table').getByRole('row').allInnerTexts()).slice(1);
    ok('(new) Load more while a filter is on its way: only the filter\'s rows (Scans) show', scans.length > 0 && scans.every((t) => /Scanned /.test(t)), `${scans.length} ${scans.find((t) => !/Scanned /.test(t)) || ''}`);
    await off();

    // A late answer after leaving changes nothing and says nothing.
    await load(page, '#/settings/activity');
    held = new Promise((r) => (release = r));
    off = await override(page, '/api/admin/activity', async (route) => (await held, route.fallback()));
    n = await toastCount(page);
    const e1 = s.errors.length;
    await show().selectOption({ label: 'Scans' });
    await sleep(300);
    await hashTo(page, '#/search');
    release();
    await sleep(600);
    const late = s.errors.slice(e1).map((e) => e.split('\n')[0]);
    ok('an answer after leaving: no toast, no console error', (await toastCount(page)) === n && !late.length, `${(await toastCount(page)) - n} toasts ${late.join(' | ')}`);
    await off();

    // The profiles for the filter: /api/admin/profiles, else /api/profiles, else none; never a load problem.
    const profileOptions = () => page.getByLabel('Profile', { exact: true }).locator('option').allInnerTexts();
    off = await override(page, '/api/admin/profiles', (route) => json(route, { error: 'The database is busy.' }, 500));
    let from = s.requests.length;
    const eP = s.errors.length;
    await load(page, '#/settings/activity');
    let opts = await profileOptions();
    ok('/api/admin/profiles failing: the household\'s profiles (/api/profiles) fill the filter', s.requests.slice(from).some((r) => r.path === '/api/profiles') && opts.length > 1 && (await rows()) === 50, JSON.stringify(opts));
    const offBoth = await override(page, '/api/profiles', (route) => route.abort('failed'));
    await load(page, '#/settings/activity');
    opts = await profileOptions();
    ok('both failing: only "Every profile", and the entries show', isDeepStrictEqual(opts, ['Every profile']) && (await rows()) === 50, JSON.stringify(opts));
    await offBoth();
    await off();
    forgiveNoise(s, eP); // the 500 and the aborted request themselves
    const e2 = s.errors.length;
    off = await override(page, '/api/admin/profiles', (route) => json(route, null));
    await load(page, '#/settings/activity');
    opts = await profileOptions();
    const bad = s.errors.slice(e2).map((e) => e.split('\n')[0]);
    ok('(new) /api/admin/profiles answered null: only "Every profile", the entries show, no console error', isDeepStrictEqual(opts, ['Every profile']) && (await rows()) === 50 && !bad.length, `${JSON.stringify(opts)} ${bad.slice(0, 2).join(' | ')}`);
    await off();
  });
}

// ---------------- fail (new): a tab's main request answered null, empty, 500, or not at all ----------------
const MAIN = {
  profiles: ['/api/profiles', 'the profiles'],
  dashboard: ['/api/admin/dashboard', 'the dashboard'],
  libraries: ['/api/libraries', 'your libraries'],
  users: ['/api/users', 'the people'],
  plugins: ['/api/admin/plugins', 'the plugins'],
  live: ['/api/admin/settings', 'the server settings'],
  activity: ['/api/admin/activity', 'the activity'],
  server: ['/api/admin/settings', 'the server settings'],
};
// Answers of the wrong shape on a tab's other requests, or a main answer missing what the tab draws.
// Each: [tab, path, kind, answer, the sentence].
const SHAPES = [
  ['dashboard', '/api/admin/tasks', 'tasks null', (route) => json(route, null), didntGet('the dashboard')],
  ['dashboard', '/api/admin/dashboard', '{}', (route) => json(route, {}), didntGet('the dashboard')],
  // Libraries' other two requests, each answered every way its main one is; then lists whose rows lack what is drawn.
  ...['/api/servers', '/api/collections'].flatMap((path) => Object.entries(ANSWERS).map(([kind, [answer, sentence]]) => ['libraries', path, `${kind} on ${path}`, answer, sentence('your libraries')])),
  ['libraries', '/api/libraries', '[a folder library without paths]', (route) => json(route, [{ id: 1, name: 'Films', type: 'movies', count: 3 }]), didntGet('your libraries')],
  ['libraries', '/api/servers', '[a server without its address or libraries]', (route) => json(route, [{ id: 9401, name: 'Lake house' }]), didntGet('your libraries')],
  ['libraries', '/api/collections', '[null]', (route) => json(route, [null]), didntGet('your libraries')],
  // Plugins: rows that lack what each plugin card draws.
  ['plugins', '/api/admin/plugins', '[null]', (route) => json(route, [null]), didntGet('the plugins')],
  ['plugins', '/api/admin/plugins', '[a plugin without provides]', (route) => json(route, [{ id: 'odd', name: 'Odd', version: '1.0.0', enabled: true, settings: [], actions: [], config: {} }]), didntGet('the plugins')],
  ['plugins', '/api/admin/plugins', '[a plugin whose settings are not a list]', (route) => json(route, [{ id: 'odd', name: 'Odd', version: '1.0.0', enabled: true, settings: { key: 'a' }, actions: [], config: {}, provides: { sources: [], live: [], homeRows: [], metadata: [], routes: [] } }]), didntGet('the plugins')],
  // Activity: a first page without its list of rows.
  ['activity', '/api/admin/activity', '{}', (route) => json(route, {}), didntGet('the activity')],
  ['activity', '/api/admin/activity', '{ entries: [null] }', (route) => json(route, { entries: [null], more: false }), didntGet('the activity')],
  // Household and Users: a list whose rows are not rows.
  ['profiles', '/api/profiles', '[null]', (route) => json(route, [null]), didntGet('the profiles')],
  ['users', '/api/users', '[null]', (route) => json(route, [null]), didntGet('the people')],
  // Server: the dashboard (for the encoders) and the web apps are awaited like the settings, so they fail the same way;
  // then answers that lack what the tab draws.
  ...['/api/admin/dashboard', '/api/admin/web-apps'].flatMap((path) => Object.entries(ANSWERS).map(([kind, [answer, sentence]]) => ['server', path, `${kind} on ${path}`, answer, sentence('the server settings')])),
  ['server', '/api/admin/dashboard', '{} on /api/admin/dashboard', (route) => json(route, {}), didntGet('the server settings')],
  ['server', '/api/admin/dashboard', '{ tools: {} } on /api/admin/dashboard', (route) => json(route, { tools: {} }), didntGet('the server settings')],
  ['server', '/api/admin/web-apps', '[null] on /api/admin/web-apps', (route) => json(route, [null]), didntGet('the server settings')],
];
for (const theme of desktop('fail')) {
  await leg('fail', theme, { noErrorCheck: true }, async (s, ok) => {
    const { page } = s;
    const cases = [
      ...Object.entries(MAIN).flatMap(([tab, [path, what]]) => Object.entries(ANSWERS).map(([kind, [answer, sentence]]) => [tab, path, kind, answer, sentence(what)])),
      ...SHAPES,
    ];
    for (const [tab, path, kind, answer, text] of cases) {
      const name = `(new) ${tab} answered ${kind}: the tab bar stays, "Couldn't load …" over "${text}", Try again, no console error`;
      try {
        await load(page, '#/settings/profile');
        s.errors.length = 0;
        const off = await override(page, path, answer);
        await hashTo(page, `#/settings/${tab}`, { wait: false });
        await until(page, (text) => (document.querySelector('main')?.innerText || '').includes(text) || [...document.querySelectorAll('main button')].some((b) => b.textContent.trim() === 'Try again'), text, 3000);
        await settle(page, 200, 2000);
        const bar = (await tabBar(page).count()) === 1;
        const said = (await mainText(page)).includes(text) && (await mainText(page)).includes("Couldn't load ") && !(await mainText(page)).includes("Couldn't load this page");
        const retry = await page.locator('main').getByRole('button', { name: 'Try again', exact: true }).isVisible().catch(() => false);
        const errs = s.errors.filter((e) => !NETWORK_NOISE.test(e)).map((e) => e.split('\n')[0]);
        ok(name, bar && said && retry && !errs.length, `tab bar ${bar}, sentence ${said}, Try again ${retry}, errors: ${errs.slice(0, 2).join(' | ') || 'none'}`);
        await off();
      } catch (e) {
        ok(name, false, `did not run: ${String(e.message || e).split('\n')[0]}`);
      }
    }
    // A network failure is said after 400 ms, as the router waits for its own pages: a page being reloaded or closed
    // mid-load (its requests fail as it goes) never flashes "The server didn't answer" on its way out.
    {
      const name = '(new) a tab whose request fails on the network says "The server didn\'t answer…" only after about 400 ms';
      try {
        await load(page, '#/settings/profile');
        let fail;
        const gate = new Promise((r) => (fail = r));
        const off = await override(page, '/api/users', async (route) => {
          await gate;
          return route.abort('failed');
        });
        await hashTo(page, '#/settings/users', { wait: false });
        await sleep(300);
        const t0 = Date.now();
        fail();
        let after = null;
        for (let t = 0; t < 40 && after === null; t++) {
          await sleep(25);
          if ((await mainText(page)).includes("The server didn't answer")) after = Date.now() - t0;
        }
        // The page waits 400 ms; measured from Node it reads 360-410 ms. Anything under 250 ms means it did not wait
        // (without the wait it said it in about 30 ms).
        ok(name, after !== null && after >= 250, after === null ? 'never said' : `said ${after} ms after the failure`);
        await off();
      } catch (e) {
        ok(name, false, `did not run: ${String(e.message || e).split('\n')[0]}`);
      }
    }
    // The cards that load themselves, answered null or {}: the page stays, the card keeps what it shows and says nothing
    // new (no JavaScript error's words), the other cards draw, and still do after a redraw (a pref saved on Profile, the
    // 5-second refresh on the Dashboard); nothing in the console.
    const OTHERS = { // what else shows on the same page (Profile: in the same section)
      profile: [['Apps', 'Symfonium on my phone'], ['Scrobbling', 'ListenBrainz']],
      dashboard: [['Library scan', 'Scan all libraries'], ['Now playing', 'The Long Road']],
    };
    const JS_WORDS = /TypeError|is not a function|Cannot read|is not an object|is not iterable|undefined/;
    for (const [path, tab, card] of [['/api/me/stats', 'profile', 'Stats'], ['/api/me/app-passwords', 'profile', 'Apps'], ['/api/me/scrobblers', 'profile', 'Scrobbling'], ['/api/admin/stats', 'dashboard', 'Household']]) {
      for (const [kind, body] of [['null', null], ['{}', {}]]) {
        const name = `(new) ${path} answered ${kind}: the ${tab} page stays, the ${card} card shows no error's words, the other cards draw (and again after a redraw), no console error`;
        try {
          await load(page, tab === 'profile' ? '#/settings/users' : '#/settings/profile');
          s.errors.length = 0;
          const off = await override(page, path, (route) => json(route, body));
          await hashTo(page, tab === 'profile' ? `#/settings/profile/${card === 'Stats' ? 'stats' : 'apps'}` : `#/settings/${tab}`);
          const drawn = async () => {
            const text = await mainText(page);
            // Stats is alone in its section: its own heading and its choice of range must show (the other cards are looked
            // for in theirs, below).
            const gone = card === 'Stats'
              ? (await page.getByRole('radiogroup', { name: 'Stats for' }).isVisible().catch(() => false)) && (await page.getByRole('heading', { name: 'Stats', level: 2 }).isVisible().catch(() => false)) ? [] : ['Stats itself']
              : OTHERS[tab].filter(([c, t]) => c !== card && !text.includes(t)).map(([c]) => c);
            return { page: (await tabBar(page).count()) === 1 && !text.includes('Something went wrong'), gone, words: (text.match(JS_WORDS) || [])[0] || null };
          };
          const first = await drawn();
          // A pref saved redraws the tab (its control is in another section: saved as that control saves it).
          if (tab === 'profile') await patchOf(page, () => page.evaluate(async () => { const app = await import('/js/app.js'); await app.updatePrefs({ quality: app.state.profile.prefs.quality === '720' ? '480' : '720' }); }));
          else await sleep(5600);
          await sleep(300);
          const again = await drawn();
          if (card === 'Stats') {
            await section(page, 'profile', 'apps');
            const text = await mainText(page);
            again.gone.push(...OTHERS.profile.filter(([, t]) => !text.includes(t)).map(([c]) => c));
          }
          const errs = s.errors.map((e) => e.split('\n')[0]);
          ok(name, first.page && !first.gone.length && !first.words && again.page && !again.gone.length && !again.words && !errs.length,
            `first ${JSON.stringify(first)}, after a redraw ${JSON.stringify(again)}, errors: ${errs.slice(0, 2).join(' | ') || 'none'}`);
          await off();
        } catch (e) {
          ok(name, false, `did not run: ${String(e.message || e).split('\n')[0]}`);
        }
      }
    }
  });
}

// ---------------- fail, slow: a tab's answer over a second: the frame with a spinner, then the tab or the sentence ----------------
if (LEGS.includes('fail')) {
  for (const [theme, opts] of [...THEMES.map((t) => [t, {}]), ['midnight', { width: 390, height: 844, phone: true }]]) {
    await leg(`slow${opts.phone ? ' phone' : ''}`, theme, { ...opts, allow: NETWORK_NOISE }, async (s, ok) => {
      const { page } = s;
      /** A request answered only when release(how) is called: how is 'ok' or a function of the route. */
      const held = async (path) => {
        let release;
        const gate = new Promise((r) => (release = r));
        const off = await override(page, path, async (route) => { const how = await gate; return how === 'ok' ? route.fallback() : how(route); });
        return { release, off };
      };
      let slowHash = '';
      const go = (hash) => { slowHash = hash; return page.evaluate((h) => { location.hash = h; }, hash.slice(1)); };
      const spinning = (label = slowHash.includes('server') ? 'Loading server settings' : 'Loading settings') => until(page, (label) => { const e = [...document.querySelectorAll('main .settings-content [role="status"]')].find((x) => x.textContent.trim() === label); return e?.checkVisibility(); }, label, 4000);
      const cases = [['#/settings/server/downloads', '/api/admin/settings', 'Allow downloads', 'the server settings', 'Downloads · Server settings'], ['#/settings/users', '/api/users', 'Add person', 'the people', 'Users']];
      for (const [hash, path, text, what, title] of cases) {
        const shown = (t) => until(page, (t) => document.querySelector('main .settings-content')?.innerText.includes(t), t);
        await load(page, '#/settings/profile');
        let h = await held(path);
        const t0 = Date.now();
        await page.evaluate(() => { window.__said = []; const see = () => { const e = document.querySelector('main .settings-content [role="status"]'); if (e && !window.__said.length) window.__said.push(performance.now() - window.__t0); requestAnimationFrame(see); }; window.__t0 = performance.now(); see(); });
        await go(hash);
        const label = hash.includes('server') ? 'Loading server settings' : 'Loading settings';
        ok(`${hash}: a slow answer: the spinner "${label}" in the frame`, await spinning(label));
        const at = await page.evaluate(() => Math.round(window.__said[0]));
        ok(`${hash}: … only after a second`, at >= 950 && Date.now() - t0 >= 950, `${at} ms`);
        const frame = await page.evaluate(() => ({ tabs: document.querySelectorAll('main nav[aria-label="Settings sections"] a').length, rail: document.querySelectorAll('main a[data-section]').length, h2: [...document.querySelectorAll('main h2')].filter((e) => e.checkVisibility()).map((e) => e.textContent).join(), back: Boolean([...document.querySelectorAll('main a')].find((a) => a.textContent.startsWith('‹'))) }));
        const server = hash.includes('server');
        ok(`${hash}: … the frame round it, and the title`, (opts.phone && server ? frame.back && !frame.tabs : frame.tabs === 9 && frame.rail === (server ? 11 : 0)) && frame.h2 === (server ? 'Downloads' : '') && (await page.title()).startsWith(`${title} · `), JSON.stringify(frame));
        if (server) { // a switch while it is on its way: in the frame, nothing asked again
          const asked = s.requests.length;
          await go('#/settings/server/casting');
          ok(`${hash}: … a section switched while it waits`, await until(page, () => document.querySelector('#set-sec-title')?.textContent === 'Casting') && await spinning(label) && !s.requests.slice(asked).some((r) => r.path === path));
          await go(hash);
          await until(page, () => document.querySelector('#set-sec-title')?.textContent === 'Downloads');
        }
        // Nothing has the focus when the answer comes; with the remote it goes into the content.
        await page.keyboard.press('ArrowDown');
        await page.evaluate(() => document.activeElement?.blur?.());
        h.release('ok');
        ok(`${hash}: … then the tab`, (await shown(text)) && !(await page.locator('main [role="status"]', { hasText: label }).count()));
        ok(`${hash}: … the focus on the content's first control`, await until(page, () => document.activeElement?.matches('main .settings-content :is(input, button)'), null, 2000), await focusText(page));
        await h.off();
        await settle(page);
        // A focus that is somewhere stays there.
        await load(page, '#/settings/profile');
        h = await held(path);
        await go(hash);
        await spinning();
        const link = (opts.phone && server ? page.locator('main a', { hasText: '‹' }) : tabBar(page).getByRole('link')).first();
        await link.focus();
        h.release('ok');
        await shown(text);
        ok(`${hash}: … a focus elsewhere stays`, await isFocused(link), await focusText(page));
        await h.off();
        await settle(page);
        // With the remote: the current rail item or tab while there is only the spinner, then the first control (a phone's
        // section screen starts on Back and stays there); a focus the person has moved stays.
        for (const touched of [false, true]) {
          await load(page, '#/settings/profile');
          await page.keyboard.press('ArrowDown');
          h = await held(path);
          await go(hash);
          await spinning();
          await sleep(150);
          const where = () => page.evaluate(() => { const a = document.activeElement; const bar = a.closest('nav[aria-label="Settings sections"]'); return a.dataset.section ? `rail ${a.dataset.section} ${a.getAttribute('aria-current')}` : bar ? `tab ${a.getAttribute('aria-current')}` : a.textContent.startsWith('‹') ? 'back' : a.tagName; });
          const want = server ? (opts.phone ? 'back' : 'rail downloads page') : 'tab page';
          const was = await where();
          ok(`${hash}: … with the remote, while it waits: ${want}`, was === want, was);
          if (touched) await page.keyboard.press(server ? 'ArrowUp' : 'ArrowLeft');
          const moved = await page.evaluate(() => (window.__was = document.activeElement) && document.activeElement.textContent);
          h.release('ok');
          await shown(text);
          await sleep(200);
          const stays = touched || want === 'back';
          const end = await page.evaluate(() => ({ same: document.activeElement === window.__was, first: document.activeElement === [...(document.querySelector('main .set-sec') || document.querySelector('main .settings-content')).querySelectorAll('a[href], button, input, select, textarea')].find((e) => e.checkVisibility() && !e.closest('[hidden]') && !e.disabled) }));
          ok(`${hash}: … ${stays ? `a focus ${touched ? 'the person moved' : 'on Back'} stays` : 'then the first control'}`, stays ? end.same : end.first && !end.same, `${moved.slice(0, 20)} ${JSON.stringify(end)} ${await focusText(page)}`);
          await h.off();
          await settle(page);
        }
        // It fails late: the sentence and Try again in the same place; Try again loads it.
        await load(page, '#/settings/profile');
        h = await held(path);
        await go(hash);
        await spinning();
        h.release((route) => json(route, { error: 'The database is busy.' }, 500));
        const said = await shown(`Couldn't load ${what}`);
        const place = await page.evaluate(() => { const b = [...document.querySelectorAll('main button')].find((x) => x.textContent.trim() === 'Try again'); return { again: Boolean(b), col: Boolean(b?.closest('#set-sec-title, .set-sec')), rail: document.querySelectorAll('main a[data-section]').length, spin: document.querySelectorAll('main .settings-content [role="status"]').length }; });
        ok(`${hash}: a slow failure: "Couldn't load ${what}", the server's sentence and Try again where the spinner was`, said && (await mainText(page)).includes('The database is busy. Trying again is safe.') && place.again && !place.spin && place.col === server && (opts.phone || place.rail === (server ? 11 : 0)), JSON.stringify(place));
        await h.off();
        await page.getByRole('button', { name: 'Try again', exact: true }).click();
        ok(`${hash}: … Try again loads it`, await shown(text));
        // Left while it was on its way: dropped.
        await load(page, '#/settings/profile');
        h = await held(path);
        await go(hash);
        await spinning();
        await go('#/settings/plugins');
        await until(page, () => /Last\.fm|plugin/i.test(document.querySelector('main .settings-content')?.innerText || '') && document.querySelector('main [aria-current="page"][href="#/settings/plugins"]'));
        const text0 = await mainText(page);
        h.release((route) => json(route, { error: 'Late.' }, 500));
        await sleep(600);
        ok(`${hash}: left while it waits: its answer is dropped`, (await hashNow(page)) === '#/settings/plugins' && !(await mainText(page)).includes('Late.') && (await mainText(page)).slice(0, 80) === text0.slice(0, 80));
        await h.off();
      }
    });
  }
}

// ---------------- leaks: 20 visits to every tab, left at once ----------------
for (const theme of desktop('leaks')) {
  await leg('leaks', theme, { clock: 'real', timers: true, allow: NETWORK_NOISE }, async (s, ok) => {
    const { page } = s;
    await page.route(/\/api\//, async (route) => { await sleep(300); return route.fallback(); });
    await load(page, '#/search');
    const visit = async (tab, { stay = false } = {}) => {
      const n = s.requests.length;
      await page.evaluate((h) => { location.hash = h; }, `/settings/${tab}`);
      if (stay) {
        await pageChanged(page);
        await settle(page, 200);
      } else {
        // At once: as soon as the tab has asked for something (the Profile tab asks for nothing of its own).
        for (let t = 0; t < 8 && s.requests.length === n; t++) await sleep(25);
      }
      await page.evaluate(() => { location.hash = '/search'; });
    };
    // One visit to each tab first (the modules load, the app sets up what it keeps), with the Dashboard drawn and left.
    for (const tab of Object.values(TAB_IDS)) await visit(tab, { stay: tab === 'dashboard' });
    await settle(page);
    await sleep(5000);
    const base = await page.evaluate(() => window.__timers());
    const baseL = await page.evaluate(() => window.__listeners());
    ok('the timer count sees Settings\' own timers (the Dashboard\'s refresh was made and counted)', base.settingsMade > 0, JSON.stringify(base.settingsMade));
    for (let i = 0; i < 20; i++) for (const tab of Object.values(TAB_IDS)) await visit(tab);
    await pageChanged(page).catch(() => {});
    await settle(page);
    await sleep(5000);
    const after = await page.evaluate(() => window.__timers());
    const afterL = await page.evaluate(() => window.__listeners());
    ok('5 s after 180 visits left at once: no setInterval/setTimeout from Settings still pending', after.settings.length === 0, after.settings.slice(0, 3).join(' | '));
    ok('… no more intervals pending than before the visits', after.intervals <= base.intervals, `${base.intervals} -> ${after.intervals}`);
    ok('… no more timeouts pending than before the visits', after.timeouts <= base.timeouts, `${base.timeouts} -> ${after.timeouts}`);
    // Listeners on window, document, <html>, <body> and media queries: none that Settings code added (its whole stack
    // is read) is still there. Listeners the rest of the app adds as it goes are listed, not judged: the page the leg
    // ends on (Search) adds its own keydown/keyup when it follows the focus, at a moment that varies run to run (it
    // made the count read 54 -> 56 in one run of two). A listener Settings leaves behind fails this, as a deliberate
    // one did when it was tried.
    const fromSettings = new Set(afterL.settings);
    const extra = afterL.list.filter((l) => { const i = baseL.list.indexOf(l); if (i < 0) return !fromSettings.has(l); baseL.list.splice(i, 1); return false; });
    ok('… no listener added by Settings code left on window, document, <html>, <body> or a media query', !afterL.settings.length, `${baseL.count} -> ${afterL.count} (added by Settings during the visits: ${afterL.settingsMade - baseL.settingsMade})${extra.length ? `; new, from the rest of the app: ${[...new Set(extra)].slice(0, 4).join(' | ')}` : ''}${afterL.settings.length ? `; from Settings: ${afterL.settings.slice(0, 3).join(' | ')}` : ''}`);
  });
}

// ---------------- phone: list, section and Back (S01-05); the chip row keeps the chosen chip in view ----------------
// First, #/settings/server opened by address (the leg's first load, so a fresh page). Asserted: the row overflows, is
// scrolled at least 80% of the way to its end, and the whole Settings chip is inside it (the page centres the chip as
// soon as the row has a width, which can be before the fonts have widened the chips, and again once they are in).
// Then, reached the way a person does, a chip at a time once the page's fonts are in, with view transitions as the
// browser has them: there the whole chip is inside. useChipInView (public/js/views/settings.js) waits a frame at a
// time until the row is on the page and has a width, so a transition that puts the new view on the page a frame or
// more later no longer leaves the chip off screen, as the page before the move did about 3 moves in 10.
if (LEGS.includes('phone')) {
  await leg('phone', 'orbit', { width: 390, height: 844, phone: true }, async (s, ok) => {
    const { page } = s;
    await load(page, '#/settings/server');
    await sleep(500);
    const fresh = await page.evaluate(() => {
      const nav = document.querySelector('main nav[aria-label="Settings sections"]');
      const cur = nav?.querySelector('[aria-current="page"]');
      if (!nav || !cur) return null;
      const n = nav.getBoundingClientRect();
      const c = cur.getBoundingClientRect();
      const max = nav.scrollWidth - nav.clientWidth;
      return { chip: cur.textContent.trim(), scrolled: Math.round(nav.scrollLeft), max, leftIn: c.left >= n.left - 1 && c.left <= n.right, shows: Math.round(Math.min(c.right, n.right) - Math.max(c.left, n.left)), box: [Math.round(c.left), Math.round(c.right)], row: [Math.round(n.left), Math.round(n.right)] };
    });
    ok('#/settings/server opened by address: the row overflows, is scrolled ≥ 80% of the way, and the whole Settings chip is inside the row',
      fresh && fresh.chip === 'Settings' && fresh.max > 0 && fresh.scrolled >= 0.8 * fresh.max && fresh.leftIn && fresh.shows >= fresh.box[1] - fresh.box[0] - 1, JSON.stringify(fresh));
    await load(page, '#/settings/profile');
    await page.evaluate(() => document.fonts.ready);
    const where = () => page.evaluate(() => {
      const nav = document.querySelector('main nav[aria-label="Settings sections"]');
      const cur = nav?.querySelector('[aria-current="page"]');
      if (!nav || !cur) return null;
      const n = nav.getBoundingClientRect();
      const c = cur.getBoundingClientRect();
      return { chip: cur.textContent.trim(), inside: c.left >= n.left - 1 && c.right <= n.right + 1, box: [Math.round(c.left), Math.round(c.right)], row: [Math.round(n.left), Math.round(n.right)], scrolled: Math.round(nav.scrollLeft), overflow: nav.scrollWidth > nav.clientWidth };
    });
    const transitions = await page.evaluate(() => typeof document.startViewTransition === 'function');
    ok('the browser has view transitions (the moves below go through them)', transitions, String(transitions));
    for (const tab of ['users', 'server', 'users', 'server', 'users', 'server', 'users', 'server', 'users', 'server']) {
      await hashTo(page, `#/settings/${tab}`);
      await until(page, () => {
        const nav = document.querySelector('main nav[aria-label="Settings sections"]');
        const c = nav?.querySelector('[aria-current="page"]')?.getBoundingClientRect();
        const n = nav?.getBoundingClientRect();
        return c && c.left >= n.left - 1 && c.right <= n.right + 1;
      }, null, 3000);
      const r = await where();
      ok(`#/settings/${tab}: the row overflows and is scrolled so the chosen chip is inside the row's box`, r?.overflow && r.scrolled > 0 && r.inside, JSON.stringify(r));
    }
  });
  for (const theme of THEMES) {
    await leg('phone: list and section', theme, { width: 390, height: 844, phone: true }, async (s, ok) => {
      const { page } = s;
      const item = (id) => page.locator(`main a[data-section="${id}"]`);
      const back = (label) => page.locator('main a', { hasText: `‹ ${label}` });
      const onSection = (name) => until(page, (t) => document.querySelector('main section[aria-labelledby="set-sec-title"]')?.checkVisibility() && document.querySelector('#set-sec-title').textContent === t, name);
      const onList = () => until(page, () => document.querySelectorAll('main a[data-section]').length > 0);
      for (const [tab, id, label] of [['profile', 'listening', 'Profile'], ['server', 'downloads', 'Server settings']]) {
        const name = SECTIONS[tab].find((x) => x.id === id).name;
        await load(page, `#/settings/${tab}`);
        const rows = await page.locator('main a[data-section]').evaluateAll((list) => list.map((a) => ({ h: Math.round(a.getBoundingClientRect().height), go: [...a.children].some((c) => c.textContent === '›' && c.checkVisibility() && c.getAttribute('aria-hidden') === 'true'), in: a.getBoundingClientRect().right <= innerWidth })));
        ok(`${tab}: the list's rows are 56 px or more and end in "›"`, rows.length === SECTIONS[tab].length && rows.every((r) => r.h >= 56 && r.go && r.in), JSON.stringify(rows));
        const seen = await watchTab(s, page);
        await item(id).tap();
        ok(`${tab}: a tap opens ${name}, focus on Back`, (await onSection(name)) && await isFocused(back(label)), await focusText(page));
        await back(label).tap();
        ok(`${tab}: Back returns to the list with ${name} focused and in view`, (await onList()) && await isFocused(item(id)) && await item(id).evaluate((a) => { const r = a.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), await focusText(page));
        // iOS does not focus a tapped link: the focus is on <main>, where the router puts it, or on nothing.
        for (const where of ['main', 'body']) {
          const park = () => page.evaluate((w) => { if (w === 'main') { const m = document.querySelector('main'); if (!m.hasAttribute('tabindex')) m.tabIndex = -1; m.focus({ preventScroll: true }); } else document.activeElement.blur(); }, where);
          await park();
          await page.evaluate((h) => { location.hash = h; }, `/settings/${tab}/${id}`);
          ok(`${tab}: opened with the focus on ${where}: it goes to Back`, (await onSection(name)) && await isFocused(back(label)), await focusText(page));
          await park();
          await page.evaluate((h) => { location.hash = h; }, `/settings/${tab}`);
          ok(`${tab}: … and back, to the item just left`, (await onList()) && await isFocused(item(id)), await focusText(page));
        }
        await item(id).tap();
        await onSection(name);
        await page.goBack();
        ok(`${tab}: the browser's Back lands on the list, the item focused`, (await onList()) && (await hashNow(page)) === `#/settings/${tab}` && await isFocused(item(id)), `${await hashNow(page)} ${await focusText(page)}`);
        const r = await seen();
        ok(`${tab}: all of it in place: no request, the tab still mounted`, r.kept && !r.asked.length, JSON.stringify(r));
        await page.goForward();
        ok(`${tab}: Forward opens ${name} again`, await onSection(name));
        await page.reload();
        ok(`${tab}: a reload lands on ${name}, alone, with Back and no tab row`, (await until(page, () => document.querySelector('main .settings-content'), null, 10000)) && (await onSection(name)) && (await back(label).isVisible()) && (await tabBar(page).count()) === 0);
        await settle(page);
        await back(label).tap();
        ok(`${tab}: Back after the reload: the list, the item focused`, (await onList()) && await isFocused(item(id)), await focusText(page));
      }
      await load(page, '#/settings/nothing');
      ok('an unknown tab goes to #/settings: the first tab\'s list', (await hashNow(page)) === '#/settings' && (await placeNow(page)).rail === SECTIONS.profile.length, JSON.stringify(await placeNow(page)));
      await load(page, '#/settings/nothing/general');
      ok('an unknown tab with a section, too', (await hashNow(page)) === '#/settings' && (await placeNow(page)).rail === SECTIONS.profile.length, JSON.stringify(await placeNow(page)));
    });
  }
}

console.log(`(${Math.round((Date.now() - started) / 1000)} s)`);
console.log(failed() ? `${failed()} FAIL` : 'ALL PASS');
process.exit(failed() ? 1 : 0);
