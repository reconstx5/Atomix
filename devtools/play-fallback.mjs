// The player's fallback to converting (v0.32): when the browser can't decode a remuxed or direct stream, the player asks
// the server to convert instead, and every later stream for that title (a seek, an audio or quality change) stays
// converted. Before, the next seek asked for a remux again, which failed with "Couldn't play this" (both error lines
// "Remuxing"). A browser that can't decode a stream it said it could (an HEVC 10-bit file on some Windows PCs) is
// stood in for by answering every remux or direct stream with HEVC, which Chromium can't play at all.
//   BASE=http://localhost:8811 node devtools/play-fallback.mjs [episodeId]   (default: the first episode of the dev show)
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { open, check, failed, BASE } from './lib.mjs';

if (/:8787\b/.test(BASE)) {
  console.error('Set BASE to a dev Atomix (not the live server on :8787).');
  process.exit(2);
}
const dir = mkdtempSync(path.join(tmpdir(), 'atomix-fallback-'));
const hevc = path.join(dir, 'hevc.mp4');
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=24', '-t', '5', '-c:v', 'libx265', '-preset', 'ultrafast', '-tag:v', 'hvc1', '-movflags', 'frag_keyframe+empty_moov', hevc], { stdio: 'ignore' });
const unplayable = readFileSync(hevc);

const { browser, context, page } = await open({ width: 1366, height: 900 });
let id = process.argv[2];
if (!id) {
  const shows = await (await context.request.get(`${BASE}/api/search?q=harbour`)).json();
  const seasons = await (await context.request.get(`${BASE}/api/items/${shows.shows[0].id}/children`)).json();
  const episodes = await (await context.request.get(`${BASE}/api/items/${(seasons.items || seasons)[0].id}/children`)).json();
  id = (episodes.items || episodes)[0].id;
}
const status = await (await context.request.get(`${BASE}/api/status`)).json();
await context.addInitScript(({ pid }) => { try { sessionStorage.setItem('atomix-gate', JSON.stringify({ profileId: pid, lastActive: Date.now() })); } catch {} }, { pid: status.profile?.id });

const asked = []; // { force, mode } per playback request
const modes = new Map(); // stream path → mode
page.on('response', async (r) => {
  if (!/\/api\/items\/\d+\/playback$/.test(r.url())) return;
  try {
    const j = await r.json();
    modes.set(j.url, j.mode);
    asked.push({ force: JSON.parse(r.request().postData() || '{}').forceTranscode === true, mode: j.mode });
  } catch {}
});
await context.route(/\/api\/(stream\/|items\/\d+\/file)/, async (route) => {
  const u = new URL(route.request().url()).pathname;
  for (let i = 0; i < 40 && !modes.has(u) && !u.endsWith('/file'); i++) await new Promise((r) => setTimeout(r, 50));
  if (u.endsWith('/file') || modes.get(u) !== 'transcode') return route.fulfill({ status: 200, contentType: 'video/mp4', body: unplayable });
  return route.continue();
});

await page.goto(`${BASE}/#/play/${id}`);
await page.keyboard.press('Escape').catch(() => {});
await page.waitForTimeout(5000);
await page.evaluate(() => document.querySelector('video')?.play().catch(() => {}));
await page.waitForTimeout(2500);
const before = await page.evaluate(() => ({ t: document.querySelector('video')?.currentTime || 0, badge: document.querySelector('.player [data-mode]')?.dataset.mode }));
check('the stream the browser can’t decode falls back to converting', before.badge === 'transcode' && before.t > 0, JSON.stringify({ before, asked }));

await page.mouse.move(600, 400);
await page.keyboard.press('ArrowRight'); // a seek on a converted stream asks the server for a new one
await page.waitForTimeout(6000);
const after = await page.evaluate(() => {
  const v = document.querySelector('video');
  const err = [...document.querySelectorAll('.player h2, .player h1')].find((e) => /couldn.t play/i.test(e.textContent) && e.offsetParent);
  return { t: v?.currentTime || 0, paused: v?.paused, badge: document.querySelector('.player [data-mode]')?.dataset.mode, error: err ? err.parentElement.textContent.slice(0, 160) : null };
});
const late = asked.slice(2);
check('after a seek the title is still converted (no remux asked for again)', late.length > 0 && late.every((a) => a.mode === 'transcode'), JSON.stringify(asked));
check('and it plays on, with no “Couldn’t play this”', !after.error && after.badge === 'transcode' && after.t > 0, JSON.stringify(after));

await browser.close();
process.exit(failed() ? 1 : 0);
