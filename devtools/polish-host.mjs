// Host checks for the v0.31 polish plan (system.md Checks table S00-07..S00-11, S01-06, S04-03), built once and run at
// every phase. Each leg is a check of the spec's values; a leg tagged for a later phase fails until that phase has
// built what it measures, so `--phase N` runs only the legs due by phase N.
//   BASE=http://localhost:8820 node devtools/polish-host.mjs [leg ...] [--phase N]
// Legs (phase tag): reflow 4 (S01-06), rings 4 (the Settings tab bar and rail never clip a focus ring), savebar 4 (S03-06, S03-11), tokens 1 (S00-07), buttons 2 (S00-08, S00-09), confirm 2 (S00-10), spinners 2
// (S00-11 / S04-03), hover 2 (S00-05, T5: a tap leaves no hover look, in midnight, orbit and arctic). No legs named = all of them; no --phase = every phase.
// Failures print one line `ID · expected · actual`; passes are quiet except the final summary line. Exit 1 on a
// failure (2 on a bad command line or BASE).
// Settings pages are answered by settings-fixtures.mjs (made-up data, writes answered locally). The only write that
// reaches the server is PATCH /api/me (theme, reduceMotion, textScale); the profile's values are put back at the end.
// Needs Playwright through NODE_PATH (see devtools/README.md). Never runs against the live server on :8787.

const LEGS = { reflow: 4, rings: 4, savebar: 4, tokens: 1, buttons: 2, confirm: 2, spinners: 2, hover: 2 };
const argv = process.argv.slice(2);
let phase = Infinity;
const named = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--phase') phase = Number(argv[++i]);
  else if (a.startsWith('--phase=')) phase = Number(a.slice(8));
  else if (a in LEGS) named.push(a);
  else {
    console.log(`Unknown argument "${a}". Legs: ${Object.keys(LEGS).join(', ')}; option: --phase N.`);
    process.exit(2);
  }
}
if (Number.isNaN(phase)) {
  console.log('--phase needs a number (0, 1, 2 ...).');
  process.exit(2);
}
// BASE is checked before lib.mjs is imported: lib.mjs reads BASE at import and falls back to the live server's :8787.
if (!process.env.BASE || /:8787(\D|$)/.test(process.env.BASE)) {
  console.log('Set BASE to the dev Atomix (for example http://localhost:8820). This check changes the profile\'s theme and text size, so it will not run without BASE or against the live server on port 8787.');
  process.exit(2);
}
const { open } = await import('./lib.mjs');
const { BASE, routeSettings, FIXED_NOW } = await import('./settings-fixtures.mjs');
const { SECTIONS } = await import('../public/js/settings-rules.js');

const legs = (named.length ? named : Object.keys(LEGS)).filter((l) => LEGS[l] <= phase);

// ---------------- reporting ----------------
let total = 0;
let failures = 0;
/** One check. A failure prints `ID · expected · actual`. */
function verify(id, ok, expected, actual) {
  total++;
  if (ok) return;
  failures++;
  console.log(`${id} · ${expected} · ${actual}`);
}

// ---------------- the profile's prefs, put back at the end ----------------
const KEYS = ['theme', 'reduceMotion', 'textScale'];
const DEV_LOGIN = { username: 'dallas', password: 'atomix-dev-1' }; // the dev data's own sign-in (lib.mjs uses the same)
let cookie = '';
let saved = null;
async function api(method, path, body) {
  const r = await fetch(`${BASE}${path}`, { method, headers: { 'content-type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined });
  return r;
}
async function savePrefs() {
  const r = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(DEV_LOGIN) });
  if (!r.ok) throw new Error(`login ${r.status}`);
  cookie = r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const me = await (await api('GET', '/api/me')).json();
  saved = Object.fromEntries(KEYS.map((k) => [k, me.profile?.prefs?.[k] ?? null]));
}
async function restorePrefs() {
  if (saved) await api('PATCH', '/api/me', { prefs: saved }).catch(() => {});
}

// ---------------- browser sessions ----------------
/** A signed-in browser with the Settings fixtures answering and the clock fixed (Settings checks' own set-up). */
async function session({ theme = 'midnight', width = 1366, height = 900, touch = false, prefs = {} } = {}) {
  const s = await open({ width, height, theme, serviceWorkers: 'block', reducedMotion: 'reduce', isMobile: touch, hasTouch: touch });
  await s.context.request.patch(`${BASE}/api/me`, { data: { prefs: { textScale: 1, ...prefs } } }); // Text size Default unless a check names another
  const status = await (await s.context.request.get(`${BASE}/api/status`)).json();
  await s.context.addInitScript((gate) => {
    try { sessionStorage.setItem('atomix-gate', JSON.stringify(gate)); } catch {}
  }, { profileId: status.profile.id, lastActive: FIXED_NOW });
  await s.page.clock.setFixedTime(FIXED_NOW);
  await routeSettings(s.page);
  return s;
}
/** Open the app at `hash` as a fresh load and wait until the page has drawn. */
async function visit(page, hash) {
  if (page.url() !== 'about:blank') await page.goto('about:blank');
  await page.goto(`${BASE}/${hash}`);
  await page.keyboard.press('Escape').catch(() => {}); // end the splash
  await page.waitForFunction(() => !document.querySelector('#splash:not([hidden])') || getComputedStyle(document.querySelector('#splash')).opacity === '0', null, { timeout: 8000 }).catch(() => {});
  await page.waitForFunction(() => { const c = document.querySelector('main')?.firstElementChild; return c && c.getAttribute('role') !== 'status'; }, null, { timeout: 10000 }).catch(() => {});
  await page.waitForFunction(() => !/Loading stats|Looking for devices/.test(document.querySelector('main')?.innerText || ''), null, { timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(500);
}

// Today's Settings tabs, in the order of public/js/settings-rules.js (the admin sees all nine).
const TABS = ['profile', 'profiles', 'dashboard', 'libraries', 'users', 'plugins', 'live', 'activity', 'server'];
const THEMES = ['orbit', 'arctic', 'arctic-side', 'midnight', 'daylight', 'harbour', 'obsidian'];

// ---------------- reflow (S01-06, phase 4): every Settings tab and every section ----------------
const hereIn = () => {
  const vw = document.documentElement.clientWidth;
  const doc = document.documentElement;
  const main = document.querySelector('main');
  const clipped = (el) => { // an ancestor below <main> that clips or scrolls sideways hides what sticks out of it
    for (let e = el.parentElement; e && e !== main && e !== document.body; e = e.parentElement) {
      if (getComputedStyle(e).overflowX !== 'visible') return true;
    }
    return false;
  };
  const label = (e) => e.tagName.toLowerCase() + (e.classList.length ? '.' + [...e.classList].slice(0, 2).join('.') : '');
  const wide = [];
  for (const el of main ? main.querySelectorAll('*') : []) {
    const r = el.getBoundingClientRect();
    if (r.width <= 1 || r.height <= 1) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || cs.position === 'fixed') continue;
    if (r.right > vw + 1 || r.left < -1) {
      if (!clipped(el)) wide.push(`${label(el)} ${Math.round(r.left)}..${Math.round(r.right)}`);
    }
  }
  return { sw: doc.scrollWidth, cw: vw, hash: location.hash, up: Boolean(document.querySelector('main .settings-content')?.firstElementChild), wide: wide.slice(0, 3), nWide: wide.length };
};

async function reflow() {
  const configs = [
    ['390×844 (phone)', { width: 390, height: 844, touch: true }],
    // 200% browser zoom on 1366×900 = a 683×450 CSS viewport at device scale factor 2 (CDP Emulation.setDeviceMetricsOverride).
    ['1366×900 at 200% zoom', { width: 1366, height: 900, zoom: true }],
    ['1366×900 at Text size Largest', { width: 1366, height: 900, prefs: { textScale: 1.3 } }],
    ['390×844 at Text size Largest', { width: 390, height: 844, touch: true, prefs: { textScale: 1.3 } }],
  ];
  const themes = (process.env.THEMES || 'midnight').split(','); // the frame is the same in every theme; its type is not
  for (const [name, cfg, theme] of themes.flatMap((t) => configs.map(([n, c]) => [t === 'midnight' ? n : `${n}, ${t}`, c, t]))) {
    const s = await session({ theme, ...cfg });
    try {
      if (cfg.zoom) {
        const cdp = await s.context.newCDPSession(s.page);
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 683, height: 450, deviceScaleFactor: 2, mobile: false });
      }
      // The bare tab (with a rail: a phone's list, else its first section), then each of its sections.
      for (const at of TABS.flatMap((t) => [t, ...(SECTIONS[t] || []).map((x) => `${t}/${x.id}`)])) {
        await visit(s.page, `#/settings/${at}`);
        const r = await s.page.evaluate(hereIn);
        const id = `S01-06 ${at} @ ${name}`;
        if (r.hash !== `#/settings/${at}` || !r.up) { verify(id, false, `${at} shows`, `${r.hash} shows`); continue; }
        verify(id, r.sw <= r.cw, `no horizontal scroll (scrollWidth ≤ ${r.cw})`, `scrollWidth ${r.sw}`);
        verify(`${id} (elements)`, r.nWide === 0, 'nothing in main past the viewport', `${r.nWide} past it: ${r.wide.join('; ')}`);
      }
    } finally {
      await s.browser.close();
    }
  }
}

// ---------------- rings (phase 4): the scrolling tab bar and rail keep room for a focused item's ring and halo ----------------
// The reach: the outline's width and offset, and the halo (a shadow with no blur), of the item focused by keyboard. The
// room: from the item to the edge the box clips at, on every side it is nearest to (the first and last items).
const ringsIn = () => {
  const out = [];
  for (const [sel, item] of [['.settings-tabs', '.settings-tab'], ['.set-rail', '.set-rail-item']]) {
    const box = document.querySelector(`main ${sel}`);
    const items = [...box.querySelectorAll(item)];
    const clips = getComputedStyle(box).overflowX !== 'visible' || getComputedStyle(box).overflowY !== 'visible';
    for (const el of [items[0], items.at(-1)]) {
      el.focus();
      const cs = getComputedStyle(el);
      const shadows = cs.boxShadow.replace(/\([^)]*\)/g, '').split(',').map((s) => s.match(/-?[\d.]+px/g)?.map(parseFloat)).filter((s) => s?.length === 4 && !s[2]);
      const ring = cs.outlineStyle === 'none' ? 0 : parseFloat(cs.outlineWidth) + parseFloat(cs.outlineOffset);
      const reach = Math.max(ring, ...shadows.map((s) => s[3]));
      const r = el.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      const room = Math.min(r.left - b.left, b.right - r.right, r.top - b.top, b.bottom - r.bottom);
      out.push({ what: `${sel} ${el === items[0] ? 'first' : 'last'}`, visible: el.matches(':focus-visible'), ring, reach, room: clips ? room : Infinity });
    }
  }
  return out;
};
async function rings() {
  for (const [theme, width, height] of [['orbit', 3840, 2160], ['orbit', 2560, 1440], ['orbit', 1917, 992], ['arctic', 1917, 992], ['arctic', 1366, 900], ['midnight', 1366, 900], ['daylight', 1917, 992], ['obsidian', 1917, 992]]) {
    const s = await session({ theme, width, height });
    try {
      await visit(s.page, '#/settings/server/general');
      await s.page.keyboard.press('Tab'); // the keyboard: focus shows its ring
      for (const r of await s.page.evaluate(ringsIn)) {
        const id = `S01 ring ${theme} ${width} ${r.what}`;
        verify(`${id} (focused)`, r.visible && r.ring > 0, 'a ring', JSON.stringify(r));
        verify(id, r.room >= r.reach - 0.1, `room for ${r.reach.toFixed(1)}px`, `${r.room.toFixed(1)}px`);
      }
    } finally {
      await s.browser.close();
    }
  }
}

// ---------------- savebar (S03-06, S03-11, phase 4) ----------------
// The save bar coming moves nothing (every layout shift counts, as in the probe), and at the end of the page it covers no
// row and lies over neither the dock, the mini player nor the cast pill (drawn empty here), whichever of them show.
async function savebar() {
  const configs = [
    ['1366×900', { width: 1366, height: 900 }],
    ['1366×900 at Text size Largest', { width: 1366, height: 900, prefs: { textScale: 1.3 } }],
    ['1366×600', { width: 1366, height: 600 }],
    ['390×844 (phone)', { width: 390, height: 844, touch: true }],
    ['390×844 at Text size Largest', { width: 390, height: 844, touch: true, prefs: { textScale: 1.3 } }],
    ['1917×992 (TV)', { width: 1917, height: 992 }],
  ];
  for (const theme of (process.env.THEMES || 'midnight,orbit').split(',')) {
    for (const [name, cfg] of configs) {
      const s = await session({ theme, ...cfg });
      try {
        await s.context.addInitScript(() => {
          window.__shifts = [];
          new PerformanceObserver((l) => {
            for (const e of l.getEntries()) {
              const src = e.sources || [];
              // words: the only thing that moved is the bar's own sentence (see "The longest sentence" below)
              window.__shifts.push({ t: e.startTime, v: e.value, by: src.map((x) => x.node?.className || x.node?.nodeName).join(','), words: src.length > 0 && src.every((x) => x.node?.matches?.('.save-text > span')) });
            }
          }).observe({ type: 'layout-shift', buffered: true });
        });
        // The longest sentence (three sections; then its own words, every field of them changed): nothing moves, the bar is no higher.
        // The sentence itself may move: it is centred in a box as high as the longest one, so a sentence that gains a line
        // is re-centred (half a line up) as its words change. That is the words being rewritten, not the page moving, and it
        // stays (Dallas, 3 Dec 2026: a top-aligned sentence sits off the buttons' middle). A shift whose every source is the
        // sentence is left out here; the bar's box is held to its height below, and any other source still fails.
        {
          const at = `the longest sentence @ ${name}, ${theme}`;
          await visit(s.page, '#/settings/server/playback');
          const room = () => s.page.evaluate(() => document.querySelector('.save-room').getBoundingClientRect().height);
          const h0 = await room();
          const seen = [];
          for (const id of ['playback', 'tasks', 'extras']) {
            await s.page.evaluate((id) => { location.hash = `/settings/server/${id}`; }, id);
            await s.page.waitForTimeout(500);
            const t = await s.page.evaluate(() => performance.now());
            const first = s.page.locator('.server-rows input').first();
            if ((await first.getAttribute('type')) === 'checkbox') await first.evaluate((e) => e.click());
            else await first.fill('61');
            await s.page.waitForTimeout(400);
            seen.push([await room(), await s.page.evaluate((t) => window.__shifts.filter((x) => x.t >= t && !x.words), t)]);
          }
          const said = await s.page.locator('.save-text').innerText();
          verify(`S03-11 ${at}`, said === 'You changed 3 settings in Playback and transcoding, Background tasks and Online extras.' && seen.every(([h, sh]) => Math.abs(h - h0) < 0.6 && !sh.length), `${h0} high, shift 0`, `"${said}" ${JSON.stringify(seen)}`);
          const full = await s.page.evaluate(() => {
            const p = document.querySelector('.save-text');
            p.firstElementChild.textContent = p.dataset.longest;
            return document.querySelector('.save-room').getBoundingClientRect().height;
          });
          verify(`S03-11 ${at} (every field)`, Math.abs(full - h0) < 0.6, `${h0} high`, String(full));
        }
        for (const id of ['general', 'metadata', 'playback', 'casting', 'tasks', 'extras', 'signin', 'downloads']) {
          const at = `${id} @ ${name}, ${theme}`;
          await visit(s.page, `#/settings/server/${id}`);
          const before = await s.page.evaluate(() => [document.querySelector('.server-form').getBoundingClientRect().height, performance.now()]);
          const first = s.page.locator('.server-rows').locator('input').first();
          if ((await first.getAttribute('type')) === 'checkbox') await first.evaluate((e) => e.click());
          else {
            await first.focus();
            await s.page.keyboard.press('End');
            await s.page.keyboard.press((await first.getAttribute('type')) === 'number' ? '1' : 'x');
          }
          await s.page.waitForTimeout(500);
          const after = await s.page.evaluate((t) => ({ on: Boolean(document.querySelector('.save-bar')), h: document.querySelector('.server-form').getBoundingClientRect().height, shifts: window.__shifts.filter((x) => x.t >= t) }), before[1]);
          verify(`S03-11 ${at} (the bar shows)`, after.on, 'a bar', 'none');
          verify(`S03-11 ${at}`, !after.shifts.length && Math.abs(after.h - before[0]) < 0.6, 'layout shift 0, the same height', `${JSON.stringify(after.shifts)} ${before[0]} -> ${after.h}`);
          for (const cls of ['', 'has-mini', 'has-cast', 'has-mini has-cast']) {
            const r = await s.page.evaluate(async (cls) => {
              document.documentElement.classList.remove('has-mini', 'has-cast');
              const on = cls.split(' ').filter(Boolean);
              document.documentElement.classList.add(...on);
              const [mini, pill] = [document.querySelector('.mini'), document.querySelector('.cast-pill')];
              if (mini) mini.hidden = !on.includes('has-mini');
              if (pill) { pill.hidden = !on.includes('has-cast'); pill.style.minHeight = '60px'; pill.style.minWidth = '120px'; }
              for (const el of [document.querySelector('main'), document.scrollingElement]) el.scrollTo({ top: 1e6, behavior: 'instant' });
              await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
              const bar = document.querySelector('.save-bar').getBoundingClientRect();
              const rows = document.querySelector('.server-rows').getBoundingClientRect();
              const over = (el) => { if (!el || !el.checkVisibility()) return null; const b = el.getBoundingClientRect(); return b.height && b.left < bar.right && b.right > bar.left && b.top < bar.bottom - 0.5 && b.bottom > bar.top + 0.5 ? `${el.className} ${Math.round(b.top)}..${Math.round(b.bottom)} bar ${Math.round(bar.top)}..${Math.round(bar.bottom)}` : null; };
              const atEnd = { rows: rows.bottom, bar: bar.top, over: [mini, pill, document.querySelector('#nav .nav-links'), document.querySelector('.orbit-menu')].map(over).filter(Boolean) };
              for (const el of [document.querySelector('main'), document.scrollingElement]) el.scrollTo({ top: 0, behavior: 'instant' });
              await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
              const b = document.querySelector('.save-bar').getBoundingClientRect();
              const over2 = [mini, pill, document.querySelector('#nav .nav-links'), document.querySelector('.orbit-menu')].filter((el) => el && el.checkVisibility()).map((el) => [el.className, el.getBoundingClientRect()]).filter(([, x]) => x.height && x.left < b.right && x.right > b.left && x.top < b.bottom - 0.5 && x.bottom > b.top + 0.5).map(([c, x]) => `${c} ${Math.round(x.top)}..${Math.round(x.bottom)} bar ${Math.round(b.top)}..${Math.round(b.bottom)}`);
              document.documentElement.classList.remove('has-mini', 'has-cast');
              return { ...atEnd, over2 };
            }, cls);
            verify(`S03-06 ${at} ${cls}`, r.rows <= r.bar + 0.5, `the last row above the bar (${Math.round(r.bar)})`, `its bottom at ${Math.round(r.rows)}`);
            verify(`S03-06 ${at} ${cls} (under nothing)`, !r.over.length && !r.over2.length, 'nothing over the bar', [...r.over, ...r.over2].join('; '));
          }
        }
      } finally {
        await s.browser.close();
      }
    }
  }
}

// ---------------- tokens (S00-07, phase 1) ----------------
const REM = { caption: 0.8, meta: 0.85, card: 0.9, body: 0.95 };
/** The spec's T1 table, as pixels for a viewport of `w` px and a root font size of `root` px. */
function expectedFs(w, root) {
  const tv = w >= 1600; // TV block: ≥ 1600 px landscape (every size here is landscape except the phone)
  const phone = w <= 860;
  const page = Math.min(Math.max(1.7 * root, 1.2 * root + 0.02 * w), 2.6 * root);
  if (tv) return { caption: 20, meta: 24, card: 24, body: 24, lead: 28, title: 32, page };
  return {
    caption: REM.caption * root, meta: REM.meta * root, card: REM.card * root, body: REM.body * root,
    lead: (phone ? 1.05 : 1.1) * root, title: (phone ? 1.15 : 1.25) * root, page,
  };
}
async function tokens() {
  const SIZES = [['1366×900', 1366, 900, false], ['390×844', 390, 844, true], ['1920×1080', 1920, 1080, false]];
  for (const theme of THEMES) {
    for (const [name, width, height, touch] of SIZES) {
      const s = await session({ theme, width, height, touch }); // a fresh browser per size: 390 is a touch phone, as in reflow and buttons
      try {
        await visit(s.page, '#/settings');
        const got = await s.page.evaluate(() => {
          const root = parseFloat(getComputedStyle(document.documentElement).fontSize);
          const out = { root, css: document.getElementById('theme-css')?.getAttribute('href') || null, vw: innerWidth };
          for (const k of ['caption', 'meta', 'card', 'body', 'lead', 'title', 'page']) {
            const p = document.createElement('i');
            p.style.cssText = `position:absolute;visibility:hidden;font-size:var(--fs-${k}, 0px)`; // 0px = the token is not defined
            document.body.append(p);
            out[k] = parseFloat(getComputedStyle(p).fontSize);
            p.remove();
          }
          return out;
        });
        verify(`S00-07 ${theme} @ ${name} theme applied`, got.css === `/themes/${theme}/theme.css`, `/themes/${theme}/theme.css`, String(got.css));
        const exp = expectedFs(got.vw, got.root);
        for (const k of Object.keys(exp)) {
          const ok = Math.abs(got[k] - exp[k]) < 0.06;
          verify(`S00-07 ${theme} @ ${name} --fs-${k}`, ok, `${+exp[k].toFixed(2)}px`, got[k] === 0 ? 'not defined' : `${+got[k].toFixed(2)}px`);
        }
      } finally {
        await s.browser.close();
      }
    }
  }
}

// ---------------- buttons (S00-08, S00-09, phase 2) ----------------
const BUTTON_PAGES = [...TABS.flatMap((t) => (SECTIONS[t] ? SECTIONS[t].map((s) => `#/settings/${t}/${s.id}`) : [`#/settings/${t}`])), '#/', '#/item/1', '#/lists', '#/live/recordings'];
/** In the page: heights of every visible .btn by size class. */
const heightsOf = () => {
  const out = { lg: [], md: [], sm: [] };
  for (const el of document.querySelectorAll('.btn')) {
    if (el.classList.contains('btn-icon')) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 1 || r.height <= 1 || getComputedStyle(el).visibility === 'hidden') continue;
    out[el.classList.contains('btn-lg') ? 'lg' : el.classList.contains('btn-sm') ? 'sm' : 'md'].push(Math.round(r.height * 10) / 10);
  }
  return out;
};
/** In the page: the heights of one probe button of each size, so a size no checked page uses is still measured. */
const probeHeights = () => {
  const out = {};
  for (const [k, cls] of [['lg', 'btn btn-lg'], ['md', 'btn'], ['sm', 'btn btn-sm']]) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = cls; b.textContent = 'Probe';
    document.querySelector('main').append(b);
    out[k] = Math.round(b.getBoundingClientRect().height * 10) / 10;
    b.remove();
  }
  return out;
};
/** In the page: every danger-kind button outside a dialog, with its look. */
const dangerLook = (withProbe) => {
  const probe = document.createElement('i');
  probe.style.color = 'var(--danger)';
  document.body.append(probe);
  const danger = getComputedStyle(probe).color;
  probe.remove();
  const out = [];
  // The danger kind itself, outside any dialog (the inline "Delete this recording?" rows use it unless it is an outline).
  if (withProbe) {
    const kind = document.createElement('button');
    kind.type = 'button'; kind.className = 'btn btn-danger'; kind.textContent = 'Probe';
    document.querySelector('main').append(kind);
    const kcs = getComputedStyle(kind);
    out.push({ text: 'btn-danger (probe)', bg: kcs.backgroundColor, color: kcs.color, danger });
    kind.remove();
  }
  for (const el of document.querySelectorAll('.btn-danger')) {
    if (el.closest('dialog')) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 1 || r.height <= 1) continue;
    const cs = getComputedStyle(el);
    out.push({ text: (el.getAttribute('aria-label') || el.textContent).trim().slice(0, 30), bg: cs.backgroundColor, color: cs.color, danger });
  }
  return out;
};
const alpha = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return c === 'transparent' ? 0 : 1; const p = m[1].split(/[ ,/]+/).filter(Boolean); return p.length > 3 ? Number(p[3]) : 1; };
async function buttons() {
  const SIZES = [
    ['mouse 1366×900', { width: 1366, height: 900 }, { lg: 52, md: 44, sm: 36 }],
    ['touch 390×844', { width: 390, height: 844, touch: true }, { lg: 52, md: 44, sm: 44 }],
    ['TV 1920×1080', { width: 1920, height: 1080 }, { lg: 64, md: 56, sm: 48 }],
  ];
  const names = { lg: '.btn-lg', md: '.btn', sm: '.btn-sm' };
  for (const [name, cfg, want] of SIZES) {
    const s = await session(cfg);
    const seen = { lg: new Set(), md: new Set(), sm: new Set() };
    try {
      await visit(s.page, '#/settings/profile');
      const probe = await s.page.evaluate(probeHeights);
      for (const k of Object.keys(seen)) seen[k].add(probe[k]);
      for (const hash of BUTTON_PAGES) {
        await visit(s.page, hash);
        const h = await s.page.evaluate(heightsOf);
        for (const k of Object.keys(seen)) h[k].forEach((v) => seen[k].add(v));
      }
    } finally {
      await s.browser.close();
    }
    for (const k of ['lg', 'md', 'sm']) {
      const got = [...seen[k]].sort((a, b) => a - b);
      const bad = got.filter((v) => Math.abs(v - want[k]) > 0.5);
      verify(`S00-08 ${names[k]} @ ${name}`, bad.length === 0, `${want[k]}px`, `heights ${got.join(', ')}`);
    }
  }
  // S00-09: danger is an outline outside the Confirm dialog.
  const s = await session({});
  const all = [];
  try {
    for (const hash of BUTTON_PAGES) {
      await visit(s.page, hash);
      for (const d of await s.page.evaluate(dangerLook, all.length === 0)) all.push({ ...d, hash: d.text.includes('(probe)') ? '(a .btn-danger outside a dialog)' : hash });
    }
  } finally {
    await s.browser.close();
  }
  verify('S00-09 danger buttons found on the pages', all.length > 0, 'at least one', 'none');
  if (process.env.POLISH_VERBOSE) console.log(`  danger buttons seen: ${all.map((d) => d.hash + ' ' + d.text).join('; ')}`);
  for (const d of all) {
    const ok = alpha(d.bg) === 0 && d.color === d.danger;
    verify(`S00-09 ${d.hash} "${d.text}"`, ok, 'outline: transparent background, --danger text', `background ${d.bg}, text ${d.color === d.danger ? '--danger' : d.color}`);
  }
  await kindsAndBusy();
}
/** In the page: each kind's resting look against its token, and each kind's fill when focused from the keyboard. */
const kindsLook = async () => {
  const tok = (prop, v) => {
    const i = document.createElement('i');
    i.style.setProperty(prop, v);
    document.body.append(i);
    const out = getComputedStyle(i).getPropertyValue(prop);
    i.remove();
    return out;
  };
  const bad = [];
  const eq = (what, got, want) => { if (got !== want) bad.push(`${what} ${got}, want ${want}`); };
  const KINDS = [['secondary', 'var(--surface-3)', 'var(--text)'], ['primary', 'var(--accent-solid)', 'var(--on-accent)'], ['ghost', 'transparent', 'var(--text)'], ['danger', 'transparent', 'var(--danger)'], ['danger-solid', 'var(--danger)', null]];
  for (const [k, bg, fg] of KINDS) {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: `btn btn-${k}`, textContent: 'Probe' });
    b.style.transition = 'none';
    document.querySelector('main').append(b);
    const cs = getComputedStyle(b);
    eq(`${k} fill`, cs.backgroundColor, tok('background-color', bg));
    if (fg) eq(`${k} text`, cs.color, tok('color', fg));
    if (k === 'ghost') eq('ghost border', cs.borderTopColor, tok('border-top-color', 'var(--border-strong)'));
    const rest = cs.backgroundColor;
    b.focus({ focusVisible: true });
    if (getComputedStyle(b).backgroundColor === rest) bad.push(`${k}: the focus does not change the fill`);
    b.disabled = true;
    eq(`${k} disabled`, getComputedStyle(b).opacity, '0.55');
    b.remove();
  }
  return bad;
};
/** In the page: a busy button from both makers: same markup, label kept, same size, a silent ring, presses blocked. */
const busyLook = async () => {
  const [{ html, render }, { Button }, { button }] = await Promise.all([import('/js/ui.js'), import('/js/ui/basics.js'), import('/js/components.js')]);
  const bad = [];
  const box = document.createElement('div');
  document.querySelector('main').append(box);
  let hits = 0;
  for (const size of ['sm', 'md', 'lg']) {
    for (const opt of [{ label: 'Save', icon: 'check' }, { label: 'Save' }, { label: '', icon: 'check', title: 'Save' }, { label: 'Open', href: '#/lists' }, { label: 'Save', attrs: { onClick: () => hits++ } }]) {
      const what = `${size} ${JSON.stringify(opt)}`;
      hits = 0;
      const draw = (busy) => {
        render(null, box);
        render(html`<${Button} ...${opt} size=${size} busy=${busy} onClick=${() => hits++} />`, box);
        return box.firstElementChild;
      };
      const r0 = draw(false).getBoundingClientRect();
      const el = draw(true);
      const r1 = el.getBoundingClientRect();
      if (Math.abs(r0.width - r1.width) > 0.1 || Math.abs(r0.height - r1.height) > 0.1) bad.push(`${what}: ${r0.width}x${r0.height} idle, ${r1.width}x${r1.height} busy`);
      if (el.getAttribute('aria-busy') !== 'true' || el.textContent !== opt.label) bad.push(`${what}: aria-busy ${el.getAttribute('aria-busy')}, text "${el.textContent}"`);
      const ring = el.querySelector('.spinner');
      if (!ring || ring.getAttribute('aria-hidden') !== 'true' || el.querySelector('[role=status]') || el.querySelector('.icon')) bad.push(`${what}: the ring is not a silent stand-in for the icon`);
      const at = location.hash;
      el.click();
      if (hits || location.hash !== at) bad.push(`${what}: a press got through`);
      const { label, ...rest } = opt;
      for (const busy of [true, false]) {
        const norm = (n) => [...n.attributes].map((x) => `${x.name}=${x.value}`).sort().join('|') + n.innerHTML;
        const one = draw(busy);
        const two = button(label, { ...rest, size, busy });
        if (norm(two) !== norm(one)) bad.push(`${what} busy=${busy}: button() draws ${two.outerHTML}, Button ${one.outerHTML}`);
      }
    }
  }
  render(null, box);
  box.remove();
  return bad;
};
/** C1's kinds (the themes without their own button skin) and the Loading state, plus hover and press in Midnight. */
async function kindsAndBusy() {
  for (const theme of ['midnight', 'daylight', 'harbour', 'obsidian']) {
    const s = await session({ theme });
    try {
      await visit(s.page, '#/settings/profile');
      const bad = await s.page.evaluate(kindsLook);
      verify(`C1 kinds @ ${theme}`, !bad.length, "the kind's tokens, a fill change on focus, 0.55 disabled", bad.join('; '));
      if (theme !== 'midnight') continue;
      const busy = await s.page.evaluate(busyLook);
      verify('C1 Loading', !busy.length, 'label kept, aria-busy, same size, a silent ring, presses blocked', busy.join('; '));
      // Pressed with reduced motion (the sessions ask for it): nothing shrinks, the fill darkens. A disabled button: no hover.
      await s.page.evaluate(() => {
        document.querySelector('main').insertAdjacentHTML('afterbegin', '<div id="press-probe" style="position:fixed;z-index:9999;top:200px;left:400px"><button type="button" class="btn" style="transition:none">Press</button> <button type="button" class="btn" disabled style="transition:none">Off</button></div>');
      });
      const of = (i) => s.page.evaluate((n) => { const c = getComputedStyle(document.querySelectorAll('#press-probe .btn')[n]); return { bg: c.backgroundColor, image: c.backgroundImage, transform: c.transform }; }, i);
      const rest = await of(0);
      const offRest = await of(1);
      const point = async (i) => { const b = await s.page.locator('#press-probe .btn').nth(i).boundingBox(); await s.page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); };
      await point(1);
      const off = await of(1);
      verify('C1 disabled has no hover', off.bg === offRest.bg, offRest.bg, off.bg);
      await point(0);
      const over = await of(0);
      verify('C1 hover changes the fill', over.bg !== rest.bg, 'a lighter fill', over.bg);
      await s.page.mouse.down();
      const down = await of(0);
      await s.page.mouse.up();
      verify('C1 pressed, reduced motion', down.transform === 'none' && down.image !== 'none', 'no scale, a darker fill', `${down.transform}, ${down.image}`);
    } finally {
      await s.browser.close();
    }
  }
}

// ---------------- confirm (S00-10, phase 2) ----------------
// A verb; Delete and Remove also name the thing ("Delete playlist", "Remove from Home"); Disconnect, Unsubscribe and Revoke stand alone.
const VERB_THING = /^((Delete|Remove) (?!(it|this|that)\b)\S+|Disconnect|Unsubscribe|Revoke|Sign out)/;
async function confirm() {
  const s = await session({});
  try {
    // The real callers on the Settings tabs: click a row's danger action and read the dialog it opens.
    for (const tab of ['profiles', 'users', 'libraries', 'server/home']) {
      await visit(s.page, `#/settings/${tab}`);
      const opened = await s.page.evaluate(() => {
        const b = [...document.querySelectorAll('main .btn-danger')].find((x) => x.getBoundingClientRect().width > 1 && !x.disabled);
        if (!b) return false;
        b.click();
        return true;
      });
      if (!opened) { verify(`S00-10 ${tab} confirm`, false, 'a danger action on the tab opens a Confirm', 'no danger button on the tab'); continue; }
      await s.page.waitForSelector('dialog[open] .dialog-actions', { timeout: 3000 }).catch(() => {});
      await s.page.waitForTimeout(150);
      const d = await s.page.evaluate(() => {
        const dlg = document.querySelector('dialog[open]');
        if (!dlg) return null;
        const probe = document.createElement('i');
        probe.style.color = 'var(--danger)';
        document.body.append(probe);
        const danger = getComputedStyle(probe).color;
        probe.remove();
        const btns = [...dlg.querySelectorAll('.dialog-actions .btn')];
        const ok = btns[btns.length - 1];
        const cs = ok && getComputedStyle(ok);
        const out = { title: dlg.querySelector('h2')?.textContent || '', label: ok?.textContent.trim() || '', bg: cs?.backgroundColor, danger, focus: document.activeElement?.textContent.trim() || document.activeElement?.getAttribute('aria-label') || document.activeElement?.tagName };
        dlg.close('cancel');
        return out;
      });
      const id = `S00-10 ${tab} "${d?.title}"`;
      if (!d) { verify(`S00-10 ${tab} confirm`, false, 'a Confirm opens', 'no dialog'); continue; }
      verify(`${id} button label`, VERB_THING.test(d.label), 'a verb, and for Delete/Remove the thing ("Delete playlist")', `"${d.label}"`);
      verify(`${id} button look`, alpha(d.bg) === 1 && d.bg === d.danger, 'solid --danger', d.bg);
      verify(`${id} first focus`, d.focus === 'Cancel', 'Cancel focused first', `"${d.focus}" focused`);
      await s.page.waitForTimeout(100);
    }
  } finally {
    await s.browser.close();
  }
}

// ---------------- spinners (S00-11 / S04-03, phase 2) ----------------
// The gallery pages (devtools/gallery-rules.mjs PAGE_ORDER: Home, Library, Title page, Live TV, Settings), as hashes. A spinner is
// .spinner, .spinner-wrap or the router's .page-loading (today it says just "Loading").
async function spinners() {
  const { PAGE_ORDER } = await import('./gallery-rules.mjs');
  const pages = PAGE_ORDER.map((p) => `#${p.replace(/_/g, '/')}`);
  const BOOT = /\/api\/(auth|me|status|profiles|themes|libraries|shell|live\/status|cast\/sessions)(\/|\?|$)/; // the app needs these to draw its frame
  const scan = () => [...document.querySelectorAll('.spinner, .spinner-wrap, .page-loading')].filter((e) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden';
  }).map((e) => {
    const st = e.closest('[role="status"]') || e.querySelector('[role="status"]');
    const label = st ? (st.getAttribute('aria-label') || st.textContent || '').trim() : '';
    return { cls: e.className.split(' ')[0], role: Boolean(st), label };
  });
  let sightings = 0;
  const s = await session({});
  try {
    for (const hash of pages) {
      // Hold every data request so the loading states stay on screen, look, then let the page finish and look again.
      let release;
      const held = new Promise((r) => (release = r));
      const hold = async (route) => { if (BOOT.test(route.request().url())) return route.fallback(); await held; return route.fallback(); };
      await s.page.route(/\/api\//, hold);
      if (s.page.url() !== 'about:blank') await s.page.goto('about:blank');
      await s.page.goto(`${BASE}/${hash}`);
      await s.page.keyboard.press('Escape').catch(() => {});
      await s.page.waitForTimeout(1200);
      const during = await s.page.evaluate(scan);
      release();
      await s.page.waitForTimeout(1500);
      const after = await s.page.evaluate(scan);
      await s.page.unroute(/\/api\//, hold);
      const found = [...during, ...after];
      sightings += found.length;
      const seen = new Set();
      for (const sp of found) {
        const key = `${sp.cls}|${sp.role}|${sp.label}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const bare = /^loading[….\s]*$/i.test(sp.label) || sp.label === '';
        verify(`S00-11 ${hash} .${sp.cls}`, sp.role && !bare, 'role=status and a label naming what it waits for ("Loading episodes")', `${sp.role ? 'role=status' : 'no role=status'}, label "${sp.label}"`);
      }
    }
  } finally {
    await s.browser.close();
  }
  verify('S00-11 spinners seen on the gallery pages', sightings > 0, 'at least one while the pages load', 'none seen');
}

// ---------------- hover (S00-05 / T5, phase 2) ----------------
// A phone has no hover: a tap on a button, a card and a Settings tab must leave the element looking as it did before.
// Taps with a real touch screen (hasTouch, isMobile), stops the click from doing anything, removes focus, lets the transitions
// settle, and compares what the element (and the parts of it a hover restyles) computes before and after.
const LOOK = ['backgroundColor', 'color', 'transform', 'boxShadow', 'textDecorationLine', 'borderTopColor', 'opacity', 'backdropFilter', 'filter'];
async function hover() {
  const cases = [
    { name: 'button', hash: '#/settings/profile/appearance', sel: 'main .btn', parts: [] },
    { name: 'card', hash: '#/', sel: 'main .card', parts: ['.card-art', '.card-play', '.card-title'] },
    { name: 'Settings tab', hash: '#/settings/profile', sel: '.settings-tab:not([aria-current="page"])', parts: [] },
  ];
  for (const theme of ['midnight', 'orbit', 'arctic']) { // the themes carry their own hover looks
    const s = await session({ touch: true, theme });
    try {
      for (const c of cases) await tapCase(s, c, theme);
    } finally {
      await s.browser.close();
    }
  }
}
async function tapCase(s, c, theme) {
  await visit(s.page, c.hash);
  await s.page.evaluate(() => addEventListener('click', (e) => { e.preventDefault(); e.stopImmediatePropagation(); }, true));
  const look = ({ sel, parts, props }) => {
    const el = [...document.querySelectorAll(sel)].find((e) => { const r = e.getBoundingClientRect(); return r.width > 4 && r.height > 4 && getComputedStyle(e).visibility !== 'hidden'; });
    if (!el) return null;
    const out = {};
    for (const [label, node] of [['', el], ...parts.map((p) => [p, el.querySelector(p)])]) {
      if (!node) continue;
      const cs = getComputedStyle(node);
      for (const k of props) out[`${label || 'self'}.${k}`] = cs[k];
    }
    return out;
  };
  const arg = { sel: c.sel, parts: c.parts, props: LOOK };
  const found = await s.page.evaluate(({ sel }) => {
    const el = [...document.querySelectorAll(sel)].find((e) => { const r = e.getBoundingClientRect(); return r.width > 4 && r.height > 4 && getComputedStyle(e).visibility !== 'hidden'; });
    if (!el) return null;
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + Math.min(r.height / 2, 40), hover: matchMedia('(hover: hover) and (pointer: fine)').matches };
  }, arg);
  if (!found) { verify(`S00-05 ${theme} ${c.name}`, false, `a ${c.name} on ${c.hash} to tap`, 'none found'); return; }
  verify(`S00-05 ${theme} ${c.name} device`, !found.hover, 'the touch session matches no (hover: hover) and (pointer: fine)', 'it does');
  await s.page.waitForTimeout(400);
  const before = await s.page.evaluate(look, arg);
  await s.page.touchscreen.tap(found.x, found.y);
  await s.page.waitForTimeout(100);
  await s.page.evaluate(() => document.activeElement?.blur());
  await s.page.waitForTimeout(900);
  const after = await s.page.evaluate(look, arg);
  const diff = Object.keys(before).filter((k) => before[k] !== after[k]).map((k) => `${k} ${before[k]} -> ${after[k]}`);
  verify(`S00-05 ${theme} ${c.name} after a tap`, diff.length === 0, 'no hover look left on the element', diff.slice(0, 3).join('; '));
}

// ---------------- run ----------------
const RUN = { reflow, rings, savebar, tokens, buttons, confirm, spinners, hover };
let crashed = null;
try {
  await savePrefs();
  for (const leg of legs) {
    try {
      await RUN[leg]();
    } catch (e) {
      failures++;
      total++;
      console.log(`${leg} · the leg runs to the end · it stopped: ${String(e.message || e).split('\n')[0]}`);
    }
  }
} catch (e) {
  crashed = e;
} finally {
  await restorePrefs();
}
if (crashed) {
  console.log(`polish-host stopped: ${String(crashed.message || crashed).split('\n')[0]}`);
  process.exit(1);
}
const scope = Number.isFinite(phase) ? `phase ≤ ${phase}` : 'all phases';
console.log(`polish-host: ${legs.join(', ') || 'no legs due'} (${scope}): ${total - failures}/${total} checks passed${failures ? `, ${failures} failed` : ''}`);
process.exit(failures ? 1 : 0);
