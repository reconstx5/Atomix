// Before/after check for a screen moved to Preact: each page in each theme and size, its markup (normalised) and a
// picture. `node compare.mjs capture <dir>` then `node compare.mjs diff <a> <b>`.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { routeItems, FIXTURE_PAGES } from './item-fixtures.mjs';
import { ids as musicIds, MUSIC_PAGES, routeMusicQuiet, stopMusic } from './music-fixtures.mjs';
import { routeSettings, SETTINGS_PAGES, FIXED_NOW } from './settings-fixtures.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE;
const [mode, a, b] = process.argv.slice(2);
if (mode === 'capture' && (!BASE || /:8787/.test(BASE))) {
  console.log('Set BASE to the dev Atomix (for example http://localhost:8797). This check changes the profile, so it will not run against the default or the live server on port 8787.');
  process.exit(2);
}
// MUSIC=1: the made-up music (make-music.mjs, music-fixtures.mjs) instead: songs and albums, Now Playing in its states,
// the queue dialog. Each page is started from Home with the music stopped, playback paused at 2.5 s.
const MUSIC = process.env.MUSIC === '1';
// Today's pages plus the made-up title pages (item-fixtures.mjs).
const PAGES = (process.env.PAGES || ['#/', '#/item/1', '#/item/9', '#/item/10', '#/lists', '#/lists/1', '#/lists/2', ...FIXTURE_PAGES].join(',')).split(',');
const T = new Date('2026-11-17T20:00:00').getTime(); // a fixed clock: "Ends at" reads the same in both runs
const THEMES = (process.env.THEMES || 'orbit,arctic,arctic-side,midnight,daylight,harbour,obsidian').split(',');
// SIZES=desk,phone,laptop picks sizes (default desk,phone, as before). desk (1917x992) is wide landscape, so Atomix is in
// TV mode there; laptop (1366x900) is the desktop range below the TV block (861-1599 px).
const SIZE_PIXELS = { desk: [1917, 992], phone: [390, 844], laptop: [1366, 900] };
const SIZES = process.env.SIZES
  ? Object.fromEntries(process.env.SIZES.split(',').map((n) => [n, SIZE_PIXELS[n] || (() => { throw new Error(`SIZES: unknown size "${n}" (use desk, phone or laptop)`); })()]))
  : { desk: SIZE_PIXELS.desk, phone: SIZE_PIXELS.phone };
let musicEntries = null; // MUSIC=1: { name, path, play, after }, once the ids are known
// Whitespace inside style="..." is evened out (a style set as a string and one set from script differ only in spacing).
const evenStyles = (html) => html.replace(/ style="([^"]*)"/g, (m, v) => ` style="${v.replace(/\s*([:;])\s*/g, '$1').replace(/;$/, '').trim()}"`);
const name = (t, s, p) => `${t}-${s}-${p.replace(/[#/?=&]+/g, '_')}`;
// SETTINGS=1: the Settings tabs on made-up data (settings-fixtures.mjs), as an admin, a viewer and a Kids profile, each
// tab pictured whole (one picture per screenful, `<name>-1.png`, `-2.png` …, at most 20).
const SETTINGS = process.env.SETTINGS === '1';

if (mode === 'capture' && SETTINGS) {
  await captureSettings(a);
} else if (mode === 'capture') {
  fs.mkdirSync(a, { recursive: true });
  const browser = await chromium.launch();
  for (const theme of THEMES) {
    for (const [size, [w, h]] of Object.entries(SIZES)) {
      if (size === 'phone' && !['orbit', 'arctic', 'midnight'].includes(theme)) continue;
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, reducedMotion: 'reduce', isMobile: size === 'phone', hasTouch: size === 'phone', serviceWorkers: 'block' }); // the service worker would answer past page.route
      await ctx.request.post(`${BASE}/api/auth/login`, { data: { username: 'dallas', password: 'atomix-dev-1' } });
      await ctx.request.patch(`${BASE}/api/me`, { data: { prefs: { theme, reduceMotion: true } } });
      const page = await ctx.newPage();
      await page.clock.setFixedTime(T);
      // Home's hero and "Something random" row are random: a fixed answer for both runs.
      await page.route('**/api/home', async (route) => {
        const res = await route.fetch();
        const data = await res.json();
        data.hero = null;
        data.rows = data.rows.filter((r) => !/random/.test(r.id));
        await route.fulfill({ response: res, json: data });
      });
      await routeItems(page);
      if (MUSIC) {
        await routeMusicQuiet(page);
        musicEntries ||= MUSIC_PAGES(await musicIds(ctx));
      }
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      for (const entry of MUSIC ? musicEntries : PAGES.map((p) => ({ name: name(theme, size, p).slice(`${theme}-${size}-`.length), path: p }))) {
        const p = entry.path;
        if (MUSIC) {
          // Home first, music stopped and the page's own playback set up; then move inside the app (as a click would).
          await page.goto(`${BASE}/#/`);
          await page.keyboard.press('Escape').catch(() => {});
          await page.waitForTimeout(1200);
          await stopMusic(page);
          await entry.play?.(page);
          await page.evaluate((h) => { location.hash = h; }, p);
          await page.waitForTimeout(1800);
          await entry.after?.(page);
          if (/^search/.test(entry.name)) await page.evaluate(() => document.activeElement?.blur()); // the search box takes the focus late: sometimes before the picture, sometimes after
          await page.waitForTimeout(entry.after ? 1200 : 400);
          if (entry.play) await page.waitForTimeout(800); // lyrics are placed once the page has its layout
        } else {
          await page.goto(`${BASE}/${p}`);
          await page.keyboard.press('Escape').catch(() => {});
          await page.waitForTimeout(1800);
        }
        let html = await page.evaluate((withDialog) => {
          const m = document.querySelector('main').cloneNode(true);
          m.querySelectorAll('[data-row="random-picks/random"]').forEach((n) => n.remove());
          const dlg = withDialog ? [...document.querySelectorAll('dialog[open]')].map((d) => d.outerHTML).join('') : '';
          return m.outerHTML.replace(/\?v=\d+/g, '?v=X').replace(/ style=""/g, '') + dlg;
        }, MUSIC);
        if (MUSIC) html = evenStyles(html);
        const file = MUSIC ? `${theme}-${size}-${entry.name}` : name(theme, size, p);
        fs.writeFileSync(path.join(a, `${file}.html`), html.replace(/></g, '>\n<'));
        await page.screenshot({ path: path.join(a, `${file}.png`), mask: [page.locator('[data-row="random-picks/random"]'), page.locator('.nav-clock, .orbit-clock, time, .ends-at')] });
      }
      fs.writeFileSync(path.join(a, `errors-${theme}-${size}.txt`), errors.join('\n'));
      await ctx.close();
    }
  }
  await browser.close();
} else if (mode === 'diff') {
  const { execSync } = await import('node:child_process');
  if (MUSIC || SETTINGS) process.env.TOLERANCE ||= '3'; // a blurred backdrop or a scaled cover can be a step or two off between two runs (a real change is far more)
  let bad = 0;
  const imgSame = (x, y) => {
    try {
      return execSync(`${process.env.PYTHON || 'python'} "${fileURLToPath(new URL('./imgdiff.py', import.meta.url))}" "${x}" "${y}"`).toString().trim() === 'same';
    } catch {
      return false;
    }
  };
  // Whether a picture had finished loading when the page was read (loaded, is-instant) is timing, not markup.
  const settle = (t) => t.replace(/class="art art-(\w+)[^"]*"/g, 'class="art art-$1"');
  // SETTINGS=1: the order of a tag's attributes is not compared (nobody can see it; Preact writes a style last, h()
  // wrote it in its place). Each tag's attributes are sorted on both sides; their names and values still must match.
  const ATTR = /\s+[^\s"'>/=]+(?:="[^"]*")?/g;
  const sortAttrs = (t) => t.replace(/<([a-zA-Z][\w:-]*)((?:\s+[^\s"'>/=]+(?:="[^"]*")?)+)(\s*\/?)>/g, (m, tag, attrs, end) => `<${tag}${attrs.match(ATTR).map((s) => ` ${s.trim()}`).sort().join('')}${end}>`);
  const markup = (t) => (SETTINGS ? sortAttrs(settle(t)) : settle(t));
  for (const f of fs.readdirSync(a).filter((f) => f.endsWith('.html'))) {
    const x = markup(fs.readFileSync(path.join(a, f), 'utf8'));
    const y = markup(fs.existsSync(path.join(b, f)) ? fs.readFileSync(path.join(b, f), 'utf8') : '');
    if (x !== y) {
      bad++;
      console.log(`MARKUP DIFFERS ${f}`);
      try { execSync(`diff "${path.join(a, f)}" "${path.join(b, f)}" | head -${process.env.LINES || 12}`, { stdio: 'inherit', shell: process.env.SHELL || 'bash' }); } catch {}
    }
    if (SETTINGS) continue; // its pictures (several per page) are compared below
    const png = f.replace('.html', '.png');
    // Pictures: every pixel but the clock corner (top right).
    if (!imgSame(path.join(a, png), path.join(b, png))) { bad++; console.log(`PICTURE DIFFERS ${png}`); }
  }
  if (SETTINGS) {
    // Every picture on either side: a tab grown or shrunk by a screenful shows as a missing picture.
    const pngs = [...new Set([a, b].flatMap((d) => fs.readdirSync(d).filter((f) => f.endsWith('.png'))))].sort();
    for (const png of pngs) {
      const [x, y] = [path.join(a, png), path.join(b, png)];
      if (!fs.existsSync(x) || !fs.existsSync(y)) { bad++; console.log(`PICTURE MISSING ${png} (in ${fs.existsSync(x) ? b : a})`); continue; }
      if (!imgSame(x, y)) { bad++; console.log(`PICTURE DIFFERS ${png}`); }
    }
    for (const f of fs.readdirSync(b).filter((f) => f.endsWith('.html') && !fs.existsSync(path.join(a, f)))) { bad++; console.log(`MARKUP MISSING ${f} (in ${a})`); }
  }
  for (const f of fs.readdirSync(b).filter((f) => f.startsWith('errors-'))) { const t = fs.readFileSync(path.join(b, f), 'utf8'); if (t) { bad++; console.log(`ERRORS ${f}: ${t.slice(0, 300)}`); } }
  console.log(bad ? `${bad} differences` : 'all pages match');
}

/**
 * SETTINGS=1 capture: per theme and size, per person (admin = dallas, viewer = guest, kids = guest's Kids profile), a
 * fresh signed-in context with that profile's look reset; per page the made-up answers, the fixed clock, the page,
 * and once it has settled (the tab drawn, no request on its way, nothing still saying it is loading) its markup and
 * one picture per screenful. `PAGES=name,name` captures only those SETTINGS_PAGES entries.
 */
async function captureSettings(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const PEOPLE = { admin: { user: 'dallas', password: 'atomix-dev-1' }, viewer: { user: 'guest', password: 'atomix-dev-guest', profile: 'guest' }, kids: { user: 'guest', password: 'atomix-dev-guest', profile: 'Kids' } };
  // Every look pref back to its default, so a check that changed one (accent, glass, text size…) doesn't show here.
  const LOOK = ['accent', 'glass', 'contrast', 'textScale', 'oled', 'reduceEffects', 'cardPreviews', 'levelVolume', 'autoplayNext', 'skipIntros', 'quality', 'subtitleSize', 'subtitleLanguage', 'audioLanguage', 'spokenBack', 'spokenForward', 'pinnedLibraries'];
  const pages = process.env.PAGES ? SETTINGS_PAGES.filter((p) => process.env.PAGES.split(',').includes(p.name)) : SETTINGS_PAGES;
  // Pictures per tab, at most: the longest today is the Kids profile's (one tab, so the tab sits in the narrow column)
  // at 16 screenfuls on a desktop; a phone's Profile is about 11.
  const CAP = 20;
  const browser = await chromium.launch();
  const started = Date.now();
  let count = 0;
  let pictures = 0;
  for (const theme of THEMES) {
    for (const [size, [w, h]] of Object.entries(SIZES)) {
      if (size === 'phone' && !['orbit', 'arctic', 'midnight'].includes(theme)) continue;
      const errors = [];
      for (const who of Object.keys(PEOPLE)) {
        const mine = pages.filter((p) => p.who === who);
        if (!mine.length) continue;
        const person = PEOPLE[who];
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, reducedMotion: 'reduce', isMobile: size === 'phone', hasTouch: size === 'phone', serviceWorkers: 'block' });
        const login = await ctx.request.post(`${BASE}/api/auth/login`, { data: { username: person.user, password: person.password } });
        if (!login.ok()) throw new Error(`Couldn't sign in as ${person.user} (${login.status()}): run devtools/item-users.mjs first.`);
        if (person.profile) {
          const list = await (await ctx.request.get(`${BASE}/api/profiles`)).json();
          const p = list.find((x) => x.name === person.profile);
          if (!p) throw new Error(`No profile called ${person.profile}: run devtools/item-users.mjs first.`);
          await ctx.request.post(`${BASE}/api/profiles/${p.id}/select`, { data: {} });
        }
        const prefs = Object.fromEntries(LOOK.map((k) => [k, null]));
        await ctx.request.patch(`${BASE}/api/me`, { data: { prefs: { ...prefs, theme, reduceMotion: true, pinnedLibraries: who === 'admin' ? [2, 1] : null }, displayName: person.user } });
        const status = await (await ctx.request.get(`${BASE}/api/status`)).json();
        // This tab has already picked its profile (no splash, no "Who's watching?").
        await ctx.addInitScript(({ id, now }) => {
          try {
            sessionStorage.setItem('atomix-gate', JSON.stringify({ profileId: id, lastActive: now }));
          } catch {}
        }, { id: status.profile.id, now: FIXED_NOW });
        for (const entry of mine) {
          const page = await ctx.newPage();
          page.on('pageerror', (e) => errors.push(`${entry.name}: ${e}`));
          const inflight = new Set();
          page.on('request', (r) => /\/api\//.test(r.url()) && inflight.add(r));
          page.on('requestfinished', (r) => inflight.delete(r));
          page.on('requestfailed', (r) => inflight.delete(r));
          await page.clock.setFixedTime(FIXED_NOW);
          await routeSettings(page, entry.variant);
          await page.goto(`${BASE}/${entry.path}`);
          const problem = await settled(page, inflight);
          if (problem) errors.push(`${entry.name}: ${problem}`);
          const file = `${theme}-${size}-${entry.name}`;
          const html = await page.evaluate(() => {
            const m = document.querySelector('main').cloneNode(true);
            // Random ids (f-…, t-…, c-…, accent-…) renumbered in order of appearance, their suffixes kept.
            const seen = new Map();
            const renumber = (token) =>
              token.replace(/^((?:f|t|c|accent)-[a-z0-9]+)/, (base) => {
                if (!seen.has(base)) seen.set(base, `${base.split('-')[0]}-${seen.size + 1}`);
                return seen.get(base);
              });
            for (const el of [m, ...m.querySelectorAll('*')]) {
              for (const attr of ['id', 'for', 'aria-describedby', 'aria-labelledby']) {
                const v = el.getAttribute(attr);
                if (v) el.setAttribute(attr, v.split(/\s+/).map(renumber).join(' '));
              }
            }
            return m.outerHTML.replace(/\?v=\d+/g, '?v=X').replace(/ style=""/g, '');
          });
          fs.writeFileSync(path.join(dir, `${file}.html`), evenStyles(html).replace(/></g, '>\n<'));
          // The whole tab: the page's scroller (the first scrolling box around the tab, else the page), a screenful at a time.
          const tops = await page.evaluate((CAP) => {
            let sc = null;
            for (let el = document.querySelector('main .settings-content'); el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
              const o = getComputedStyle(el).overflowY;
              if ((o === 'auto' || o === 'scroll') && el.scrollHeight > el.clientHeight + 1) {
                sc = el;
                break;
              }
            }
            sc ||= document.scrollingElement;
            window.__captureScroller = sc;
            const max = Math.max(0, sc.scrollHeight - sc.clientHeight);
            const out = [];
            for (let top = 0; top < max && out.length < CAP; top += sc.clientHeight) out.push(top);
            if (out.length < CAP) out.push(max);
            return { out, screens: Math.ceil(sc.scrollHeight / sc.clientHeight) };
          }, CAP).then((r) => {
            // A tab longer than the cap is only partly pictured: that goes in the errors file, so the diff counts it.
            if (r.screens > CAP) {
              const line = `${entry.name}: ${r.screens} screenfuls, only the first ${CAP} pictured`;
              errors.push(line);
              console.log(`${file}: ${line}`);
            }
            return r.out;
          });
          for (let i = 0; i < tops.length; i++) {
            await page.evaluate((top) => window.__captureScroller.scrollTo({ top, behavior: 'instant' }), tops[i]);
            await page.waitForTimeout(i ? 300 : 100);
            // On a phone the tab chips are a row that the page centres on the chosen chip in the frame after it draws, and
            // on Orbit that measure (sometimes taken before the fonts have widened the chips) lands one of two places
            // from run to run: the row is masked here.
            // Its markup is still compared, and settings-fn.mjs's phone leg checks the chosen chip is in the row's box.
            await page.screenshot({ path: path.join(dir, `${file}-${i + 1}.png`), animations: 'disabled', mask: [page.locator('.nav-clock, .orbit-clock, time, .ends-at'), ...(size === 'phone' ? [page.locator('main .settings-tabs')] : [])] });
            pictures++;
          }
          count++;
          await page.close();
        }
        await ctx.close();
      }
      fs.writeFileSync(path.join(dir, `errors-${theme}-${size}.txt`), errors.join('\n'));
      console.log(`${theme} ${size}: done (${Math.round((Date.now() - started) / 1000)} s)`);
    }
  }
  await browser.close();
  console.log(`${count} pages, ${pictures} pictures in ${Math.round((Date.now() - started) / 1000)} s`);
}

/**
 * Wait until a Settings page has settled, judged by what a person can see and by its requests: the tab drawn, no API
 * request on its way for 700 ms, and no card still saying it is loading. Returns a sentence when it didn't settle.
 */
async function settled(page, inflight) {
  try {
    await page.waitForSelector('main .settings-content > *', { timeout: 15000 });
  } catch {
    return 'the tab never showed';
  }
  const t0 = Date.now();
  let quiet = Date.now();
  while (Date.now() - quiet < 700) {
    if (Date.now() - t0 > 15000) return `requests still going after 15 s: ${[...inflight].map((r) => r.url()).join(', ')}`;
    await page.waitForTimeout(100);
    if (inflight.size) quiet = Date.now();
  }
  try {
    await page.waitForFunction(() => !/Loading stats|Looking for devices…/.test(document.querySelector('main').innerText), null, { timeout: 8000 });
    await page.waitForFunction(() => ![...document.querySelectorAll('main code')].some((c) => c.textContent.trim() === '…'), null, { timeout: 8000 });
  } catch {
    return 'a card still says it is loading';
  }
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  return null;
}
