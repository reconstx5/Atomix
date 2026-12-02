// Page draws the person has already left: the address moved on while the page was loading. Such a draw is dropped, so
// it must not mount, rewrite the address, name the window or put its page back.
// Run with Playwright's chromium and a dev server (its own data, never :8787):
//   BASE=http://localhost:8800 node devtools/route-drop.mjs [mount address swap late]
// THEMES=midnight narrows. Every order is made certain: answers and the view transition's callback are held until the
// next page is up, so nothing here depends on timing. The titles come from item-fixtures.mjs; nothing made up reaches
// the server.
import { open, check, failed } from './lib.mjs';
import { BASE, guardBase } from './settings-fixtures.mjs';
import { routeItems } from './item-fixtures.mjs';

guardBase();
const LEGS = process.argv.slice(2).length ? process.argv.slice(2) : ['mount', 'address', 'swap', 'late'];
const THEMES = (process.env.THEMES || 'midnight,orbit').split(',');
const FILM = 900001;
const SHOW = 900010;
const J = JSON.stringify;

/** In every page: what is mounted into a page (a .view) and at which address; view-transition callbacks held on request. */
function instrument(gateId) {
  sessionStorage.setItem('atomix-gate', JSON.stringify({ profileId: gateId, lastActive: Date.now() }));
  window.__mounts = [];
  const insert = Node.prototype.insertBefore;
  Node.prototype.insertBefore = function (node, ref) {
    if (this.classList?.contains('view')) window.__mounts.push({ at: location.hash, text: node.textContent.slice(0, 60) });
    return insert.call(this, node, ref);
  };
  window.__vt = { hold: false, held: [] };
  const start = document.startViewTransition;
  if (start) {
    document.startViewTransition = function (cb) {
      if (!window.__vt.hold) return start.call(document, cb);
      return start.call(document, () => new Promise((resolve) => window.__vt.held.push(() => resolve(cb()))));
    };
  }
}

/** A signed-in page on Search; hold(url, json) keeps a request's answer back until its release(). */
async function start(theme) {
  const s = await open({ width: 1366, height: 900, theme, serviceWorkers: 'block' });
  const { page, context } = s;
  const status = await (await context.request.get(`${BASE}/api/status`)).json();
  await context.addInitScript(instrument, status.profile.id);
  await routeItems(page);
  const hold = async (url, json) => {
    let release, asked;
    const gate = new Promise((r) => (release = r));
    const arrived = new Promise((r) => (asked = r));
    await page.route(url, async (route) => {
      asked();
      await gate;
      return json ? route.fulfill({ json }) : route.fallback();
    });
    return { arrived, release };
  };
  await page.goto(`${BASE}/#/search`);
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForFunction(() => !document.querySelector('#splash:not([hidden])') && document.querySelector('main .view'), null, { timeout: 15000 });
  await page.waitForTimeout(600);
  const move = (hash) => page.evaluate((h) => { location.hash = h; }, hash);
  const state = () => page.evaluate(() => {
    const views = document.querySelectorAll('main .view');
    return { hash: location.hash, h1: views[0]?.querySelector('h1')?.textContent ?? null, title: document.title, art: [...document.querySelectorAll('.backdrop img')].map((i) => i.getAttribute('src') || '').join(' '), views: views.length, empty: !views[0]?.childNodes.length };
  });
  return { ...s, hold, move, state };
}

/** The page for `hash` is up, with no screen change running. */
async function arrive(s, hash) {
  await s.page.waitForFunction((h) => location.hash.startsWith(h) && document.querySelector('main .view h1') && !document.documentElement.matches('.vt, .vt-hold') && !document.querySelector('main [inert]'), hash, { timeout: 10000 });
  await s.page.waitForTimeout(250);
}

async function leg(name, theme, fn) {
  if (!LEGS.includes(name)) return;
  const s = await start(theme);
  const ok = (what, pass, detail) => check(`${name} ${theme}: ${what}`, pass, detail);
  try {
    await fn(s, ok);
  } catch (err) {
    ok('the leg ran to its end', false, String(err).slice(0, 300));
  } finally {
    await s.browser.close();
  }
}

for (const theme of THEMES) {
  // ---------------- mount: a Screen whose draw was dropped while it loaded is not mounted (its effects would run) ----------------
  await leg('mount', theme, async (s, ok) => {
    const { page, hold, move, state } = s;
    const libs = await (await s.context.request.get(`${BASE}/api/libraries`)).json();
    const lib = (libs.libraries || libs)[0].id;
    for (const [what, hash, url] of [['a title', `#/item/${FILM}`, new RegExp(`/api/items/${FILM}(\\?|$)`)], ['a library', `#/library/${lib}`, new RegExp(`/api/libraries/${lib}/`)]]) {
      await move(hash); // once before: its modules are there, so the draw waits for its data alone
      await arrive(s, hash);
      await move('#/search');
      await arrive(s, '#/search');
      const held = await hold(url);
      await move(hash);
      await Promise.race([held.arrived, page.waitForTimeout(6000).then(() => { throw new Error(`${hash} asked for nothing`); })]);
      await move('#/lists');
      await arrive(s, '#/lists');
      const before = await state();
      await page.evaluate(() => { window.__mounts.length = 0; });
      held.release();
      await page.waitForTimeout(900);
      const mounts = await page.evaluate(() => window.__mounts);
      const after = await state();
      ok(`${what} left while it loads is not mounted`, !mounts.length, J(mounts));
      ok('… the page, its address and the window title stay', after.hash === before.hash && after.h1 === before.h1 && after.title === before.title && after.views === 1, `${J(before)} -> ${J(after)}`);
      await page.unroute(url);
      await routeItems(page);
    }
    await page.evaluate(() => { window.__mounts.length = 0; });
    await move(`#/item/${FILM}`);
    await arrive(s, `#/item/${FILM}`);
    const n = await page.evaluate(() => window.__mounts.length);
    ok('… opened again it draws, and the check sees the mount', n > 0 && !(await state()).empty, `${n} ${J(await state())}`);
  });

  // ---------------- address: a load that answers late does not take the address back ----------------
  await leg('address', theme, async (s, ok) => {
    const { page, hold, move, state } = s;
    const CASES = [
      ['a show (its season goes in the address)', `#/item/${SHOW}`, new RegExp(`/api/items/${SHOW}(\\?|$)`), null],
      ['a season (sent on to its show)', '#/item/900090', /\/api\/items\/900090(\?|$)/, { item: { id: 900090, kind: 'season', showId: SHOW, title: 'Season 1' } }],
      ['a song (sent on to its album)', '#/item/900091', /\/api\/items\/900091(\?|$)/, { item: { id: 900091, kind: 'track', title: 'Song' }, album: { id: 900030, title: 'Album' } }],
      ['a Watch together link (sent on to the player)', '#/together/ABC234', /\/api\/together\/ABC234\/join/, { code: 'ABC234', member: 'm1', itemId: FILM }],
      ['a plain playlist in the smart editor (sent on to the playlist)', '#/lists/900092/rules', /\/api\/lists\/900092(\?|$)/, { id: 900092, kind: 'list', own: true, name: 'Plain', items: [] }],
    ];
    await page.route(/\/api\/together\/ABC234\/(?!join)/, (route) => route.fulfill({ json: { ok: true } }));
    for (const [what, hash, url, json] of CASES) {
      await move('#/search');
      await arrive(s, '#/search');
      const held = await hold(url, json);
      await move(hash);
      await Promise.race([held.arrived, page.waitForTimeout(6000).then(() => { throw new Error(`${hash} asked for nothing`); })]);
      await move('#/lists');
      await arrive(s, '#/lists');
      const before = await state();
      held.release();
      await page.waitForTimeout(900);
      const after = await state();
      ok(`${what}, left while it loads: the address stays`, after.hash === '#/lists', after.hash);
      ok('… and the page and the window title', after.h1 === before.h1 && after.title === before.title, `${J(before)} -> ${J(after)}`);
      await page.unroute(url);
      if (!json) await routeItems(page);
    }
    // The season tabs put their season in the address as they are pressed: the answer coming later changes nothing.
    await move(`#/item/${SHOW}`);
    await arrive(s, `#/item/${SHOW}`);
    const other = page.locator('.season-tab[aria-selected="false"]').first();
    const id = await other.getAttribute('data-id');
    const held = await hold(new RegExp(`/api/items/${id}(\\?|$)`));
    await other.click();
    await held.arrived;
    ok('a season pressed is in the address at once', (await state()).hash === `#/item/${SHOW}?season=${id}`, (await state()).hash);
    await move('#/lists');
    await arrive(s, '#/lists');
    held.release();
    await page.waitForTimeout(700);
    ok('… its answer after the page is left: the address stays', (await state()).hash === '#/lists', (await state()).hash);
  });

  // ---------------- swap: a screen change whose callback comes late does not put its page back over a newer one ----------------
  await leg('swap', theme, async (s, ok) => {
    const { page, move, state } = s;
    const has = await page.evaluate(() => 'activeViewTransition' in document);
    await move('#/lists');
    await arrive(s, '#/lists');
    const good = await state();
    await move('#/search');
    await arrive(s, '#/search');
    await page.evaluate(() => { window.__vt.hold = true; });
    await move(`#/item/${FILM}`);
    await page.waitForFunction(() => window.__vt.held.length === 1, null, { timeout: 5000 });
    await page.evaluate(() => { window.__vt.hold = false; });
    await move('#/lists');
    if (has) await page.waitForFunction((h1) => document.querySelector('main > .view h1')?.textContent === h1, good.h1, { timeout: 3500 });
    else await page.waitForTimeout(800);
    await page.evaluate(() => window.__vt.held.splice(0).forEach((go) => go()));
    await page.waitForTimeout(1200);
    const after = await state();
    ok(`the newer page stays up (document.activeViewTransition: ${has})`, after.h1 === good.h1 && after.hash === '#/lists' && after.views === 1 && !after.empty, J(after));
    ok('… and nothing of the screen change is left', await page.evaluate(() => !document.documentElement.matches('.vt, .vt-hold') && !document.querySelector('main[inert], main [inert]')));
    await move(`#/item/${FILM}`);
    await arrive(s, `#/item/${FILM}`);
    ok('… and the next page draws', !(await state()).empty, J(await state()));
  });

  // ---------------- late: a page left while it loads does not name the window or set the backdrop over the next one ----------------
  // Each is left for Lists with its answer (or its module, on the first visit) held, then opened again and waited for:
  // there it does name the window, so the first half is not passing for nothing. ONLY=player narrows to those cases.
  await leg('late', theme, async (s, ok) => {
    const { page, hold, move, state } = s;
    const libs = await (await s.context.request.get(`${BASE}/api/libraries`)).json();
    const lib = (libs.libraries || libs)[0];
    const api = (path) => new RegExp(`/api/${path}(\\?|$)`);
    const file = (name) => new RegExp(`/js/views/${name}\\.js`);
    const vod = (item) => ({ sessionId: 'late', mode: 'direct', delivery: 'file', url: '/late.mp4', start: 0, duration: 60, reasons: [], audioTracks: [], subtitles: [], quality: 'original', item, show: { id: SHOW, title: 'Late Show' }, parent: { id: FILM, title: 'Late Film' } });
    const channel = { id: 77, name: 'Late Channel', number: 7, groups: [], drm: null };
    const now = Date.now();
    const programme = { id: 88, channelId: 77, title: 'Late Programme', start: now - 600_000, end: now + 600_000 };
    const live = { sessionId: 'late', mode: 'remux', delivery: 'file', url: '/late.ts', reasons: [], quality: 'original', channel, programme, next: null };
    const cast = { id: 'late', state: 'paused', position: 5, duration: 60, deviceName: 'Late TV', title: 'Late Cast', itemId: 5, itemKind: 'movie', backdrop: '/fake-art/backdrop-900077.svg', image: null, subtitles: [], audio: [], volume: 0.5 };
    // What these pages ask besides the held answer.
    const rest = async () => {
      await routeItems(page);
      await page.route(/\/api\/items\/9000\d\d\/lyrics/, (route) => route.fulfill({ status: 204, body: '' }));
      await page.route(/\/api\/playback\/late\//, (route) => route.fulfill({ json: { ok: true } }));
      await page.route(/\/api\/live\/(sessions|play)\/late/, (route) => route.fulfill({ json: { ok: true } }));
      await page.route(/\/api\/live\/channels(\?|$)/, (route) => route.fulfill({ json: [channel] }));
      await page.route(/\/api\/live\/guide(\?|$)/, (route) => route.fulfill({ json: { programmes: { 77: [programme] } } }));
      await page.route(/\/late\.(mp4|ts)/, (route) => route.fulfill({ status: 404, body: '' }));
    };
    await rest();
    // [what, address, the request held, its answer (null: the server's or the fixture's), the window's name, its backdrop]
    const CASES = [
      ['a library, its module on the way (first visit)', `#/library/${lib.id}`, file('library-data'), null, lib.name],
      ['a library', `#/library/${lib.id}`, new RegExp(`/api/libraries/${lib.id}/`), null, lib.name],
      ['Live TV, its module on the way (first visit)', '#/live', file('live-data'), null, 'Live TV'],
      ['a title', `#/item/${FILM}`, api(`items/${FILM}`), null, 'The Lighthouse Keeper', 'backdrop-900001'],
      ['a book, its module on the way (first visit)', '#/item/900040', file('book'), null, 'Charts and Currents', 'fake-art'],
      ['a podcast, its module on the way (first visit)', '#/item/900041', file('podcast'), null, 'Shipping Forecast Hour', 'fake-art'],
      ['an audiobook, its module on the way (first visit)', '#/item/900042', file('audiobook'), null, 'The Sea Road', 'fake-art'],
      ['a playlist', '#/lists/900093', api('lists/900093'), { id: 900093, kind: 'list', own: true, name: 'Late Playlist', media: 'video', items: [], count: 0 }, 'Late Playlist'],
      ['a collection', '#/collections/900094', api('collections/900094'), { id: 900094, name: 'Late Collection', items: [], libraryIds: [] }, 'Late Collection'],
      ['a song’s lyrics', '#/now-playing?song=900091', api('items/900091'), { item: { id: 900091, kind: 'track', title: 'Late Song', artist: 'A', album: 'B' } }, 'Late Song'],
      ['an add-on source', '#/addons/late/source', api('sources/late/source/browse'), { title: 'Late Source', source: { name: 'Late Source', searchable: false }, items: [], next: null }, 'Late Source'],
      ['a trailer', `#/trailer/${FILM}`, api(`items/${FILM}`), null, /^(Trailer|The Lighthouse Keeper — Trailer) · /],
      ['a book in the reader', '#/read/900040', api('items/900040'), null, 'Charts and Currents'],
      ['a film in the player', `#/play/${FILM}`, api(`items/${FILM}/playback`), vod({ id: FILM, kind: 'movie', title: 'Late Film' }), 'Late Film'],
      ['an episode in the player', '#/play/900095', api('items/900095/playback'), vod({ id: 900095, kind: 'episode', title: 'Late Episode', season: 1, episode: 2, parentId: 900011, showId: SHOW }), /^Late Show /],
      ['an extra in the player', '#/play/900096', api('items/900096/playback'), vod({ id: 900096, kind: 'extra', title: 'Late Extra', parentId: FILM }), /^Late Extra · Late Film/],
      ['an add-on’s video in the player', '#/play-source/late/source?id=1', api('sources/late/source/resolve'), { url: '/late.mp4', title: 'Late Video', duration: 60, subtitles: [] }, 'Late Video'],
      ['a live channel in the player', '#/live/play/77', api('live/channels/77/play'), live, /^Late Channel · Late Programme/],
      ['a programme in the player', '#/live/catchup/88', api('live/programmes/88/play'), { ...vod(null), channel, programme }, /^Late Programme · Late Channel/],
      ['the cast remote', '#/cast', api('cast/sessions/current'), cast, 'Remote', 'backdrop-900077'],
    ];
    const ONLY = process.env.ONLY && new RegExp(process.env.ONLY);
    for (const [what, hash, url, json, name, art] of CASES.filter(([c]) => !ONLY || ONLY.test(c))) {
      try {
        await move('#/search');
        await arrive(s, '#/search');
        const held = await hold(url, json);
        await move(hash);
        await Promise.race([held.arrived, page.waitForTimeout(6000).then(() => { throw new Error(`${hash} asked for nothing`); })]);
        await move('#/lists');
        await arrive(s, '#/lists');
        const before = await state();
        held.release();
        await page.waitForTimeout(900);
        const after = await state();
        ok(`${what}, left while it loads: the window title stays`, after.title === before.title, `${before.title} -> ${after.title}`);
        ok('… and the backdrop', after.art === before.art, `${before.art} -> ${after.art}`);
        ok('… and the page and its address', after.hash === '#/lists' && after.h1 === before.h1 && after.views === 1, `${J(before)} -> ${J(after)}`);
        await move('#/search');
        await arrive(s, '#/search');
        await move(hash);
        await page.waitForFunction(() => document.querySelector('main > .view')?.childNodes.length && !document.querySelector('main .page-loading'), null, { timeout: 8000 }).catch(() => {});
        await page.waitForTimeout(900);
        const stayed = await state();
        ok('… opened and waited for, it names the window', name instanceof RegExp ? name.test(stayed.title) : stayed.title.startsWith(`${name} ·`), stayed.title);
        if (art) ok('… and sets the backdrop', stayed.art.includes(art), stayed.art);
      } catch (err) {
        ok(`${what}: ran to its end`, false, String(err).slice(0, 300));
      }
      await page.unroute(url);
      await rest();
    }
  });
}
process.exit(failed() ? 1 : 0);
