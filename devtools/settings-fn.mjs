// Settings' behaviour on the made-up Settings data (settings-fixtures.mjs), through what a person can reach (roles,
// labels, text, the address and the requests the page makes), never the screen's own parts, so the same checks could
// run on the page before the move to Preact and on the Preact page. Prints PASS/FAIL lines and ALL PASS; exit 1 on a
// FAIL. Desktop (1366×900) on Midnight and Orbit; the `phone` leg on Orbit at 390×844.
//   BASE=http://localhost:8800 node devtools/settings-fn.mjs [tabs appearance menu profile household libraries users plugins server live dashboard activity fail leaks phone]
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
import { ACCENT_SWATCHES } from '../public/js/tint.js';

guardBase();
const ALL = ['tabs', 'appearance', 'menu', 'profile', 'household', 'libraries', 'users', 'plugins', 'server', 'live', 'dashboard', 'activity', 'fail', 'leaks', 'phone'];
const LEGS = process.argv.slice(2).length ? process.argv.slice(2) : ALL;
const THEMES = (process.env.THEMES || 'midnight,orbit').split(',');
const PAYLOAD = new URL('./fixtures/settings-server-payload.json', import.meta.url);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const started = Date.now();

const PEOPLE = { admin: { user: 'dallas' }, viewer: { user: 'guest', profile: 'guest' }, kids: { user: 'guest', profile: 'Kids' } };
// Every pref a leg may change, put back afterwards.
const PREFS = ['theme', 'reduceMotion', 'accent', 'glass', 'reduceEffects', 'oled', 'contrast', 'textScale', 'cardPreviews', 'pinnedLibraries', 'quality', 'subtitleSize', 'subtitleLanguage', 'audioLanguage', 'autoplayNext', 'skipIntros', 'levelVolume', 'spokenBack', 'spokenForward'];
const TAB_IDS = { Profile: 'profile', Household: 'profiles', Dashboard: 'dashboard', Libraries: 'libraries', Users: 'users', Plugins: 'plugins', 'Live TV': 'live', Activity: 'activity', Server: 'server' };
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
  const settings = (s) => /\/js\/(views\/settings[\w-]*|ui\/forms|settings-rules)\.js/.test(s);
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
  await page.waitForFunction(() => !/Loading stats|Looking for devices…/.test(document.querySelector('main')?.innerText || ''), null, { timeout: 4000 }).catch(() => {});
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
/** The panel (a section with this level-2 heading). */
const panel = (page, name) => page.locator('main section').filter({ has: page.getByRole('heading', { name, exact: typeof name === 'string', level: 2 }) }).last();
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
      ok(`${label}: the title starts with "${label}" and only its tab is aria-current="page"`, title.startsWith(`${label} · `) && current.length === 1 && current[0].trim() === label, `${title} | ${current.join(', ')}`);
    }
  });
  for (const who of ['viewer', 'kids']) {
    await leg(`tabs: ${who}`, theme, { who }, async (s, ok) => {
      const { page } = s;
      await load(page, '#/settings');
      ok('the heading is "Profile"', (await page.locator('main h1').innerText()).trim() === 'Profile');
      if (who === 'viewer') {
        const names = await tabBar(page).getByRole('link').allInnerTexts();
        ok('2 tabs: Profile, Household', names.map((n) => n.trim()).join() === 'Profile,Household', names.join(', '));
      } else {
        ok('no tab bar', (await tabBar(page).count()) === 0);
        ok('the Profile card says "Kids profile"', await panel(page, 'Profile').getByText('Kids profile', { exact: true }).isVisible().catch(() => false));
      }
      ok('the title starts with "Profile"', (await page.title()).startsWith('Profile · '), await page.title());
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

// ---------------- appearance: each control saves the right pref ----------------
for (const theme of desktop('appearance')) {
  const prefs = { accent: null, glass: 'tinted', reduceEffects: null, oled: null, contrast: null, textScale: null, cardPreviews: null, reduceMotion: false };
  await leg('appearance', theme, { prefs }, async (s, ok) => {
    const { page } = s;
    await load(page, '#/settings/profile');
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
    await saved('More contrast off', more, () => press(more, 'Space'), { contrast: 'normal' });
    const cards = page.getByRole('switch', { name: /^Play previews on cards/ });
    await saved('Play previews on cards', cards, () => press(cards, 'Space'), { cardPreviews: false });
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
    await load(page, '#/settings/profile');
    ok('on Daylight there is no True black switch', (await page.getByRole('switch', { name: /^True black/ }).count()) === 0 && (await page.getByRole('switch', { name: /^More contrast/ }).count()) === 1);
  });
}

// ---------------- menu: Pin, Move up, Move down ----------------
for (const theme of desktop('menu')) {
  await leg('menu', theme, { prefs: { pinnedLibraries: [2, 1] } }, async (s, ok) => {
    const { page } = s;
    await load(page, '#/settings/profile');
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
    await load(page, '#/settings/profile');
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
    await sends('Even out volume between songs (off)', () => press(page.getByRole('switch', { name: /^Even out volume between songs/ }), 'Space'), { levelVolume: false });
    await sends('Skip back 30 seconds', () => page.getByLabel('Skip back', { exact: true }).selectOption({ label: '30 seconds' }), { spokenBack: 30 });
    await sends('Skip forward 60 seconds', () => page.getByLabel('Skip forward', { exact: true }).selectOption({ label: '60 seconds' }), { spokenForward: 60 });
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
    const leftMidway = async (what, method, path, act, want) => {
      await load(page, '#/settings/profile');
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
    await leftMidway('Revoke an app password', 'DELETE', '/me/app-passwords/9701', async () => {
      await press(page.getByRole('button', { name: 'Revoke Symfonium on my phone', exact: true }));
      await press(page.getByRole('group', { name: 'Revoke Symfonium on my phone?' }).getByRole('button', { name: 'Revoke', exact: true }));
    }, ['Revoked Symfonium on my phone']);
    await leftMidway('Make an app password', 'POST', '/me/app-passwords', async () => {
      await panel(page, 'Apps').getByLabel('Name', { exact: true }).fill('Left midway');
      await press(page.getByRole('button', { name: 'Add an app password', exact: true }));
    }, []);
    await leftMidway('Approve a Quick Connect code', 'POST', '/quickconnect/approve', async () => {
      await page.getByLabel('Code', { exact: true }).fill('ABC123');
      await press(page.getByRole('button', { name: 'Approve', exact: true }));
    }, ['Signed in Lounge TV']);
    await leftMidway('Change password', 'POST', '/me/password', async () => {
      await page.getByLabel('Current password', { exact: true }).fill('not-the-password');
      await page.getByLabel('New password', { exact: true }).fill('abcdefgh1');
      await page.getByLabel('Confirm new password', { exact: true }).fill('abcdefgh1');
      await press(page.getByRole('button', { name: 'Change password', exact: true }));
    }, ['Password changed. Other devices were signed out.']);
  });
  await leg('profile: kids', theme, { who: 'kids' }, async (s, ok) => {
    const { page } = s;
    await load(page, '#/settings/profile');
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
    // An untouched form: the body sent equals today's.
    await page.getByRole('button', { name: 'Save settings', exact: true }).click();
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
    const before = s.requests.length;
    await page.getByRole('button', { name: 'Find devices again', exact: true }).click();
    ok('Find devices again asks with ?refresh=1 and lists the devices', await until(page, () => /Lounge TV/.test(document.querySelector('main').innerText) && !/Looking for devices…/.test(document.querySelector('main').innerText), null, 4000) && s.requests.slice(before).some((r) => r.path === '/api/cast/devices?refresh=1'));
    const n = await toastCount(page);
    await page.locator("xpath=//main//button[normalize-space(.)='Remove'][contains(.., 'Bedroom TV')]").click();
    const ask = dialog(page, 'Remove Bedroom TV from cast devices?');
    ok('Remove (a device added by address) asks first', await ask.waitFor({ timeout: 4000 }).then(() => true, () => false));
    await ask.getByRole('button', { name: 'Remove from cast devices', exact: true }).click();
    ok('Remove sends DELETE /api/cast/devices/manual%3A10.0.0.41 and toasts "Bedroom TV removed from cast devices"', (await toastSince(page, n, 'Bedroom TV removed from cast devices')) && sentOf(page, 'DELETE', /^\/api\/cast\/devices\/manual(%3A|:)10\.0\.0\.41$/).length === 1, JSON.stringify(page.__sent.map((x) => x.path)));
    await settle(page);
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
    const answered = await until(page, () => /Lounge TV/.test(document.querySelector('main').innerText) && /Secure address:/.test(document.querySelector('main').innerText), null, 8000);
    await settle(page);
    ok('typing in Server name survives the cast devices and HTTPS answers', answered && (await name.inputValue()) === 'Typed while loading', `${answered} "${await name.inputValue()}"`);
    await off1();
    await off2();

    // A save keeps what is typed; then, in today's order, the cast devices are asked for again, /api/status is read and
    // its server name goes in the brand.
    await load(page, '#/settings/server');
    const login = page.getByLabel('Sign-in page message', { exact: true });
    await login.fill('Typed before saving');
    const r0 = s.requests.length;
    const n3 = await toastCount(page);
    await page.getByRole('button', { name: 'Save settings', exact: true }).click();
    const saved = await toastSince(page, n3, 'Server settings saved');
    await settle(page);
    const asked = s.requests.slice(r0).map((r) => `${r.method} ${r.path}`);
    const at = (x) => asked.indexOf(x);
    const brand = (await page.locator('.brand-name').first().textContent().catch(() => null))?.trim();
    ok('a save toasts "Server settings saved" and keeps what was typed; then GET /api/cast/devices, then GET /api/status, and the brand shows its server name',
      saved && (await login.inputValue()) === 'Typed before saving' && at('PUT /api/admin/settings') >= 0 && at('PUT /api/admin/settings') < at('GET /api/cast/devices') && at('GET /api/cast/devices') < at('GET /api/status') && brand === s.status.serverName,
      `${saved} "${await login.inputValue()}" ${asked.join(', ')} brand "${brand}"`);
    // Fields changed with no event (a password manager, autofill): the save sends what the fields show, as today's
    // page read them at submit.
    {
      await load(page, '#/settings/server');
      const lyrics = page.getByRole('switch', { name: /^Online lyrics/ });
      const was = await lyrics.isChecked();
      await page.getByLabel('Server name', { exact: true }).evaluate((el) => { el.value = 'Filled with no event'; });
      await page.getByLabel('Default quality for everyone', { exact: true }).evaluate((el) => { el.value = '480'; });
      await lyrics.evaluate((el) => { el.checked = !el.checked; });
      const r0 = page.__sent.length;
      await page.getByRole('button', { name: 'Save settings', exact: true }).click();
      await until(page, () => window.__toasts.some((t) => t.includes('Server settings saved')), null, 4000);
      const sent = page.__sent.slice(r0).filter((x) => x.method === 'PUT' && x.path === '/api/admin/settings').at(-1)?.body;
      ok('fields changed with no event are sent as they show (Server name, Default quality, Online lyrics)', sent?.serverName === 'Filled with no event' && sent?.defaultQuality === '480' && sent?.onlineLyrics === !was, JSON.stringify(sent && { serverName: sent.serverName, defaultQuality: sent.defaultQuality, onlineLyrics: sent.onlineLyrics }));
      await settle(page);
    }
    // A failed save says what went wrong, and nothing reaches the console.
    await load(page, '#/settings/server');
    const e1 = s.errors.length;
    const offPut = await override(page, '/api/admin/settings', (route) => json(route, { error: 'The database is busy.' }, 500), 'PUT');
    const n4 = await toastCount(page);
    await page.getByRole('button', { name: 'Save settings', exact: true }).click();
    const failedSave = await toastSince(page, n4, "Couldn't save server settings. The database is busy.");
    await sleep(500);
    forgiveNoise(s, e1);
    ok(`(new) a failed save toasts "Couldn't save server settings. The database is busy." and nothing in the console`, failedSave && s.errors.length === e1, s.errors.slice(e1).map((e) => e.split('\n')[0]).join(' | '));
    await offPut();

    // Web apps: Remove asks first, sends the DELETE and reads the list again; Edit → Save reads it again and puts focus
    // on the row's first button.
    await load(page, '#/settings/server');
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
    await port.fill('9555');
    const h0 = httpsAsks();
    await sleep(4500);
    const polled = httpsAsks() - h0;
    ok('while the secure address is starting, the card asks again every 2 s (2 or more in 4.5 s) and Server name keeps what is typed', polled >= 2 && (await name2.inputValue()) === 'Typed while starting', `${polled} asks, "${await name2.inputValue()}"`);
    ok('(new) … and the HTTPS port keeps what is typed', (await port.inputValue()) === '9555', `"${await port.inputValue()}"`);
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

    // The cards arrive with the page, as before: their first reads start before the web apps are asked for and are not
    // waited for. Here the three card requests are answered first (the cast devices twice: the address hint, then the
    // list) and /api/admin/web-apps only then; the first frame that shows the Server form (watched with
    // requestAnimationFrame from before the move) already has the HTTPS card's body, the devices and the webhook address.
    const cardPaths = ['/api/cast/devices', '/api/admin/https', '/api/admin/arr'];
    const firstFrame = async ({ hold = null, leave = false } = {}) => {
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
      await page.evaluate(() => {
        window.__firstFrame = null;
        const look = () => {
          const card = document.querySelector('main .https-card');
          if (!card) return requestAnimationFrame(look);
          const text = (sel) => document.querySelector(sel)?.innerText.trim() || '';
          window.__firstFrame = { https: card.querySelector('.stack')?.children.length || 0, devices: text('main .cast-devices'), webhook: text('main .arr-address') };
        };
        requestAnimationFrame(look);
      });
      if (leave) {
        await page.evaluate(() => { location.hash = '/settings/server'; });
        await sleep(200);
        await hashTo(page, '#/search');
      } else await hashTo(page, '#/settings/server');
      const frame = await page.evaluate(() => window.__firstFrame);
      return { frame, done: async () => { for (const off of offs) await off(); } };
    };
    {
      const { frame, done } = await firstFrame();
      ok('the cards\' answers in before the web apps: the first frame of the Server page has the HTTPS card\'s body, the devices (not "Looking for devices…") and the webhook address',
        frame && frame.https > 0 && /Lounge TV/.test(frame.devices) && !/Looking for devices…/.test(frame.devices) && /\/api\/hooks\/arr\?key=made-up-webhook-key-0001$/.test(frame.webhook), JSON.stringify(frame));
      await done();
    }
    {
      // A slow card does not hold the page: the HTTPS answer held 2 s; the page shows first, the card fills in after.
      let open;
      const gate = new Promise((r) => (open = r));
      const { frame, done } = await firstFrame({ hold: { path: '/api/admin/https', until: gate } });
      open();
      const filled = await until(page, () => /Secure address:|This page isn’t secure/.test(document.querySelector('main .https-card')?.innerText || ''), null, 4000);
      ok('a slow HTTPS answer does not hold the page (the form shows before it, the card fills in when it comes)', frame && frame.https === 0 && /Lounge TV/.test(frame.devices) && filled, `${JSON.stringify(frame)} filled ${filled}`);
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
      ['/api/cast/devices', '500', ANSWERS[500][0], "Couldn't look for cast devices. The database is busy."],
      ['/api/cast/devices', 'null', ANSWERS.null[0], null],
      ['/api/admin/https', 'null', ANSWERS.null[0], null],
      ['/api/admin/arr', 'null', ANSWERS.null[0], null],
    ];
    for (const [path, kind, answer, says] of odd) {
      const e0 = s.errors.length;
      const off = await override(page, path, answer);
      await load(page, '#/settings/server');
      const drawn = await page.getByRole('button', { name: 'Save settings', exact: true }).isVisible().catch(() => false);
      const said = !says || (await panel(page, 'Casting').locator('.cast-devices .error-text').innerText().catch(() => '')) === says;
      await sleep(300);
      forgiveNoise(s, e0);
      const errs = s.errors.slice(e0).map((e) => e.split('\n')[0]);
      ok(`${kind === 'null' ? '(new) ' : ''}${path} answered ${kind}: the form is drawn${says ? `, the Devices list says "${says}"` : ''}, nothing in the console`, drawn && said && !errs.length, `drawn ${drawn}, said ${said}, errors: ${errs.join(' | ') || 'none'}`);
      await off();
    }
  });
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
    const OTHERS = {
      profile: [['Stats', 'hours watched'], ['Apps', 'Symfonium on my phone'], ['Scrobbling', 'ListenBrainz']],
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
          await hashTo(page, `#/settings/${tab}`);
          const drawn = async () => {
            const text = await mainText(page);
            const gone = OTHERS[tab].filter(([c, t]) => c !== card && !text.includes(t)).map(([c]) => c);
            return { page: (await tabBar(page).count()) === 1 && !text.includes('Something went wrong'), gone, words: (text.match(JS_WORDS) || [])[0] || null };
          };
          const first = await drawn();
          const quality = page.getByLabel('Default quality', { exact: true });
          if (tab === 'profile') await patchOf(page, async () => quality.selectOption((await quality.inputValue()) === '720' ? '480' : '720'));
          else await sleep(5600);
          await sleep(300);
          const again = await drawn();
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

// ---------------- phone: the chip row keeps the chosen chip in view ----------------
// First, #/settings/server opened by address (the leg's first load, so a fresh page). Asserted: the row overflows, is
// scrolled at least 80% of the way to its end, the Server chip's left edge is inside the row and at least 40 px of
// the chip shows. NOT asserted: the whole chip inside the row. The page centres the chip once, as soon as the row is on
// the page with a width, which can be before the fonts have widened the chips; on Orbit it then stops short (the
// Settings page before the move: scrollLeft 668 of 747, the chip's right edge 46 px past the row's, on 12 fresh loads):
// the font race, the reason compare.mjs masks the row.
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
    ok('#/settings/server opened by address: the row overflows, is scrolled ≥ 80% of the way, and the Server chip starts inside the row with ≥ 40 px showing (the whole chip is not asserted: font race)',
      fresh && /server/i.test(fresh.chip) && fresh.max > 0 && fresh.scrolled >= 0.8 * fresh.max && fresh.leftIn && fresh.shows >= 40, JSON.stringify(fresh));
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
}

console.log(`(${Math.round((Date.now() - started) / 1000)} s)`);
console.log(failed() ? `${failed()} FAIL` : 'ALL PASS');
process.exit(failed() ? 1 : 0);
