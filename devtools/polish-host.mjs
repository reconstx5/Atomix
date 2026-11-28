// Host checks for the v0.31 polish plan (system.md Checks table S00-07..S00-11, S01-06, S04-03), built once and run at
// every phase. Each leg is a check of the spec's values; a leg tagged for a later phase fails until that phase has
// built what it measures, so `--phase N` runs only the legs due by phase N.
//   BASE=http://localhost:8820 node devtools/polish-host.mjs [leg ...] [--phase N]
// Legs (phase tag): reflow 0 (S01-06), tokens 1 (S00-07), buttons 2 (S00-08, S00-09), confirm 2 (S00-10), spinners 2
// (S00-11 / S04-03). No legs named = all of them; no --phase = every phase.
// Failures print one line `ID · expected · actual`; passes are quiet except the final summary line. Exit 1 on a
// failure (2 on a bad command line or BASE).
// Settings pages are answered by settings-fixtures.mjs (made-up data, writes answered locally). The only write that
// reaches the server is PATCH /api/me (theme, reduceMotion, textScale); the profile's values are put back at the end.
// Needs Playwright through NODE_PATH (see devtools/README.md). Never runs against the live server on :8787.

const LEGS = { reflow: 0, tokens: 1, buttons: 2, confirm: 2, spinners: 2 };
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
  await page.waitForFunction(() => !/Loading…|Looking for devices…/.test(document.querySelector('main')?.innerText || ''), null, { timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(500);
}

// Today's Settings tabs, in the order of public/js/settings-rules.js (the admin sees all nine).
const TABS = ['profile', 'profiles', 'dashboard', 'libraries', 'users', 'plugins', 'live', 'activity', 'server'];
const THEMES = ['orbit', 'arctic', 'arctic-side', 'midnight', 'daylight', 'harbour', 'obsidian'];

// ---------------- reflow (S01-06, phase 0) ----------------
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
  return { sw: doc.scrollWidth, cw: vw, tab: document.querySelector('.settings-tab[aria-current="page"]')?.getAttribute('href')?.split('/').pop() || null, wide: wide.slice(0, 3), nWide: wide.length };
};

async function reflow() {
  const configs = [
    ['390×844 (phone)', { width: 390, height: 844, touch: true }],
    // 200% browser zoom on 1366×900 = a 683×450 CSS viewport at device scale factor 2 (CDP Emulation.setDeviceMetricsOverride).
    ['1366×900 at 200% zoom', { width: 1366, height: 900, zoom: true }],
    ['1366×900 at Text size Largest', { width: 1366, height: 900, prefs: { textScale: 1.3 } }],
    ['390×844 at Text size Largest', { width: 390, height: 844, touch: true, prefs: { textScale: 1.3 } }],
  ];
  for (const [name, cfg] of configs) {
    const s = await session(cfg);
    try {
      if (cfg.zoom) {
        const cdp = await s.context.newCDPSession(s.page);
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 683, height: 450, deviceScaleFactor: 2, mobile: false });
      }
      for (const tab of TABS) {
        // Phase 4 (P4-2, the new Settings layout) owns these two. Today: Dashboard table 402px in a 358px panel at 390; Users at Largest/390.
        if (tab === 'dashboard' || tab === 'users' ? phase < 4 : false) continue;
        await visit(s.page, `#/settings/${tab}`);
        const r = await s.page.evaluate(hereIn);
        const id = `S01-06 ${tab} @ ${name}`;
        if (r.tab !== tab) { verify(id, false, `the ${tab} tab shows`, `tab "${r.tab}" shows`); continue; }
        verify(id, r.sw <= r.cw, `no horizontal scroll (scrollWidth ≤ ${r.cw})`, `scrollWidth ${r.sw}`);
        verify(`${id} (elements)`, r.nWide === 0, 'nothing in main past the viewport', `${r.nWide} past it: ${r.wide.join('; ')}`);
      }
    } finally {
      await s.browser.close();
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
const BUTTON_PAGES = [...TABS.map((t) => `#/settings/${t}`), '#/', '#/item/1', '#/lists', '#/live/recordings'];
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
  for (const el of document.querySelectorAll('.btn-danger, .btn.danger, .btn-ghost.danger')) {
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
}

// ---------------- confirm (S00-10, phase 2) ----------------
// A verb; Delete and Remove also name the thing ("Delete playlist", "Remove from Home"); Disconnect, Unsubscribe and Revoke stand alone.
const VERB_THING = /^((Delete|Remove) (?!(it|this|that)\b)\S+|Disconnect|Unsubscribe|Revoke|Sign out)/;
async function confirm() {
  const s = await session({});
  try {
    // The real callers on the Settings tabs: click a row's danger action and read the dialog it opens.
    for (const tab of ['profiles', 'users', 'libraries', 'server']) {
      await visit(s.page, `#/settings/${tab}`);
      const opened = await s.page.evaluate(() => {
        const b = [...document.querySelectorAll('main .btn.danger, main .btn-danger')].find((x) => x.getBoundingClientRect().width > 1 && !x.disabled);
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

// ---------------- run ----------------
const RUN = { reflow, tokens, buttons, confirm, spinners };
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
