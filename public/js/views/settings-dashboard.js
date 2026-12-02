// Settings → Dashboard (admins): the counts, Now playing, tuners, downloads, next recordings, Library scan, Background
// tasks, Connected servers and Server, read again every 5 seconds and redrawn in place (focus stays on the control
// it was on; a failed read keeps what is shown, silently, as does a read after an action). The Comics card and the household stats are their own
// cards: each loads once, so the refresh never wipes a Comics path being typed.
import { html, useState, useRef, useCallback, useEffect, useLayoutEffect } from '../ui.js';
import { Button, EmptyState, Icon } from '../ui/basics.js';
import { Field, Panel } from '../ui/forms.js';
import { api } from '../api.js';
import { timeAgo, formatClock } from '../dom.js';
import { toast, confirmDialog, TOASTS } from '../components.js';
import { asDashboard, scanLine, backgroundNow, backgroundWaiting, failedJobName, serverState } from '../settings-rules.js';
import { HouseholdStats } from './settings-stats.js';
import { failedToast } from '../toast-text.js';

export async function loadTab() {
  const [d, tasks, live] = await Promise.all([api.get('/api/admin/dashboard'), api.get('/api/admin/tasks'), api.get('/api/live/status').catch(() => null)]);
  return { ...asDashboard(d, tasks), live };
}

const REFRESH_MS = 5000;

export function Tab({ data: first }) {
  const [data, setData] = useState(() => first);
  const alive = useRef(true);
  const later = useRef(0); // the read 800 ms after "Scan all libraries"
  const asked = useRef(0); // reads asked for, counted
  const drawn = useRef(0); // the read whose answer is shown
  useLayoutEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  // Read again and redraw in place. Each answer is shown as it comes, unless the tab has gone or a later read's answer
  // is already shown (on a slow link answers can take longer than the 5 seconds between reads). A failed read keeps
  // what is shown, silently, whichever read it is (the 5-second one, or after Stop, Re-check, Try again or a scan).
  const refresh = useCallback(async () => {
    if (!alive.current) return; // the tab has gone (a scan's delayed read, say): ask nothing
    const n = ++asked.current;
    let next;
    try {
      next = await loadTab();
    } catch {
      return;
    }
    if (!alive.current || n < drawn.current) return;
    drawn.current = n;
    setData(() => next);
  }, []);
  useLayoutEffect(() => {
    const timer = setInterval(refresh, REFRESH_MS);
    return () => {
      clearInterval(timer);
      clearTimeout(later.current);
    };
  }, []);
  const { d } = data;
  return [
    html`<div key="body"><${Sections} data=${data} refresh=${refresh} later=${later} /></div>`,
    html`<${ComicsCard} key="comics" d=${d} />`,
    html`<${HouseholdStats} key="household" />`,
  ];
}

const toolRow = (name, info) =>
  html`<li><span class=${`dot ${info.available ? 'ok' : 'bad'}`}></span><strong>${name}</strong>${' '}${info.available ? `v${info.version}` : html`<span class="danger-text">${`not found (${info.path})`}</span>`}</li>`;

const recordingTime = (start) => new Date(start).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** The dashboard's sections in today's order; a section with nothing to show is left out (never "null"). */
function Sections({ data: { d, tasks, live }, refresh, later }) {
  const t = d.tools;
  const liveErrors = Array.isArray(live?.sources) ? live.sources.filter((s) => s?.error) : []; // Live TV's status is optional: a wrong shape shows nothing
  const counts = [
    ['Movies', d.counts.movies],
    ['Shows', d.counts.shows],
    ['Episodes', d.counts.episodes],
    d.counts.albums ? ['Albums', d.counts.albums] : null,
    d.counts.tracks ? ['Songs', d.counts.tracks] : null,
    ['Users', d.counts.users],
  ].filter(Boolean);
  const stop = async (s) => {
    await api.post(`/api/admin/sessions/${s.id}/stop`, {});
    await refresh();
  };
  const scanAll = async () => {
    await api.post('/api/scan', {});
    TOASTS.scanStarted();
    clearTimeout(later.current);
    later.current = setTimeout(refresh, 800);
  };
  const refreshMetadata = async () => {
    if (await confirmDialog('Refresh all metadata?', 'This re-downloads descriptions and artwork for everything. It can take a while for big libraries.', { confirm: 'Refresh metadata' })) {
      await api.post('/api/scan', { refreshMetadata: true });
      TOASTS.refreshStarted();
    }
  };
  const recheck = async () => {
    await api.post('/api/admin/tools/recheck', {});
    await refresh();
  };
  return [
    html`<div key="counts" class="stat-grid">
      ${counts.map(([k, v]) => html`<div key=${k} class="stat"><span class="stat-value">${String(v)}</span><span class="stat-label">${k}</span></div>`)}
    </div>`,
    html`<${Panel} key="playing" title="Now playing">
      ${d.sessions.length
        ? html`<div class="table-wrap"><table class="table">
            <thead><tr>${['Who', 'What', 'Mode', 'Position', ''].map((c) => html`<th scope="col">${c}</th>`)}</tr></thead>
            <tbody>
              ${d.sessions.map(
                (s) => html`<tr key=${s.id}>
                  <td>${s.user}<br /><small class="muted">${s.clientIp || ''}</small></td>
                  <td><a href=${`#/item/${s.itemId}`}>${s.title}</a></td>
                  <td><span class=${`chip mode-${s.mode}`}>${s.mode}</span>${s.quality !== 'original' ? ` ${s.quality}p` : ''}<br /><small class="muted">${s.reasons?.join(', ') || ''}</small></td>
                  <td>${`${formatClock(s.position)}${s.paused ? ' (paused)' : ''}`}</td>
                  <td><${Button} label="" icon="close" variant="ghost" title="Stop this stream" onClick=${() => stop(s)} /></td>
                </tr>`,
              )}
            </tbody>
          </table></div>`
        : html`<${EmptyState} title="Nobody is watching right now" icon="play" level=${3} />`}
    <//>`,
    d.tuners?.length
      ? html`<${Panel} key="tuners" title="Tuners in use">
          <div class="table-wrap"><table class="table">
            <thead><tr>${['Channel', 'Watching', 'Recording'].map((c) => html`<th scope="col">${c}</th>`)}</tr></thead>
            <tbody>
              ${d.tuners.map((x) => html`<tr><td>${x.channel}</td><td>${x.viewers.length ? x.viewers.join(', ') : '—'}</td><td>${x.recording ? `Recording ${x.recording}` : '—'}</td></tr>`)}
            </tbody>
          </table></div>
        <//>`
      : null,
    d.downloadsPreparing ? html`<${Panel} key="downloads" title="Downloads"><p>${`Preparing downloads: ${d.downloadsPreparing}`}</p><//>` : null,
    d.nextRecordings?.length
      ? html`<${Panel} key="recordings" title="Next recordings">
          <ul class="plain-list">
            ${d.nextRecordings.map((r) => html`<li><strong>${r.title}</strong>${` · ${r.channel} · ${recordingTime(r.start)}`}</li>`)}
          </ul>
          <a href="#/live/recordings">All recordings</a>
        <//>`
      : null,
    html`<${Panel} key="scan" title="Library scan">
      <p>${scanLine(d.scan, timeAgo)}</p>
      ${d.scan.warning ? html`<p class="form-error" role="status">${`${d.scan.warning}. Is the drive connected?`}</p>` : null}
      ${liveErrors.map((s) => html`<p class="form-error" role="status">${`Live TV: ${s.error}`}</p>`)}
      <div class="actions">
        <${Button} label="Scan all libraries" icon="refresh" onClick=${scanAll} />
        <${Button} label="Refresh all metadata" icon="sparkle" variant="ghost" onClick=${refreshMetadata} />
      </div>
      ${!d.tmdbConfigured
        ? html`<p class="notice"><${Icon} name="info" />${' No TMDB API key yet — posters and descriptions will be limited. '}<a href="#/settings/server/metadata">Add one in Server settings.</a></p>`
        : null}
    <//>`,
    html`<${BackgroundTasks} key="tasks" t=${tasks} refresh=${refresh} />`,
    d.servers?.length
      ? html`<${Panel} key="servers" title="Connected servers">
          <ul class="plain-list servers-card">
            ${d.servers.map((s) => {
              const st = serverState(s, timeAgo);
              return html`<li><span class=${`dot ${st.bad ? 'bad' : 'ok'}`}></span><strong>${s.name}</strong>${' '}<span class=${`server-state${st.bad ? ' bad' : ''}`}>${st.text}</span></li>`;
            })}
          </ul>
          <a href="#/settings/libraries">Manage in Libraries</a>
        <//>`
      : null,
    html`<${Panel} key="server" title="Server">
      <ul class="plain-list">
        ${toolRow('ffmpeg', t.ffmpeg)}
        ${toolRow('ffprobe', t.ffprobe)}
        <li><strong>${'H.264 encoders in ffmpeg: '}</strong>${t.encoders.length ? t.encoders.join(', ') : 'none'}<small class="muted">${' (hardware ones also need a matching GPU)'}</small></li>
        <li><strong>${'Atomix '}</strong>${d.server.version}${' on Node '}${d.server.node}${` · ${d.server.platform}`}</li>
        <li><strong>${'Uptime '}</strong>${formatClock(d.server.uptime)}${` · ${d.server.memoryMb} MB RAM · ${d.server.cpus} CPU threads`}</li>
        <li><strong>${'Data folder '}</strong><code>${d.server.dataDir}</code></li>
      </ul>
      ${!t.ffmpeg.available
        ? html`<p class="notice"><${Icon} name="info" />${' Install ffmpeg to play MKV/HEVC files and read media info. On Windows: '}<code>winget install Gyan.FFmpeg</code>${', then restart Atomix.'}</p>`
        : null}
      <${Button} label="Re-check ffmpeg" variant="ghost" icon="refresh" onClick=${recheck} />
    <//>`,
  ];
}

/** What the background jobs are doing, what's left, and anything that failed. */
function BackgroundTasks({ t, refresh }) {
  const waiting = backgroundWaiting(t);
  const retry = async () => {
    await api.post('/api/admin/tasks/retry', {});
    toast('Trying again', { type: 'info' }); // M16: the spec's M16 text is about a lost connection; this answers Try again on a failed job
    await refresh();
  };
  return html`<${Panel} title="Background tasks">
    <p>${backgroundNow(t)}${waiting ? ` ${waiting}` : ''}</p>
    ${t.failed.length
      ? html`<ul class="plain-list">
          ${t.failed.map((f) => html`<li><strong>${f.title}</strong>${` (${failedJobName(f)}): `}<span class="danger-text">${f.error || 'failed'}</span></li>`)}
        </ul>`
      : null}
    ${t.failed.length ? html`<${Button} label="Try again" icon="refresh" onClick=${retry} />` : null}
  <//>`;
}

const PLACEHOLDER = '/usr/bin/7z or C:\\Program Files\\7-Zip\\7z.exe';

const archiveText = (a) =>
  a?.available ? `7-Zip found: ${a.kind === 'unrar' ? 'unrar' : '7z'} ${a.version} (${a.path}) — .cbr and .cb7 comics can be read` : '7-Zip or unrar not found — install 7-Zip to read .cbr and .cb7 comics';

/**
 * Comics in .cbr/.cb7 need 7-Zip or unrar (v0.22): what was found, and where to look. The path is read once, when the
 * card is first drawn (unless the person has started typing by then), and is the person's from then on. The line follows each dashboard read; "Save and look again"
 * shows its own answer until the next one.
 */
function ComicsCard({ d }) {
  const input = useRef(null);
  const latest = useRef(d);
  latest.current = d;
  const [own, setOwn] = useState(null); // { a, over }: the save's answer, shown until a dashboard read newer than `over`
  const a = own && own.over === d ? own.a : d.tools.archive;
  const typed = useRef(false); // once the person has typed, the path is theirs: a late answer doesn't replace it
  useEffect(() => {
    const field = input.current;
    api
      .get('/api/admin/settings')
      .then((s) => {
        if (!typed.current) field.value = s.archiveToolPath || '';
      })
      .catch(() => {});
  }, []);
  async function saveAndLook(e) {
    const b = e.currentTarget;
    const field = input.current;
    b.disabled = true;
    try {
      await api.put('/api/admin/settings', { archiveToolPath: field.value.trim() });
      const found = (await api.get('/api/admin/dashboard')).tools.archive;
      setOwn({ a: found, over: latest.current });
      toast(found?.available ? '7-Zip found' : '7-Zip or unrar not found', { type: found?.available ? 'info' : 'error' });
    } catch (err) {
      toast(failedToast("Couldn't look for 7-Zip", err), { type: 'error' });
    } finally {
      b.disabled = false;
    }
  }
  return html`<${Panel} title="Comics">
    <p class="archive-status" role="status"><span class=${`dot ${a?.available ? 'ok' : 'bad'}`}></span>${` ${archiveText(a)}`}</p>
    <${Field} label="7-Zip or unrar path" hint="Leave empty to look for 7z, 7za, 7zz or unrar">
      <input type="text" autocomplete="off" spellcheck=${false} placeholder=${PLACEHOLDER} ref=${input} onInput=${() => (typed.current = true)} />
    <//>
    <div class="actions"><${Button} label="Save and look again" variant="secondary" onClick=${saveAndLook} /></div>
  <//>`;
}
