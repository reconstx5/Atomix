// Frame probe: the Polish build's speed gate (moved from the spike). One run = a fresh Chromium (Edge via the shim),
// 1366x900, Orbit, full motion, 4x CPU, Settings fixtures answering, keys 150 ms apart. A run is one discarded warm-up
// pass of every chosen set, then the measured pass, in the same browser.
//   BASE=http://localhost:8811 NODE_PATH=C:/Users/dalla/atomix-devtools/shim/node_modules \
//     node devtools/frame-probe.mjs --sets home,layout --runs 3 --out runs.jsonl --save home.json
//   BASE=http://localhost:8820 node devtools/frame-probe.mjs --sets home --runs 3 --compare home.json
// Sets: home, settings-today, sections, rail, typing, layout (default: all). A set whose selectors are not on the page
// reports "n/a": the new Settings layout is detected by `.set-rail a`, its section by `.set-sec`, its save bar by
// `.save-bar` (the spike's names; change SEL when Phase 1 settles them).
// Figures: dropped = sum(round(gap/16.67)-1) over rAF gaps; long tasks; key = keydown to the frame after, in ms.
// --runs N (3)   --out file.jsonl (one line per run; default stdout)   --save file.json ({ sets, summary, runs })
// --compare base.json: PASS/FAIL per figure against the README Budgets table; exit 1 if any FAIL.
//   Home walks: long tasks <= baseline; every other walk: 0. A figure that is missing (set n/a, crashed, timed out, not
//   a number) is a FAIL when the baseline has it or the set is named in --require a,b (n/a only when both sides lack it).
//   Home Right is also a FAIL when its row or card count differs from the baseline ("data differs").
// --run new.json: with --compare, judge a saved run file ({summary, runs} from --save) instead of measuring; no browser, no BASE.
// --require sets (comma list): sets that must produce figures on the build under test.
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';

const BASE = process.env.BASE;
const RUNFILE = process.argv.includes('--run') ? process.argv[process.argv.indexOf('--run') + 1] : null;
if (!RUNFILE && (!BASE || /:8787\b/.test(BASE))) {
  console.error("Set BASE to the dev Atomix (not the live server on :8787). This probe changes the profile's accent, glass and text scale for the run, then restores them.");
  process.exit(2);
}
const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(`--${name}`); return i < 0 ? dflt : args[i + 1]; };
const ALL = ['home', 'settings-today', 'sections', 'rail', 'typing', 'layout'];
const SETS = opt('sets', ALL.join(',')).split(',').map((s) => s.trim()).filter(Boolean);
for (const s of SETS) if (!ALL.includes(s)) { console.error(`Unknown set "${s}" (${ALL.join(', ')})`); process.exit(2); }
const RUNS = Number(opt('runs', 3));
const OUT = opt('out');
const SAVE = opt('save');
const COMPARE = opt('compare');
const REQUIRE = opt('require', '').split(',').map((x) => x.trim()).filter(Boolean);
for (const s of REQUIRE) if (!ALL.includes(s)) { console.error(`Unknown --require set "${s}"`); process.exit(2); }
const VERBOSE = args.includes('--verbose'); // progress per set on stderr

// lib.mjs reads BASE when it loads (and defaults to :8787), so import it only after the check above.
let open, routeSettings;
if (!RUNFILE) {
  ({ open } = await import('./lib.mjs'));
  ({ routeSettings } = await import('./settings-fixtures.mjs'));
}

const KEY_GAP = 150; // ms between presses: a remote tapped briskly
const SEL = { rail: '.set-rail a', section: '.set-sec', saveBar: '.save-bar' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const median = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
const NA = 'n/a';
const rnd = (x) => (x == null ? null : Math.round(x));

async function oneRun() {
  const { browser, context, page, errors } = await open({ width: 1366, height: 900, theme: 'orbit', serviceWorkers: 'block' });
  const before = (await (await context.request.get(`${BASE}/api/me`)).json()).profile.prefs || {};
  const status = await (await context.request.get(`${BASE}/api/status`)).json();
  await context.request.patch(`${BASE}/api/me`, { data: { prefs: { accent: null, glass: 'tinted', textScale: 1 } } });
  try {
    await context.addInitScript(({ id }) => {
      try { sessionStorage.setItem('atomix-gate', JSON.stringify({ profileId: id, lastActive: Date.now() })); } catch {}
      const P = window.__probe = { frames: [], long: [], keys: [], on: false, shifts: [] };
      new PerformanceObserver((l) => { if (P.on) for (const e of l.getEntries()) P.long.push(e.duration); }).observe({ type: 'longtask', buffered: false });
      // every layout shift counts, whatever hadRecentInput says
      new PerformanceObserver((l) => { for (const e of l.getEntries()) P.shifts.push({ t: e.startTime, v: e.value }); }).observe({ type: 'layout-shift', buffered: true });
      const loop = (t) => { if (P.on) P.frames.push(t); requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
      addEventListener('keydown', (e) => { if (!P.on) return; const t0 = e.timeStamp; requestAnimationFrame(() => setTimeout(() => P.keys.push(performance.now() - t0), 0)); }, true);
    }, { id: status.profile.id });
    await routeSettings(page);
    let apiRequests = 0;
    page.on('request', (r) => { if (/\/api\//.test(r.url()) && !/\/api\/cast\/sessions\/current/.test(r.url())) apiRequests++; }); // the app's own 5 s cast poll, on every page, aside
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });

    /** Go to a hash and wait for the `ready` selector; false if it never shows. */
    async function load(hash, ready, timeout = 20000) {
      await page.goto('about:blank'); // a hash-only goto keeps the old document (and its layout shifts); always start a fresh one
      await page.goto(`${BASE}/${hash}`);
      await page.keyboard.press('Escape').catch(() => {});
      try { await page.waitForSelector(ready, { timeout }); } catch { return false; }
      await sleep(1500);
      return true;
    }
    const has = (sel) => page.evaluate((s) => !!document.querySelector(s), sel);
    /** Time from the address change to two frames after `ready` = [selector, text pattern or null] is on the page; null after 8 s. (No eval: the page's CSP forbids it.) */
    const switchTo = (hash, ready) => page.evaluate(([hash, [sel, re]]) => new Promise((resolve) => {
      const t0 = performance.now();
      const check = () => {
        if ([...document.querySelectorAll(sel)].some((el) => !re || new RegExp(re, 'i').test(el.textContent))) requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now() - t0)));
        else if (performance.now() - t0 > 8000) resolve(null);
        else requestAnimationFrame(check);
      };
      location.hash = hash.slice(1);
      requestAnimationFrame(check);
    }), [hash, ready]);
    async function measured(fn) {
      await page.evaluate(() => { const P = window.__probe; P.frames = []; P.long = []; P.keys = []; P.on = true; });
      const req0 = apiRequests;
      await fn();
      await sleep(400);
      const r = await page.evaluate(() => { const P = window.__probe; P.on = false; return { frames: P.frames, long: P.long, keys: P.keys }; });
      let dropped = 0;
      for (let i = 1; i < r.frames.length; i++) dropped += Math.max(0, Math.round((r.frames[i] - r.frames[i - 1]) / 16.67) - 1);
      return { dropped, longTasks: r.long.length, longMs: Math.round(r.long.reduce((a, b) => a + b, 0)), keyMedian: r.keys.length ? Math.round(median(r.keys)) : null, keyMax: Math.round(Math.max(0, ...r.keys)), requests: apiRequests - req0 };
    }
    async function walk(focusSel, key, n) {
      const start = (typeof focusSel === "string" ? page.locator(focusSel) : focusSel).first();
      // a screen that redraws just after loading can drop the focus: set it again until it stays
      for (let tries = 0; tries < 5; tries++) {
        await start.focus();
        await sleep(300);
        if (await start.evaluate((el) => el === document.activeElement)) break;
      }
      return measured(async () => { for (let i = 0; i < n; i++) { await page.keyboard.press(key); await sleep(KEY_GAP); } });
    }
    const focusName = () => page.evaluate(() => { const a = document.activeElement; return (a?.getAttribute('aria-label') || a?.textContent || '').trim().slice(0, 30); });
    const mark = () => page.evaluate(() => performance.now());
    /** Layout-shift sum since `from` (a performance.now() mark in the page); every entry counts. */
    const shiftSince = (from) => page.evaluate((f) => Math.round(window.__probe.shifts.filter((s) => s.t >= f).reduce((a, s) => a + s.v, 0) * 10000) / 10000, from);
    const sectionReady = (name) => [`${SEL.section} h2`, name];
    const NEW = () => has(SEL.rail);

    const SECTION_PAIRS = [
      ['profile', ['#/settings/profile/appearance', 'appearance'], ['#/settings/profile/playback', 'playback']],
      ['server', ['#/settings/server/general', 'general'], ['#/settings/server/downloads', 'downloads']],
    ];
    const TODAY_OUT = ['#/settings/profiles', ['.settings-content button', null]];
    const TODAY_BACK = ['#/settings/profile', ['.settings-content .accent-swatch', null]];

    const sets = {
      async home() {
        if (!(await load('#/', '.home-rows .row a.card'))) return NA;
        const out = {};
        const first = '.home-rows .row a.card';
        out.downWalk = await walk(first, 'ArrowDown', 10); out.downEnd = await focusName();
        await page.evaluate(() => document.querySelector('.home-rows')?.scrollTo(0, 0));
        // along a row: the first row with 8 or more cards (the first row can be a short one, such as On now)
        const rows = await page.evaluate(() => [...document.querySelectorAll('.home-rows .row')].map((r) => r.querySelectorAll('a.card').length));
        const at = Math.max(0, rows.findIndex((n) => n >= 8));
        out.rightRow = at + 1; out.rightCards = rows[at];
        out.rightRowName = await page.locator('.home-rows .row').nth(at).locator('h2, h3').first().textContent().catch(() => null);
        out.rightWalk = await walk(page.locator('.home-rows .row').nth(at).locator('a.card'), 'ArrowRight', 10); out.rightEnd = await focusName();
        return out;
      },
      async 'settings-today'() {
        const out = {};
        if (!(await load('#/settings/profile', 'main h1'))) return NA;
        if (await NEW()) {
          if (!(await load('#/settings/profile/appearance', '.accent-swatch', 8000))) return NA;
        } else if (!(await has('.accent-swatch'))) return NA;
        // the tab switch is the same two presses in both layouts
        out.switch = []; out.switchBack = [];
        for (let i = 0; i < 5; i++) {
          out.switch.push(rnd(await switchTo(...TODAY_OUT))); await sleep(800);
          out.switchBack.push(rnd(await switchTo(...TODAY_BACK))); await sleep(800);
        }
        out.switchFrames = await measured(async () => { for (const t of [TODAY_OUT, TODAY_BACK]) { await switchTo(...t); await sleep(600); } });
        out.switchMedian = median(out.switch); out.switchBackMedian = median(out.switchBack);
        out.accentWalk = await walk('.accent-swatch', 'ArrowRight', 9); out.accentEnd = await focusName();
        out.rowWalk = await walk('.accent-swatch', 'ArrowDown', 15); out.rowEnd = await focusName();
        return out;
      },
      async sections() {
        if (!(await load('#/settings/profile/appearance', 'main h1', 8000)) || !(await NEW())) return NA;
        const out = {};
        for (const [tab, [h1, n1], [h2, n2]] of SECTION_PAIRS) {
          if (!(await load(h1, SEL.section, 8000))) { out[tab] = NA; continue; }
          const there = [], back = [];
          const req0 = apiRequests;
          for (let i = 0; i < 5; i++) {
            there.push(rnd(await switchTo(h2, sectionReady(n2)))); await sleep(800);
            back.push(rnd(await switchTo(h1, sectionReady(n1)))); await sleep(800);
          }
          const requests = apiRequests - req0;
          const frames = await measured(async () => { for (const [h, n] of [[h2, n2], [h1, n1]]) { await switchTo(h, sectionReady(n)); await sleep(600); } });
          out[tab] = { there, back, thereMedian: median(there), backMedian: median(back), longTasks: frames.longTasks, dropped: frames.dropped, requests: requests + frames.requests };
        }
        return out;
      },
      async rail() {
        if (!(await load('#/settings/profile/appearance', SEL.rail, 8000))) return NA;
        const w = await walk(SEL.rail, 'ArrowDown', 8);
        return { railWalk: w, railEnd: await focusName() };
      },
      async typing() {
        let field = page.getByLabel('Server name', { exact: true });
        if (!(await load('#/settings/server', 'main h1')) || !(await field.count())) {
          if (!(await load('#/settings/server/general', 'main h1', 8000))) return NA;
          field = page.getByLabel('Server name', { exact: true });
          if (!(await field.count())) return NA;
        }
        await field.first().focus();
        await sleep(300);
        const w = await measured(async () => { for (let i = 0; i < 20; i++) { await page.keyboard.press(i % 2 ? 'b' : 'a'); await sleep(KEY_GAP); } });
        await page.reload(); // typed text is never saved
        return { typing: w };
      },
      async layout() {
        const out = {};
        if (!(await load('#/settings/profile', 'main h1'))) return NA;
        out.load = await shiftSince(0);
        let m;
        if (await NEW()) {
          const [, [h1, n1], [h2, n2]] = SECTION_PAIRS[0];
          await load(h1, SEL.section);
          m = await mark(); await switchTo(h2, sectionReady(n2)); await sleep(1000); out.switchTo = await shiftSince(m);
          m = await mark(); await switchTo(h1, sectionReady(n1)); await sleep(1000); out.switchBack = await shiftSince(m);
        } else {
          m = await mark(); await switchTo(...TODAY_OUT); await sleep(1000); out.switchTo = await shiftSince(m);
          m = await mark(); await switchTo(...TODAY_BACK); await sleep(1000); out.switchBack = await shiftSince(m);
        }
        // the save bar showing: a change in Server name, new layout only
        out.saveBar = NA;
        if ((await NEW()) && (await load('#/settings/server/general', 'main h1', 8000))) {
          const f = page.getByLabel('Server name', { exact: true });
          if (await f.count()) {
            await f.first().focus(); await sleep(300);
            m = await mark(); await page.keyboard.press('x'); await sleep(1200);
            if (await has(SEL.saveBar)) out.saveBar = await shiftSince(m);
            await page.reload();
          }
        }
        return out;
      },
    };

    async function pass() {
      const res = {};
      for (const s of SETS) { if (VERBOSE) console.error(`${new Date().toISOString().slice(11, 19)} ${s}`); try { res[s] = await sets[s](); } catch (e) { res[s] = { error: String(e).slice(0, 200) }; } }
      return res;
    }
    await pass(); // warm-up, discarded
    const result = await pass();
    result.errors = errors.slice(0, 5);
    return result;
  } finally {
    // put the profile's own values back (lib.open sets theme and reduceMotion for every check)
    await context.request.patch(`${BASE}/api/me`, { data: { prefs: { accent: before.accent ?? null, glass: before.glass ?? 'tinted', textScale: before.textScale ?? 1 } } }).catch(() => {});
    await browser.close();
  }
}

// ---- summary: the median of every number across runs, in the shape of one run (raw lists stay in the runs) ----
function summarise(runs) {
  const walk = (vals) => {
    const v = vals.filter((x) => x !== undefined);
    if (!v.length) return NA;
    if (v.every((x) => typeof x === 'number' || x === null)) return median(v);
    if (v.every((x) => typeof x === 'string')) return v[0];
    if (v.every((x) => Array.isArray(x))) return undefined;
    if (v.every((x) => x && typeof x === 'object')) {
      const o = {};
      for (const k of new Set(v.flatMap((x) => Object.keys(x)))) { const r = walk(v.map((x) => x[k])); if (r !== undefined) o[k] = r; }
      return o;
    }
    return v.find((x) => x !== NA) ?? NA;
  };
  const out = {};
  for (const s of SETS) out[s] = walk(runs.map((r) => r[s]));
  return out;
}
const spread = (runs, pick) => { const v = runs.map(pick).filter((x) => typeof x === 'number'); return v.length ? Math.max(...v) - Math.min(...v) : null; };

// ---- the README Budgets table, as PASS/FAIL lines ----
const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
const hasFig = (x) => x !== undefined && x !== null && x !== NA && !(typeof x === 'object' && 'error' in x);
function compare(cur, base, runs, sets, require) {
  const lines = [];
  const say = (ok, name, detail) => lines.push(`${ok ? 'PASS' : 'FAIL'} ${name}: ${detail}`);
  /** A figure must be a number to pass (null, undefined, "n/a" and NaN never do). */
  const lim = (name, v, ok, detail) => say(isNum(v) && ok, name, isNum(v) ? detail : `no figure (${v === null ? 'timed out' : String(v)}), ${detail}`);
  /** A missing figure is a FAIL when it is required or the baseline has it; informational only when both sides lack it. */
  const miss = (set, name, baseHas, why) => {
    if (require.includes(set) || baseHas) lines.push(`FAIL ${name}: no figure (${why}), ${require.includes(set) ? 'required' : 'the baseline has it'}`);
    else lines.push(`n/a  ${name}`);
  };
  const why = (c) => (c && typeof c === 'object' && c.error ? `crashed: ${c.error}` : 'n/a');
  // longLimit 'baseline': long tasks <= the baseline's (Home); otherwise 0
  const walkCheck = (set, name, c, b, longLimit) => {
    if (!hasFig(c)) return miss(set, name, hasFig(b), why(c));
    if (!hasFig(b)) return lines.push(`n/a  ${name} (no baseline figure)`);
    lim(`${name} dropped`, c.dropped, isNum(b.dropped) && c.dropped <= b.dropped + 2, `${c.dropped}, limit ${b.dropped + 2} (baseline ${b.dropped} + 2)`);
    const ll = longLimit === 'baseline' ? b.longTasks : 0;
    lim(`${name} long tasks`, c.longTasks, isNum(ll) && c.longTasks <= ll, `${c.longTasks}, limit ${ll}${longLimit === 'baseline' ? ' (baseline)' : ''}`);
    lim(`${name} key median`, c.keyMedian, c.keyMedian <= 50, `${c.keyMedian} ms, limit 50`);
  };
  // a required set that is not in this run at all must not pass vacuously
  for (const s of require) if (!sets.includes(s)) say(false, `${s} (required)`, 'not in the sets of this run');
  // a set that produced no figures in some runs but not all
  for (const s of sets) {
    const bad = runs.filter((r) => !hasFig(r[s])).length;
    if (bad && bad < runs.length) say(false, `${s} runs`, `${bad} of ${runs.length} runs produced no figures`);
  }
  if (sets.includes('home')) {
    const h = cur.home, bh = base.home;
    if (!hasFig(h)) miss('home', 'home walks', hasFig(bh), why(h));
    else {
      walkCheck('home', 'home down walk', h.downWalk, bh?.downWalk, 'baseline');
      walkCheck('home', 'home right walk', h.rightWalk, bh?.rightWalk, 'baseline');
      if (hasFig(bh)) {
        const same = h.rightRow === bh.rightRow && h.rightCards === bh.rightCards && (bh.rightRowName === undefined || h.rightRowName === bh.rightRowName);
        const nm = (o) => (o.rightRowName ? ` "${o.rightRowName}"` : '');
        say(same, 'home right row (data)', same ? `row ${h.rightRow}${nm(h)}, ${h.rightCards} cards` : `data differs: row ${h.rightRow}${nm(h)} ${h.rightCards} cards vs baseline row ${bh.rightRow}${nm(bh)} ${bh.rightCards} cards`);
      }
    }
  }
  if (sets.includes('settings-today')) {
    const t = cur['settings-today'], bt = base['settings-today'];
    if (!hasFig(t)) miss('settings-today', 'settings-today', hasFig(bt), why(t));
    else {
      if (isNum(t.switchMedian) || isNum(bt?.switchMedian)) {
        const sp = spread(runs, (r) => r['settings-today']?.switchMedian) ?? 0;
        const spb = spread(runs, (r) => r['settings-today']?.switchBackMedian) ?? 0;
        const timedOut = runs.some((r) => hasFig(r['settings-today']) && [...(r['settings-today'].switch || []), ...(r['settings-today'].switchBack || [])].some((x) => !isNum(x)));
        say(!timedOut, 'settings tab switch completed', timedOut ? 'a switch timed out (8 s) in at least one run' : 'every switch finished');
        if (isNum(bt?.switchMedian)) {
          lim('settings tab switch out', t.switchMedian, t.switchMedian <= bt.switchMedian + sp, `${t.switchMedian} ms, limit ${bt.switchMedian} + spread ${sp}`);
          lim('settings tab switch back', t.switchBackMedian, t.switchBackMedian <= bt.switchBackMedian + spb, `${t.switchBackMedian} ms, limit ${bt.switchBackMedian} + spread ${spb}`);
          const bl = bt.switchFrames?.longTasks, cl = t.switchFrames?.longTasks;
          lim('settings tab switch long tasks', cl, isNum(bl) && cl <= bl, `${cl}, limit ${bl} (baseline)`);
        } else lines.push('n/a  settings tab switch (no baseline figure)');
      }
      walkCheck('settings-today', 'accent walk', t.accentWalk, bt?.accentWalk);
      walkCheck('settings-today', 'row walk', t.rowWalk, bt?.rowWalk);
    }
  }
  if (sets.includes('sections')) {
    for (const tab of ['profile', 'server']) {
      const c = hasFig(cur.sections) ? cur.sections[tab] : cur.sections;
      const bc = hasFig(base.sections) ? base.sections[tab] : undefined;
      if (!hasFig(c)) { miss('sections', `section switch ${tab}`, hasFig(bc), why(c)); continue; }
      const timedOut = runs.some((r) => hasFig(r.sections?.[tab]) && [...r.sections[tab].there, ...r.sections[tab].back].some((x) => !isNum(x)));
      say(!timedOut, `section switch ${tab} completed`, timedOut ? 'a switch timed out (8 s)' : 'every switch finished');
      lim(`section switch ${tab} there`, c.thereMedian, c.thereMedian <= 60, `${c.thereMedian} ms, limit 60`);
      lim(`section switch ${tab} back`, c.backMedian, c.backMedian <= 200, `${c.backMedian} ms, limit 200`);
      lim(`section switch ${tab} long tasks`, c.longTasks, c.longTasks === 0, `${c.longTasks}, limit 0`);
      lim(`section switch ${tab} requests`, c.requests, c.requests === 0, `${c.requests}, limit 0`);
    }
  }
  if (sets.includes('rail')) {
    const r = cur.rail;
    if (!hasFig(r)) miss('rail', 'rail walk', hasFig(base.rail), why(r)); else walkCheck('rail', 'rail walk', r.railWalk, { dropped: 0 });
  }
  if (sets.includes('typing')) {
    const w = hasFig(cur.typing) ? cur.typing.typing : null;
    if (!hasFig(w)) miss('typing', 'typing', hasFig(base.typing), why(cur.typing));
    else {
      lim('typing key-to-paint median', w.keyMedian, w.keyMedian <= 50, `${w.keyMedian} ms, limit 50`);
      lim('typing long tasks', w.longTasks, w.longTasks === 0, `${w.longTasks}, limit 0`);
    }
  }
  if (sets.includes('layout')) {
    const l = cur.layout;
    if (!hasFig(l)) miss('layout', 'layout', hasFig(base.layout), why(l));
    else {
      for (const [k, name] of [['load', 'settings load'], ['switchTo', 'switch out'], ['switchBack', 'switch back']]) lim(`layout shift ${name}`, l[k], l[k] <= 0.02, `${l[k]}, limit 0.02`);
      if (!isNum(l.saveBar)) miss('layout', 'layout shift save bar', isNum(base.layout?.saveBar), 'n/a');
      else lim('layout shift save bar', l.saveBar, l.saveBar === 0, `${l.saveBar}, limit 0`);
    }
  }
  return lines;
}

let allRuns, summary, runSets = SETS;
if (RUNFILE) {
  ({ runs: allRuns, summary } = JSON.parse(readFileSync(RUNFILE, 'utf8')));
  runSets = Object.keys(summary);
} else {
  allRuns = [];
  if (OUT) writeFileSync(OUT, '');
  for (let i = 0; i < RUNS; i++) {
    const r = await oneRun();
    allRuns.push(r);
    const line = JSON.stringify({ run: i + 1, ...r });
    if (OUT) appendFileSync(OUT, line + '\n'); else console.log(line);
  }
  summary = summarise(allRuns);
  console.log(JSON.stringify({ summary }));
  if (SAVE) writeFileSync(SAVE, JSON.stringify({ sets: SETS, base: BASE, summary, runs: allRuns }, null, 1));
}
if (COMPARE) {
  const base = JSON.parse(readFileSync(COMPARE, 'utf8'));
  const lines = compare(summary, base.summary, allRuns, runSets, REQUIRE);
  console.log(lines.join('\n'));
  process.exit(lines.some((l) => l.startsWith('FAIL')) ? 1 : 0);
}
