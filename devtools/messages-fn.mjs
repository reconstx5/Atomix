// The empty and error states of screens/04-messages.md (rows M01–M17; check S04-01), on made-up data: each screen is
// opened with its answer empty, and shows the row's title, text and action (the action is there and does its job, and a
// remote's arrows reach it); then with its request answered 500 and with no answer at all, when it must not claim to be
// empty. Prints PASS/FAIL lines and ALL PASS; exit 1 on a FAIL.
//   BASE=http://localhost:8840 node devtools/messages-fn.mjs [m01 … m17]
// THEMES=midnight narrows the themes (default midnight,orbit). SHOTS=<dir> saves one picture per row (<dir>/m01.png …),
// taken in the first theme. Data: settings-fixtures.mjs, item-fixtures.mjs, live-fixtures.mjs, and the answers made up
// here for add-ons. The downloads of M14 are put in the browser's own store. PATCH /api/me is the only write that
// reaches the server; the prefs it changes are put back at the end.
// A new row is one entry in CASES (see "A row" below).
import fs from 'node:fs';
import path from 'node:path';
import { BASE, guardBase, routeSettings, FIXED_NOW } from './settings-fixtures.mjs';
guardBase(); // before lib.mjs: it falls back to the live server's address when BASE is empty
const { open, check, failed } = await import('./lib.mjs');
const { routeItems } = await import('./item-fixtures.mjs');
const { routeLive, T_LIVE } = await import('./live-fixtures.mjs');

const THEMES = (process.env.THEMES || 'midnight,orbit').split(',');
const SHOTS = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null;
const PREFS = ['theme', 'reduceMotion'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

// ---------------- helpers for the rows ----------------
const main = (page) => page.locator('main');
const dialog = (page) => page.locator('dialog[open]');
const shown = (loc, timeout = 5000) => loc.first().waitFor({ state: 'visible', timeout }).then(() => true, () => false);
const isFocused = (loc) => loc.first().evaluate((el) => el === document.activeElement, null, { timeout: 800 }).catch(() => false);
const hashNow = (page) => page.evaluate(() => location.hash);
const until = (page, fn, arg, timeout = 5000) => page.waitForFunction(fn, arg, { timeout, polling: 50 }).then(() => true, () => false);
const toastSays = (page, text) => until(page, (t) => window.__toasts.some((x) => x.text === t), text);
/** The remote: from where the page starts, arrows reach `loc`. */
async function arrowsReach(page, loc) {
  for (const key of [...Array(14).fill('ArrowDown'), 'ArrowLeft', 'ArrowLeft', 'ArrowRight', 'ArrowDown']) {
    if (await isFocused(loc)) return true;
    await page.keyboard.press(key);
    await sleep(120);
  }
  return isFocused(loc);
}
/** Answer the made-up title `id` with `change(data)` applied to its fixture. */
async function item(page, id, change) {
  await routeItems(page);
  const file = new URL(`./fixtures/items/${id}.json`, import.meta.url);
  await page.route(new RegExp(`/api/items/${id}(\\?|$)`), (route) => {
    const d = JSON.parse(fs.readFileSync(file, 'utf8'));
    return json(route, change(d) || d);
  });
}
/** A made-up add-on source (no fixture has one): every folder and search is empty, its top level has one folder. */
async function addons(page) {
  await page.route(/\/api\/sources\/made-up\/films\/browse/, (route) => {
    const u = new URL(route.request().url());
    const at = u.searchParams.get('path') || '';
    const q = u.searchParams.get('q') || '';
    const items = at || q ? [] : [{ kind: 'folder', id: 'shelf', title: 'Shelf', path: 'shelf' }];
    return json(route, { title: q ? `Search: ${q}` : at ? 'Shelf' : 'Old films', source: { name: 'Old films', searchable: true }, items, next: null });
  });
}
const ADDON = '#/addons/made-up/films';
/** Put a failed download in this browser's own store for the signed-in profile, then read the page again. */
async function failedDownload(page, entry) {
  await page.evaluate(async (e) => {
    const { openStore } = await import('/js/offline/store.js');
    const { state } = await import('/js/app.js');
    await (await openStore()).put({ profileId: state.profile.id, itemId: 900001, jobId: 1, title: 'The Lighthouse Keeper', kind: 'movie', quality: '720', size: 0, bytes: 0, status: 'failed', progress: 0, ...e });
  }, entry);
}

/**
 * A row:
 *   hash, routes(page)  the page to open and the answers it gets
 *   go(page)            what a person does to see the state (a dialog, a press); none for a state the page opens on
 *   at(page)            where the state is (main by default)
 *   title, text         what it says; `toast`: the two as one toast instead
 *   old                 words that must be gone
 *   action(page)        its control (a locator), and act(page, ok, control) what pressing it does
 *   noAction            its state offers nothing to press (the row's "–")
 *   reach               the arrows reach the action
 *   calm(page)          the control that must not have taken the page's first focus (the action, where the page has others)
 *   fail: { path, method, says, keeps(page) }  the request whose 500 or missing answer must not be shown as the
 *                       empty state; what the page says then (exact), what stays on it
 *   reset(page)         put the made-up data back before a second visit
 *   themes, person
 */
const CASES = {
  m01: {
    hash: '#/settings/plugins',
    routes: (page) => routeSettings(page, { noPlugins: true }),
    title: 'No plugins installed',
    text: 'Plugins add sources such as IPTV playlists and connected servers.',
    old: ['No plugins found'],
    noAction: true,
    fail: { path: /\/api\/admin\/plugins$/, says: "Couldn't load the plugins" },
  },
  m02: {
    hash: '#/item/900015',
    routes: (page) => routeItems(page),
    title: 'No episodes yet',
    text: "Atomix hasn't found episode files for this show. Check the show's folder, then scan the library.",
    old: ['No episodes found'],
    noAction: true,
    fail: { path: /\/api\/items\/900016(\?|$)/, says: "Couldn't load this page" },
  },
  m03: {
    hash: '#/item/900031',
    routes: (page) => item(page, 900031, (d) => ({ ...d, albums: [], tracks: [] })),
    title: 'No albums yet',
    text: "Atomix hasn't found music files for this artist.",
    old: ['No albums found'],
    noAction: true,
    fail: { path: /\/api\/items\/900031(\?|$)/, says: "Couldn't load this page" },
  },
  m04: {
    hash: `${ADDON}?q=harbour%20lights`,
    routes: addons,
    title: 'No add-ons match “harbour lights”',
    text: 'Try fewer or different words.',
    old: ['Nothing here', 'No results'],
    action: (page) => page.getByRole('button', { name: 'Clear search', exact: true }),
    reach: true,
    calm: true,
    async act(page, ok, control) {
      await control.click();
      const field = page.getByRole('searchbox', { name: 'Search Old films' });
      ok('Clear search takes the search out of the address', await until(page, (h) => location.hash === h, ADDON), await hashNow(page));
      ok('the page without the search is drawn', await shown(main(page).getByText('Shelf', { exact: true })));
      ok('"No add-ons match" is gone', (await main(page).getByText(/No add-ons match/).count()) === 0);
      ok('the search field is empty', (await field.inputValue()) === '', await field.inputValue());
      ok('the search field has the focus', await until(page, () => document.activeElement?.getAttribute('aria-label') === 'Search Old films'));
      ok('the history entry was replaced (Back does not bring the search back)', await (async () => {
        await page.goBack();
        await sleep(600);
        return !(await hashNow(page)).includes('q=');
      })(), await hashNow(page));
    },
    fail: { path: /\/api\/sources\//, says: "Couldn't load this page" },
  },
  m05: {
    hash: `${ADDON}?path=shelf`,
    from: ADDON,
    routes: addons,
    title: 'This folder is empty',
    text: 'The add-on has nothing in it yet.',
    old: ['Nothing here', 'This folder is empty.'],
    action: (page) => main(page).getByRole('button', { name: 'Back', exact: true }),
    reach: true,
    calm: true,
    async act(page, ok, control) {
      await control.click();
      ok('Back goes back to where the person came from', await until(page, (h) => location.hash === h, ADDON), await hashNow(page));
      ok('and that page is drawn', await shown(main(page).getByText('Shelf', { exact: true })));
    },
    fail: { path: /\/api\/sources\//, says: "Couldn't load this page" },
  },
  m06: {
    hash: '#/settings/libraries',
    routes: (page) => routeSettings(page),
    go: (page) => main(page).getByRole('button', { name: 'Add library', exact: true }).click(),
    at: dialog,
    title: 'No folders yet',
    text: 'Add the folders this library reads from.',
    old: ['No folders yet.'],
    action: (page) => dialog(page).getByRole('button', { name: 'Add a folder', exact: true }),
    async act(page, ok, control) {
      await dialog(page).getByRole('textbox', { name: 'Folder path' }).fill('D:\\Made up');
      await control.click();
      ok('Add a folder puts the typed folder in the list', await shown(dialog(page).getByText('D:\\Made up', { exact: true })));
      ok('the empty line goes', !(await dialog(page).getByText('No folders yet', { exact: true }).count()));
      // The save failing: the dialog stays, with the folder still in it, and says so.
      await dialog(page).getByRole('textbox', { name: 'Name' }).fill('Made up');
      for (const [what, answer] of FAILURES) {
        const off = await override(page, /\/api\/libraries$/, 'POST', answer);
        await dialog(page).getByRole('button', { name: 'Add and scan', exact: true }).click();
        ok(`${what}: the dialog says what went wrong`, await until(page, () => document.querySelector('dialog[open] .form-error')?.textContent.trim()), (await dialog(page).innerText()).replace(/\s+/g, ' ').slice(0, 160));
        ok(`${what}: the folder is still listed, and the empty line is not back`, (await dialog(page).getByText('D:\\Made up', { exact: true }).count()) === 1 && !(await dialog(page).getByText('No folders yet', { exact: true }).count()));
        await off();
      }
    },
  },
  m07: {
    hash: '#/settings/profile/apps',
    routes: (page) => routeSettings(page, { alt: true }),
    at: (page) => page.locator('main .music-apps'),
    title: 'No app passwords yet',
    text: 'Make one for each music app, such as Infuse or Symfonium, so it never sees your own password.',
    old: ['No app passwords yet.'],
    action: (page) => page.locator('main .music-apps').getByRole('button', { name: 'Add an app password', exact: true }),
    async act(page, ok, control) {
      await control.click();
      ok('Add an app password makes one (it is shown once)', await shown(page.locator('main .app-secret')));
    },
    fail: { path: /\/api\/me\/app-passwords$/, keeps: (page) => page.locator('main .music-apps .app-list > li.muted:not(.app-none)') }, // the list's own failure line
  },
  m08: {
    hash: '#/live/recordings',
    live: true,
    routes: (page) => routeLive(page, { recordings: 'empty' }),
    at: (page) => page.locator('main .rec-done'),
    title: 'No recordings yet',
    text: 'Record a programme from the guide and it appears here.',
    old: ['No recordings yet.'],
    action: (page) => page.locator('main .rec-done').getByRole('link', { name: 'Open the guide', exact: true }),
    reach: true,
    calm: true,
    async act(page, ok, control) {
      await control.click();
      ok('Open the guide opens it', await until(page, () => location.hash.startsWith('#/live/guide')), await hashNow(page));
      ok('and the guide is drawn', await shown(page.locator('main .guide-row'), 8000));
    },
    fail: { path: /\/api\/live\/recordings$/, says: "Couldn't load the recordings" },
  },
  m09: {
    hash: '#/live/recordings',
    live: true,
    routes: (page) => routeLive(page, { recordings: 'empty' }),
    at: (page) => page.locator('main .rec-failed'),
    title: 'No failed recordings',
    text: "Recordings that couldn't finish appear here.",
    old: ['Nothing failed'],
    noAction: true,
    fail: { path: /\/api\/live\/recordings$/, says: "Couldn't load the recordings" },
  },
  m10: {
    hash: '#/settings/libraries',
    routes: (page) => routeSettings(page, { answer: { '/api/collections?all=1': [] } }),
    at: (page) => page.locator('main .collections-panel'),
    title: 'No collections yet',
    text: 'Collections group titles across a library, by hand or from TMDB.',
    old: [],
    action: (page) => page.locator('main .collections-panel').getByRole('button', { name: 'Add a collection', exact: true }),
    async act(page, ok, control) {
      await control.click();
      ok('Add a collection opens its dialog', await shown(dialog(page)));
    },
    fail: { path: /\/api\/collections(\?|$)/, says: "Couldn't load your libraries" },
  },
  m11: {
    hash: '#/settings/libraries',
    routes: async (page) => {
      await routeSettings(page);
      await page.route(/\/api\/admin\/libraries\/\d+\/remove-missing$/, (route) => json(route, { count: 0 }));
    },
    async go(page) {
      await main(page).getByRole('button', { name: 'More options for Films', exact: true }).click();
      await dialog(page).getByRole('button', { name: 'Remove missing titles', exact: true }).click();
    },
    toast: 'Nothing missing. Every title in this library still has its file.',
    old: ['No missing titles'],
    fail: { path: /\/remove-missing$/, method: 'POST' },
  },
  m12: {
    hash: '#/item/900003',
    routes: (page) => routeItems(page),
    at: (page) => page.locator('main .detail-header'),
    title: 'No description yet',
    old: ['No description yet.'],
    fail: { path: /\/api\/items\/900003(\?|$)/, says: "Couldn't load this page" },
  },
  m13: {
    hash: '#/item/900041',
    async routes(page) {
      await item(page, 900041, (d) => ({ ...d, episodes: [1, 2].map((n) => ({ ...d.item, id: 900090 + n, kind: 'podcast_episode', title: `Forecast ${n}`, publishedAt: 1794848673750 + n, duration: 1800, downloaded: true, progress: { position: 1800, duration: 1800, watched: n === 1 || Boolean(page.__played), updatedAt: 1 } })) }));
      await page.route(/\/api\/items\/900092\/watched$/, (route) => {
        page.__played = true;
        return json(route, { ok: true });
      });
    },
    // One of the two is still to play: mark it played, as a person would, and the Unplayed filter has nothing left.
    reset: (page) => { page.__played = false; },
    go: (page) => main(page).getByRole('button', { name: 'Mark played: Forecast 2', exact: true }).click(),
    title: 'Nothing left to play',
    text: "You've played every episode in this view.",
    old: ['Nothing left to play.'],
    action: (page) => main(page).getByRole('button', { name: 'Show played episodes', exact: true }),
    reach: true,
    async act(page, ok, control) {
      await control.click();
      ok('Show played episodes lists them', await shown(main(page).getByText('Forecast 2', { exact: true })));
      ok('with the All filter on', (await main(page).getByRole('button', { name: 'All', exact: true }).getAttribute('aria-pressed')) === 'true');
      ok('and the focus on it', await isFocused(main(page).getByRole('button', { name: 'All', exact: true })));
    },
    fail: { path: /\/api\/items\/900092\/watched$/, method: 'POST', keeps: (page) => main(page).getByText('Forecast 2', { exact: true }) },
  },
  m14: {
    hash: '#/downloads',
    routes: async (page) => {
      await routeItems(page);
      await page.route(/\/api\/downloads(\/.*)?(\?.*)?$/, (route) => (route.request().method() === 'POST' ? json(route, { items: [{ itemId: 900001, jobId: 2, title: 'The Lighthouse Keeper', kind: 'movie', format: 'mp4', size: 0, progress: 0 }], skipped: 0 }) : json(route, [{ id: 2, status: 'preparing', progress: 0 }])));
    },
    async go(page) {
      await failedDownload(page, { error: "Couldn't download" }); // the reason older versions kept: not a reason
      await reopen(page, '#/downloads');
    },
    title: "Couldn't download The Lighthouse Keeper",
    text: 'The connection dropped or the device is full. Trying again is safe.',
    old: ["— Couldn't download"],
    action: (page) => main(page).getByRole('button', { name: 'Try again: The Lighthouse Keeper', exact: true }),
    reach: true,
    async act(page, ok, control, { theme }) {
      ok('the button says Try again', (await control.innerText()).trim() === 'Try again', await control.innerText());
      // A download that failed for a known reason says it.
      await failedDownload(page, { error: "Downloads aren't switched on for this account." });
      await reopen(page, '#/downloads');
      ok('a reason trying again cannot get past promises nothing', await shown(main(page).getByText("Downloads aren't switched on for this account.", { exact: true })));
      await failedDownload(page, { error: 'This device is out of space for downloads' });
      await reopen(page, '#/downloads');
      ok('a kept reason is the text', await shown(main(page).getByText('This device is out of space for downloads. Trying again is safe.', { exact: true })));
      if (theme === 'orbit') {
        await reopen(page, '#/item/900001');
        const b = page.locator('main .download-btn');
        ok("Orbit's button on the title keeps its short words", (await b.innerText()).trim() === "Couldn't download", await b.innerText().catch(() => ''));
        ok('and says the rest by name', (await b.getAttribute('aria-label')) === "Couldn't download The Lighthouse Keeper. This device is out of space for downloads. Trying again is safe. Try again", await b.getAttribute('aria-label').catch(() => ''));
        await reopen(page, '#/downloads');
      }
      await control.click();
      ok('Try again asks the quality, as the title page does', await shown(dialog(page).getByText('Download The Lighthouse Keeper', { exact: true })));
      await page.keyboard.press('Escape');
      await sleep(600);
      ok('closing the question keeps the failed download', await shown(control));
      // 500, no answer, and the server skipping the title: no stale failed download stays, and it says what happened.
      const rowGone = () => until(page, () => !document.querySelector('.dl-row'));
      for (const [what, answer, says] of [...FAILURES.map(([w, a, why]) => [w, a, `Couldn't download The Lighthouse Keeper. ${why}`]), ['skipped', (route) => json(route, { items: [], skipped: 1 }), 'Already downloaded (1 not available)']]) {
        await failedDownload(page, { error: null });
        await reopen(page, '#/downloads');
        const off = await override(page, /\/api\/downloads$/, 'POST', answer);
        await control.click();
        await dialog(page).getByRole('button', { name: /^720p/ }).click();
        ok(`${what}: no stale failed download stays`, await rowGone());
        ok(`${what}: it says "${says}"`, await toastSays(page, says), JSON.stringify(await page.evaluate(() => window.__toasts)));
        ok(`${what}: the focus is on the heading`, await until(page, () => document.activeElement?.matches('.downloads-view h1')), await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 120)));
        await off();
      }
      await failedDownload(page, { error: null });
      await reopen(page, '#/downloads');
      const sent = page.waitForRequest((r) => r.method() === 'POST' && /\/api\/downloads$/.test(r.url()), { timeout: 5000 }).catch(() => null);
      await control.click();
      await dialog(page).getByRole('button', { name: /^720p/ }).click();
      const r = await sent;
      ok('Try again asks the server for it again', JSON.stringify(r?.postDataJSON()?.itemIds) === '[900001]', JSON.stringify(r?.postDataJSON() ?? null));
      ok('the row starts over', await until(page, () => document.querySelector('.dl-row')?.dataset.status && document.querySelector('.dl-row').dataset.status !== 'failed'));
      ok('the focus is on its Pause button', await until(page, () => document.activeElement?.dataset.key === 'pause:900001'), await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 120)));
    },
  },
  m15: {
    // A live source's Refresh now failing (settings-plugins.js LiveSource): the toast names the source, then the why, then "Trying again is safe."
    hash: '#/settings/plugins',
    routes: async (page) => {
      await routeSettings(page);
      await page.route(/\/api\/live\/sources\/[^/]+\/refresh$/, (route) => json(route, { ok: false, error: "The playlist couldn't be read" }));
    },
    go: (page) => main(page).getByRole('button', { name: 'Refresh now', exact: true }).first().click(),
    toast: "Couldn't refresh Attic TV. The playlist couldn't be read. Trying again is safe.",
    old: [],
    fail: { path: /\/api\/live\/sources\/[^/]+\/refresh$/, method: 'POST', toasts: (why) => `Couldn't refresh Attic TV. ${why} Trying again is safe.` },
  },
  m16: {
    hash: '#/settings/dashboard',
    routes: (page) => routeSettings(page),
    go: (page) => main(page).locator('section').filter({ has: page.getByRole('heading', { name: 'Background tasks', exact: true }) }).getByRole('button', { name: 'Try again', exact: true }).click(),
    toast: 'Trying again', // not the table's words: those are about a lost connection, this answers a press on Try again
    old: ['Lost touch with the server'],
    toastType: 'info',
    fail: { path: /\/api\/admin\/tasks\/retry$/, method: 'POST' },
  },
  // M17: a block that failed to load says "Couldn't load <thing>" and why, with Try again where it can work. One representative per kind of
  // place, each opened with its request answered 500 and with no answer, then Try again with the answer back. A line (a dialog's list, the
  // sign-in) says "Couldn't <what was tried>. <why>" and has no button. Each place gets a page of its own (its own fixtures).
  m17: {
    hash: '#/',
    routes: () => {},
    async custom(page, ok) {
      const NO_ANSWER = "The server didn't answer. Check that Atomix is still running, then try again.";
      const WHY = { '500': 'The database is busy. Trying again is safe.', 'no answer': NO_ANSWER };
      const LINE = { '500': 'The database is busy.', 'no answer': "The server didn't answer." };
      const context = page.context();
      const fresh = async (routes, now) => {
        const p = await context.newPage();
        p.setDefaultTimeout(8000);
        await p.clock.setFixedTime(now);
        await routes(p);
        return p;
      };
      const BLOCKS = [
        { kind: 'a main page load', routes: routeItems, hash: '#/lists', path: /\/api\/lists$/, title: "Couldn't load this page", back: (p) => main(p).getByRole('heading', { level: 1 }).first() },
        { kind: 'a Settings tab', routes: routeSettings, hash: '#/settings/plugins', path: /\/api\/admin\/plugins$/, title: "Couldn't load the plugins", back: (p) => main(p).getByText(/Plugins live in the plugins folder/) },
        { kind: 'a card', focus: true, routes: routeSettings, hash: '#/settings/profile/stats', path: /\/api\/me\/stats/, title: "Couldn't load your stats", at: (p) => p.locator('main .stats-card'), back: (p) => p.locator('main .stats-card [role=radiogroup]') },
        { kind: 'a title page', routes: routeItems, hash: '#/item/900003', path: /\/api\/items\/900003(\?|$)/, title: "Couldn't load this page", back: (p) => main(p).getByRole('heading', { level: 1 }).first() },
        { kind: 'recordings', focus: true, routes: routeLive, live: true, hash: '#/live/recordings', path: /\/api\/live\/recordings$/, title: "Couldn't load the recordings", back: (p) => main(p).getByRole('heading', { name: 'Recordings', exact: true }) },
        { kind: 'search', focus: true, routes: routeItems, hash: '#/search?q=harbour', path: /\/api\/search(\?|$)/, title: "Couldn't load your results", back: (p) => p.locator('main .search-results') },
      ];
      for (const b of BLOCKS) {
        const p = await fresh(b.routes, b.live ? T_LIVE : FIXED_NOW);
        for (const [what, answer] of FAILURES) {
          const name = `${b.kind} (${what})`;
          let hits = 0;
          const off = await override(p, b.path, 'GET', (route) => (hits++, answer(route)));
          await reopen(p, b.hash);
          const at = (b.at || main)(p);
          const body = async () => (await at.innerText().catch(() => '')).replace(/\s+/g, ' ');
          ok(`${name}: title "${b.title}"`, await shown(at.getByText(b.title, { exact: true })), (await body()).slice(0, 200));
          ok(`${name}: text "${WHY[what]}"`, await shown(at.getByText(WHY[what], { exact: true }), 1500));
          ok(`${name}: neither "Failed to fetch" nor "Something went wrong" is shown`, !/Failed to fetch|Something went wrong/.test(await body()));
          const again = at.getByRole('button', { name: 'Try again', exact: true });
          ok(`${name}: it has Try again`, await shown(again, 1500));
          if (SHOTS && what === 'no answer') await p.screenshot({ path: path.join(SHOTS, `m17-${b.kind.replace(/ /g, '-')}.png`) }); // the last theme's
          const before = hits;
          await off(); // the answer is back
          await again.click().catch(() => {});
          ok(`${name}: Try again reads it again and the page is back`, (await shown(b.back(p), 6000)) && (await at.getByText(b.title, { exact: true }).count()) === 0, (await body()).slice(0, 160));
          if (b.focus) ok(`${name}: after Try again the focus is on the new content, not the page`, await until(p, () => document.activeElement && document.activeElement !== document.body && Boolean(document.activeElement.closest('main')), null, 2000), await p.evaluate(() => document.activeElement?.outerHTML.slice(0, 120)));
          ok(`${name}: the request had been made and failed`, before > 0);
        }
        await p.close();
      }
      // A dialog's list: one line, no button (the folder browser of Add library).
      for (const [what, answer] of FAILURES) {
        const name = `a dialog's list (${what})`;
        const p = await fresh(routeSettings, FIXED_NOW);
        await reopen(p, '#/settings/libraries');
        await main(p).getByRole('button', { name: 'Add library', exact: true }).click();
        const off = await override(p, /\/api\/admin\/fs(\?|$)/, 'GET', answer);
        await p.locator('dialog[open]').getByRole('button', { name: 'Browse…', exact: true }).click();
        const line = `Couldn't open that folder. ${LINE[what]}`;
        const top = p.locator('dialog[open]').last();
        ok(`${name}: says "${line}"`, await shown(top.getByText(line, { exact: true }), 3000), (await top.innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200));
        ok(`${name}: no Try again button`, (await top.getByRole('button', { name: 'Try again', exact: true }).count()) === 0);
        await off();
        await p.close();
      }
      // Sign-in: one line under the fields.
      for (const [what, answer] of FAILURES) {
        const name = `sign-in (${what})`;
        const p = await fresh(routeSettings, FIXED_NOW);
        await context.clearCookies();
        await reopen(p, '#/');
        const line = `Couldn't sign in. ${LINE[what]}`;
        const off = await override(p, /\/api\/auth\/login$/, 'POST', answer);
        await p.getByRole('textbox', { name: 'Username' }).fill('dallas');
        await p.locator('input[type=password]').fill('wrong');
        await p.getByRole('button', { name: 'Sign in', exact: true }).click();
        ok(`${name}: says "${line}"`, await shown(p.getByText(line, { exact: true }), 3000), (await p.locator('.auth-card').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200));
        ok(`${name}: no Try again button`, (await p.getByRole('button', { name: 'Try again', exact: true }).count()) === 0);
        await off();
        await p.close();
      }
    },
  },
};
const LEGS = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(CASES);
const unknown = LEGS.filter((l) => !CASES[l]);
if (unknown.length) {
  console.log(`Unknown row ${unknown.join(', ')}. Rows: ${Object.keys(CASES).join(' ')}`);
  process.exit(2);
}
/** The two ways a request can fail here. */
const FAILURES = [
  ['500', (route) => json(route, { error: 'The database is busy.' }, 500), 'The database is busy.'],
  ['no answer', (route) => route.abort('failed'), "The server didn't answer."], // not the browser's "Failed to fetch"
];
/** Answer `method` requests to `re` with `fn` until the returned function is called. */
async function override(page, re, method, fn) {
  const handler = (route) => (route.request().method() === method ? fn(route) : route.fallback());
  await page.route(re, handler);
  return () => page.unroute(re, handler);
}

/** In every page: "Who's watching?" is answered, and each toast is noted with its type. */
function instrument({ gate }) {
  try {
    sessionStorage.setItem('atomix-gate', JSON.stringify(gate));
  } catch {}
  window.__toasts = [];
  new MutationObserver((list) => {
    for (const m of list) for (const n of m.addedNodes) if (n.nodeType === 1) for (const t of [n, ...n.querySelectorAll('.toast')]) if (t.classList.contains('toast')) window.__toasts.push({ text: t.textContent.trim(), cls: t.className });
  }).observe(document, { childList: true, subtree: true });
}
async function settle(page) {
  await page.keyboard.press('Escape').catch(() => {}); // end the splash
  await page.waitForFunction(() => !document.querySelector('#splash:not([hidden])') || getComputedStyle(document.querySelector('#splash')).opacity === '0', null, { timeout: 8000 }).catch(() => {});
  await page.waitForFunction(() => { const c = document.querySelector('main')?.firstElementChild; return c && c.getAttribute('role') !== 'status'; }, null, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(700);
}
/** Open the app fresh at `hash`. */
async function reopen(page, hash) {
  await page.goto('about:blank');
  await page.goto(`${BASE}/${hash}`);
  await settle(page);
}
/** Open the row's page the way a remote would: Home (or `from`), an arrow key, then the address. */
async function arrive(page, c) {
  await reopen(page, c.from || '#/');
  await page.keyboard.press('ArrowDown');
  await page.evaluate((h) => { location.hash = h; }, c.hash.replace(/^#/, ''));
  await page.waitForTimeout(300);
  await settle(page);
}

// The profile's prefs as they were before the first row (`open` sets the theme), put back after the last.
const login = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'dallas', password: 'atomix-dev-1' }) }); // the dev data's own sign-in (as in lib.mjs)
const cookie = login.headers.getSetCookie().map((x) => x.split(';')[0]).join('; ');
const api = (method, p, body) => fetch(`${BASE}${p}`, { method, headers: { 'content-type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined });
const mine = await (await api('GET', '/api/me')).json();
if (!mine.profile?.prefs) {
  console.log('Could not read the profile to put back afterwards; nothing was run.');
  process.exit(2);
}
const saved = Object.fromEntries(PREFS.map((k) => [k, mine.profile?.prefs?.[k] ?? null]));

try {
  for (const id of LEGS) {
    const c = CASES[id];
    for (const theme of c.themes || THEMES) {
      const ok = (name, pass, detail) => check(`${id} [${theme}]: ${name}`, pass, detail);
      let s;
      try {
        s = await open({ width: 1366, height: 900, theme, serviceWorkers: 'block', reducedMotion: 'reduce' });
        const { page, context } = s;
        page.setDefaultTimeout(8000);
        await context.request.patch(`${BASE}/api/me`, { data: { prefs: { reduceMotion: true } } });
        const status = await (await context.request.get(`${BASE}/api/status`)).json();
        const now = c.live ? T_LIVE : FIXED_NOW;
        await context.addInitScript(instrument, { gate: { profileId: status.profile.id, lastActive: now } });
        await page.clock.setFixedTime(now);
        await c.routes(page);
        if (c.custom) {
          await c.custom(page, ok);
          const errs = s.errors.filter((e) => !/Failed to load resource/.test(e));
          ok('no console errors', !errs.length, errs.slice(0, 3).join(' | '));
          await s.browser.close();
          s = null;
          continue;
        }
        await arrive(page, c);
        const at = (c.at || main)(page);
        if (c.action && c.calm) ok('the page still starts on its own first control', !(await isFocused(c.action(page))));
        if (c.go) await c.go(page);
        if (c.toast) {
          ok(`the toast says "${c.toast}"`, await toastSays(page, c.toast), JSON.stringify(await page.evaluate(() => window.__toasts)));
          if (c.toastType) ok(`it is a toast of type ${c.toastType}`, await page.evaluate(([t, k]) => window.__toasts.some((x) => x.text === t && x.cls.includes(k) && !/success|error/.test(x.cls)), [c.toast, c.toastType]), JSON.stringify(await page.evaluate(() => window.__toasts)));
        } else {
          ok(`title "${c.title}"`, await shown(at.getByText(c.title, { exact: true })), (await at.innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200));
          if (c.text) ok(`text "${c.text}"`, await shown(at.getByText(c.text, { exact: true }), 1500));
        }
        const all = `${await at.innerText().catch(() => '')}\n${(await page.evaluate(() => window.__toasts.map((t) => t.text))).join('\n')}`.split('\n').map((l) => l.trim());
        // A word the row retired is gone (a whole line, for one that is the new title with a full stop).
        for (const o of c.old) ok(`no longer "${o}"`, !all.some((l) => (o.endsWith('.') ? l === o : l.includes(o))));
        if (c.noAction) {
          const note = at.locator('.empty-note, .empty-state').filter({ hasText: c.title });
          ok('no action', (await note.count()) === 1 && (await note.locator('button, a').count()) === 0, String(await note.count()));
        }
        if (SHOTS && theme === (c.themes || THEMES)[0]) {
          fs.mkdirSync(SHOTS, { recursive: true });
          if (c.title) await at.getByText(c.title, { exact: true }).first().scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
          await page.waitForTimeout(400);
          await page.screenshot({ path: path.join(SHOTS, `${id}.png`) });
        }
        if (c.action) {
          const control = c.action(page);
          ok('its action is there', await shown(control));
          if (c.reach && (await control.count())) ok('arrows reach it', await arrowsReach(page, control), await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 160)));
          await c.act(page, ok, control, { theme });
        }
        const before = s.errors.length; // the failures below are made on purpose
        if (c.fail) {
          for (const [what, answer, why] of FAILURES) {
            let hits = 0;
            const off = await override(page, c.fail.path, c.fail.method || 'GET', (route) => (hits++, answer(route)));
            c.reset?.(page);
            await arrive(page, c);
            if (c.go && c.fail.method) await c.go(page);
            await page.waitForTimeout(600);
            const said = c.toast ? await page.evaluate((t) => window.__toasts.some((x) => x.text === t), c.toast) : await main(page).getByText(c.title, { exact: true }).count();
            ok(`${what}: the request was made and failed`, hits > 0);
            ok(`${what}: it doesn't say "${c.toast || c.title}"`, !said);
            if (c.fail.toasts) ok(`${what}: the toast says "${c.fail.toasts(why)}"`, await toastSays(page, c.fail.toasts(why)), JSON.stringify(await page.evaluate(() => window.__toasts)));
            if (c.fail.says) ok(`${what}: it says "${c.fail.says}"`, await shown(main(page).getByText(c.fail.says, { exact: true })), (await main(page).innerText()).replace(/\s+/g, ' ').slice(0, 200));
            if (c.fail.keeps) ok(`${what}: what was there stays`, await shown(c.fail.keeps(page)));
            await off();
          }
        }
        const errs = s.errors.slice(0, before).filter((e) => !/Failed to load resource/.test(e));
        ok('no console errors', !errs.length, errs.slice(0, 3).join(' | '));
      } catch (e) {
        ok('ran to the end', false, String(e.stack || e).split('\n').slice(0, 3).join(' | '));
      }
      if (s) await s.browser.close();
    }
  }
} finally {
  const r = await api('PATCH', '/api/me', { prefs: saved }).catch((e) => ({ ok: false, status: String(e) }));
  check("the profile's prefs are put back", r.ok, String(r.status));
}

console.log(failed() ? `${failed()} FAIL` : 'ALL PASS');
process.exit(failed() ? 1 : 0);
