// Settings → Server, one section on the page at a time (settings-rules.js SECTIONS.server). The big form's fields are in
// eight of them: their values live outside the fields, in the tab's own store (field-store.js), seeded once from the
// saved settings, so a section's fields fill when it is drawn and what is typed in one is kept, counted by the save bar and
// saved with the rest wherever the person goes in the tab. No redraw, answer or poll writes to a field, typing redraws
// only the save bar, and a save leaves what is in the fields as it is. The cards that load and save on their own (Secure
// address, Download apps, Home screen, the cast devices) keep their state at the tab's level too, as hooks, so they go on
// where they were and a change of section asks the server nothing.
import { html, useState, useRef, useMemo, useCallback, useLayoutEffect, useAppState } from '../ui.js';
import { Button, EmptyState, Icon, Spinner } from '../ui/basics.js';
import { Field, Toggle, Select, SettingGroup, SettingRow } from '../ui/forms.js';
import { api } from '../api.js';
import { addDeviceDialog } from '../cast.js';
import { toast, confirmDialog } from '../components.js';
import { state, applyTheme, navigate } from '../app.js';
import { isKeyboardMode } from '../nav.js';
import { createFieldStore } from '../field-store.js';
import {
  asObject, serverEncoders, asWebApps, castAnswer, castDeviceLine, hwLabel, serverPayload, serverValues, serverSection, serverProblem, saveBarText, leaveQuestion, SAVE_BAR_LONGEST,
  NUMBER_FIELDS, RATING_COUNTRIES, HW_ACCEL, PRESETS, SOFTWARE_HEIGHTS, PICKER_IDLE, QUALITIES, DOWNLOAD_QUALITIES,
} from '../settings-rules.js';
import { save, useLatest, firstRead, useFirstRead } from './settings-save.js';
import { useSecureAddress, HttpsCard } from './settings-https.js';
import { useDownloadApps, DownloadAppsCard } from './settings-arr.js';
import { useWebApps, HouseholdHome } from './settings-home.js';
import { wordLabel, wordShort, wordTitle } from '../word-rules.js';
import { failedToast, couldntText } from '../toast-text.js';

/**
 * The settings, the dashboard (for the encoders) and the cast devices (a failure is null: the address hint does
 * without), then the web apps, in today's order. Everything the tab draws without a guard is checked here.
 * In between, the first reads of the three cards that load themselves (the devices list, Secure address, Download
 * apps) start, in that order, as before the move, and are not waited for: a card whose answer came before the web
 * apps' is drawn with its section, a slower one fills in when its answer comes. The tab never calls reload(); were
 * loadTab() run again, the form's store and the cards would keep what they hold (each reads its data once, when the tab is
 * first drawn), so nothing typed is lost.
 */
export async function loadTab() {
  const [s, dash, castInfo] = await Promise.all([api.get('/api/admin/settings'), api.get('/api/admin/dashboard'), api.get('/api/cast/devices').catch(() => null)]);
  asObject(s);
  serverEncoders(dash);
  const first = {
    cast: firstRead(castDevices()),
    https: firstRead(api.get('/api/admin/https')),
    arr: firstRead(api.get('/api/admin/arr')),
  };
  const apps = asWebApps(await api.get('/api/admin/web-apps'));
  return { s, dash, castInfo, apps, first };
}

/** The cast devices list's question: a failure is `{ error }` (its reason is shown in the list). */
const castDevices = (refresh = false) => api.get(`/api/cast/devices${refresh ? '?refresh=1' : ''}`).catch((err) => ({ error: couldntText(err) }));
/** The line read out with a devices list (castAnswer's); null: the line stays as it is. */
const summaryOf = (shown) => (shown?.devices ? (shown.devices.length ? `${shown.devices.length} ${shown.devices.length === 1 ? 'device' : 'devices'} found` : 'No devices found') : null);

/** The form's store: one for as long as the tab is up. */
function useFieldStore(seed) {
  const [store] = useState(() => createFieldStore(seed, { payload: serverPayload, sectionOf: serverSection }));
  return store;
}

/**
 * The cast devices list: "Looking for devices…", then the devices, or why there are none. The first answer is the one
 * loadTab() asked for (`first`); look(refresh) asks again (refresh: the network is searched again). An answer after a
 * later look, or after leaving, is dropped.
 */
function useCastDevices(first) {
  const [list, setList] = useState(() => (first.settled ? castAnswer(first.settled.value) : { looking: true }));
  const [summary, setSummary] = useState(() => (first.settled && summaryOf(castAnswer(first.settled.value))) || '');
  const ask = useLatest();
  const show = (r) => {
    const shown = castAnswer(r);
    setList(shown);
    const said = summaryOf(shown);
    if (said) setSummary(said);
  };
  const look = useCallback(async (refresh = false) => {
    const current = ask();
    if (!current()) return; // the tab has gone: ask nothing
    setList({ looking: true });
    const r = await castDevices(refresh);
    if (current()) show(r);
  }, []);
  useFirstRead(first, ask, (settled) => show(settled.value));
  return { list, summary, look };
}

// ---------------- Rows ----------------
// One setting of the form each. An input has no `value` (its ref fills it); a switch or a list is drawn with the store's
// value as it is then, so a redraw keeps the person's.
const Text = ({ store, k, label, hint, after, ...attrs }) => {
  const field = html`<${Field}><input ref=${store.ref(k)} ...${attrs} /><//>`;
  return html`<${SettingRow} label=${label} hint=${hint}>${after ? html`<div class="set-row-pair">${field}${after}</div>` : field}<//>`;
};
const Num = ({ k, ...rest }) => html`<${Text} k=${k} type="number" inputmode="numeric" ...${NUMBER_FIELDS[k]} ...${rest} />`;
const Switch = ({ store, k, label, hint, name }) => html`<${SettingRow} label=${label} hint=${hint}><${Toggle} name=${name} checked=${store.get(k)} inputRef=${store.ref(k)} /><//>`;
const List = ({ store, k, label, hint, name, options }) => html`<${SettingRow} label=${label} hint=${hint}><${Select} name=${name} options=${options} value=${store.get(k)} ref=${store.ref(k)} /><//>`;
/** A paragraph over the rows it is about. */
const Words = ({ children }) => html`<${SettingRow} wide><p class="muted">${children}</p><//>`;

// ---------------- Sections ----------------
const SECTION = {
  general: ({ store }) => {
    const themes = useAppState(() => state.themes);
    return html`<${SettingGroup}>
      <${Text} store=${store} k="serverName" label="Server name" hint="Shown on the sign-in page and to casting devices." maxlength="60" />
      <${Text} store=${store} k="loginMessage" label="Sign-in page message" hint="A line under the sign-in form, for example who to ask for an account." maxlength="200" placeholder="Optional note on the sign-in page" />
      <${List} store=${store} k="defaultTheme" label="Default theme" hint="People can still pick their own in Profile." options=${themes.map((t) => [t.id, t.name])} />
      <${List} store=${store} k="pickerIdleMinutes" label="Ask who's watching after" hint="How long Atomix can sit untouched before it asks again. Playing a video or music counts as being there." name="pickerIdleMinutes" options=${PICKER_IDLE} />
    <//>`;
  },
  https: ({ https }) => html`<${HttpsCard} card=${https} />`,
  metadata: ({ store }) => {
    const [testing, setTesting] = useState(false);
    async function testKey() {
      setTesting(true);
      try {
        const r = await api.post('/api/admin/metadata/test', {});
        toast(r.ok ? `Key works — found “${r.sample}”` : 'Key accepted, but no results came back', { type: r.ok ? 'success' : 'info' });
      } catch (err) {
        toast(failedToast("Couldn't test the key", err), { type: 'error' });
      }
      setTesting(false);
    }
    return html`<${SettingGroup}>
      <${Text}
        store=${store}
        k="tmdbApiKey"
        label="TMDB API key"
        hint='Get a free key at themoviedb.org → Settings → API (either the "API Key" or the "Read Access Token" works).'
        type="password"
        autocomplete="off"
        spellcheck=${false}
        after=${html`<${Button} label="Test key" icon="check" variant="ghost" busy=${testing} onClick=${testKey} />`}
      />
      <${Text} store=${store} k="metadataLanguage" label="Language" hint="For titles and descriptions, e.g. en-US, en-NZ, fr-FR." maxlength="10" placeholder="en-US" />
      <${List} store=${store} k="ratingCountry" label="Age ratings from" hint="Used for Kids profiles. If a title has no rating for this country, the US rating is used." options=${RATING_COUNTRIES} />
    <//>`;
  },
  playback: ({ store, encoders }) => html`<${SettingGroup}>
    <${Switch} store=${store} k="transcodingEnabled" label="Convert video when needed" hint="Let the server convert videos the browser can’t play." />
    <${List}
      store=${store}
      k="hwAccel"
      label="Hardware acceleration"
      hint=${encoders.length ? `Your ffmpeg includes: ${encoders.join(', ')}. Hardware options also need a matching GPU and drivers.` : 'ffmpeg not found — install it to enable conversion.'}
      options=${HW_ACCEL.map(([id, label, enc]) => hwLabel(id, label, enc, encoders))}
    />
    <${List} store=${store} k="x264Preset" label="CPU encoder speed" hint="Faster presets use less CPU but look slightly worse." options=${PRESETS} />
    <${Num} store=${store} k="maxTranscodes" label="Max simultaneous conversions" hint="Protects a small VPS from overload." />
    <${List} store=${store} k="maxSoftwareHeight" label="Max software conversion height" hint="Without a hardware encoder, bigger pictures are scaled down to keep up; hardware encoders ignore this." options=${SOFTWARE_HEIGHTS} />
    <${List} store=${store} k="defaultQuality" label="Default quality for everyone" hint="Each profile can choose its own in Profile → Playback." options=${QUALITIES} />
    <${Text} store=${store} k="vaapiDevice" label="VAAPI device" hint="Only used with VAAPI." />
  <//>`,
  casting: ({ store, cast, baseUrl }) => [
    html`<${SettingGroup}>
      <${Switch} store=${store} k="castEnabled" label="Enable casting" hint="Play on Chromecasts and DLNA TVs on your home network, with this page or a phone as the remote." />
      <${Text}
        store=${store}
        k="castBaseUrl"
        label="Address the TV uses"
        hint=${`Change this if your TV can't load videos (it must be this computer's address on your home network).${baseUrl.found && !baseUrl.saved ? ` Found: ${baseUrl.found}` : ''}`}
        name="castBaseUrl"
        placeholder=${baseUrl.found || 'http://192.168.1.20:8787'}
        inputmode="url"
        spellcheck=${false}
        autocomplete="off"
      />
    <//>`,
    html`<${CastDevices} cast=${cast} />`,
  ],
  tasks: ({ store }) => [
    html`<${SettingGroup}>
      <${Num} store=${store} k="scanIntervalMinutes" label="Rescan every (minutes)" hint="0 turns automatic scanning off." />
      <${Num} store=${store} k="remoteSyncHours" label="Sync connected servers every (hours)" hint="0 turns automatic syncing off; Sync now in Libraries still works." />
      <${Num} store=${store} k="podcastCheckHours" label="Check podcast feeds every (hours)" hint="0 checks them only when someone presses Check now on a podcasts library." name="podcastCheckHours" step="1" />
      <${Num} store=${store} k="thumbCacheMB" label="Picture cache (MB)" hint="Smaller copies of artwork for faster pages. The least used go first when it's full." />
    <//>`,
    html`<${SettingGroup}>
      <${Words}>These run one at a time at low priority, and wait while someone watches a video the server is converting.<//>
      <${Switch} store=${store} k="previewsEnabled" label="Seek-bar previews" hint="Small pictures above the seek bar and for extras (a few MB per movie)." />
      <${Switch} store=${store} k="cardClips" label="Make preview clips for cards" hint="A silent 5-second clip of each title (a few hundred KB) that cards play after a moment. Needs seek-bar previews on." />
      <${Switch} store=${store} k="introDetection" label="Find TV intros, recaps and credits" hint="So viewers can skip them, and Up next comes up as the credits start." />
      <${Switch}
        store=${store}
        k="communityTimestamps"
        label="Use shared skip times from TheIntroDB"
        hint="Fills in recaps and anything the files can’t tell. Atomix sends only the show’s TMDB number, the season and episode numbers and the episode’s length."
      />
    <//>`,
  ],
  extras: ({ store }) => [
    html`<${SettingGroup}>
      <${Switch} store=${store} k="onlineTrailers" label="Online trailers" hint="Play the movie’s YouTube trailer when there is no local one (never on kids profiles)." />
      <${Switch} store=${store} k="onlineLyrics" label="Online lyrics" hint="Ask LRCLIB for lyrics your files don’t have (only the song’s name, artist, album and length are sent)." />
    <//>`,
    html`<${SettingGroup} title="Last.fm" class="lastfm-card">
      <${Words}>Lets each profile connect its Last.fm account. <a href="https://www.last.fm/api/account/create" target="_blank" rel="noopener">Make an API account at last.fm</a>, then paste its key and shared secret here.<//>
      <${Text} store=${store} k="lastfmApiKey" label="API key" hint="From your Last.fm API account. Lets profiles scrobble what they play." type="text" name="lastfmApiKey" autocomplete="off" spellcheck=${false} />
      <${Text} store=${store} k="lastfmSecret" label="Shared secret" hint="Shown next to the API key on Last.fm." type="password" name="lastfmSecret" autocomplete="off" spellcheck=${false} />
    <//>`,
  ],
  signin: ({ store }) => html`<${SettingGroup}>
    <${Switch} store=${store} k="quickConnect" label="Quick Connect" hint="TVs can sign in by showing a code that someone signed in approves." name="quickConnect" />
  <//>`,
  downloads: ({ store }) => html`<${SettingGroup} class="downloads-card">
    <${Switch} store=${store} k="downloadsEnabled" label="Allow downloads" hint="People you allow can download titles into the Atomix app to watch offline." name="downloadsEnabled" />
    <${Text} store=${store} k="downloadsDir" label="Folder for prepared copies" hint="Leave empty for the data folder." name="downloadsDir" placeholder="In the data folder" spellcheck=${false} autocomplete="off" />
    <${Num} store=${store} k="downloadsCacheGb" label="Keep prepared copies under (GB)" hint="The oldest are removed first; unused ones after 7 days." name="downloadsCacheGb" />
    <${List} store=${store} k="downloadQuality" label="Default quality" hint="The quality new downloads are prepared in. Each download can choose another." name="downloadQuality" options=${DOWNLOAD_QUALITIES} />
    <${Num} store=${store} k="downloadOfflineDays" label="Downloads last offline (days)" hint="After this long without reaching Atomix, a device stops playing them." name="downloadOfflineDays" />
    <${Num} store=${store} k="downloadDeviceGb" label="Space per device (GB)" hint="The most one device can keep for offline viewing." name="downloadDeviceGb" />
  <//>`,
  arr: ({ arr }) => html`<${DownloadAppsCard} card=${arr} />`,
  home: ({ home }) => html`<${HouseholdHome} home=${home} />`,
};

/** Casting → Devices: the list, a look for more, and a device added by its address. Each change is saved at once. */
function CastDevices({ cast }) {
  const actions = useRef(null);
  /** Look again from a button in the list, which goes while it looks: the focus goes to Find devices again. */
  function lookFromList(refresh) {
    actions.current?.querySelector('button').focus({ preventScroll: true });
    cast.look(refresh);
  }
  async function removeDevice(d) {
    if (!(await confirmDialog(wordTitle('removeFromCastDevices', d.name), 'It goes off the list. Devices on your network come back when Atomix finds them.', { confirm: wordLabel('removeFromCastDevices'), danger: true }))) return;
    try {
      await save(() => api.del(`/api/cast/devices/${encodeURIComponent(d.id)}`), `${d.name} removed from cast devices`, `Couldn't remove ${d.name} from cast devices`);
    } catch {
      return; // save() has said what went wrong
    }
    lookFromList();
  }
  async function addDevice() {
    if (await addDeviceDialog()) cast.look();
  }
  const { list } = cast;
  const devices = !list
    ? null
    : list.looking
      ? html`<${Spinner} label="Looking for devices" />`
      : list.error
        ? html`<${EmptyState} title="Couldn't look for devices" text=${list.error} icon="cast" level=${3} action=${html`<${Button} label="Try again" variant="primary" onClick=${() => lookFromList(true)} />`} />`
        : list.off
          ? html`<p class="muted">Casting is off. Turn it on and save to look for devices.</p>`
          : list.devices.length
            ? list.devices.map(
                (d) => html`<div key=${d.id} class="cast-device-row">
                  <${Icon} name=${d.kind === 'chromecast' ? 'cast' : 'tv'} size=${24} />
                  <div class="cast-device-text"><strong>${d.name}</strong><span class="muted">${castDeviceLine(d)}</span></div>
                  ${d.id.startsWith('manual:') ? html`<${Button} label=${wordShort('removeFromCastDevices')} icon="trash" variant="ghost" onClick=${() => removeDevice(d)} />` : null}
                </div>`,
              )
            : html`<${EmptyState} title="No devices found on your network" text="Atomix and the TV must be on the same network; Atomix in Docker needs network_mode: host to see them." icon="cast" level=${3} />`;
  return html`<${SettingGroup} title="Devices"><${SettingRow} wide hint="Saves on its own.">
    <div class="cast-devices">${devices}</div>
    <p class="visually-hidden" aria-live="polite">${cast.summary}</p>
    <div class="actions" ref=${actions}>
      <${Button} label="Find devices again" icon="refresh" onClick=${() => cast.look(true)} />
      <${Button} label="Add a device by address…" icon="plus" onClick=${addDevice} />
    </div>
  <//><//>`;
}

// ---------------- The save bar ----------------
/** The section's heading takes the focus: what had it has gone. */
function focusHeading() {
  const title = document.getElementById('set-sec-title');
  if (!title) return;
  title.tabIndex = -1;
  title.focus();
}

/**
 * The save bar (system.md C4): what changed, Undo changes and Save changes, while the form differs from what was
 * loaded. Its box is always at the end of the section, two lines of text high or its longest sentence, so its coming
 * and going moves nothing; only its class and words change. It stays at the foot of the screen while the section goes
 * on under it. It redraws when the number of changes or their sections change, and at nothing else.
 */
function SaveBar({ store, saving, onUndo }) {
  const [changes, show] = useState(() => store.changed());
  const box = useRef(null);
  useLayoutEffect(() => store.on(() => show(store.changed())), []);
  const on = changes.length > 0;
  useLayoutEffect(() => {
    const bar = box.current;
    if (!on) {
      if (bar.contains(document.activeElement)) focusHeading(); // the bar had it and has gone
      return;
    }
    // It came over the field being changed: that field is brought above it, once the page has been drawn.
    const frame = requestAnimationFrame(() => {
      const now = document.activeElement;
      if (now?.closest?.('.server-rows') && now.getBoundingClientRect().bottom > bar.getBoundingClientRect().top) now.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    });
    return () => cancelAnimationFrame(frame);
  }, [on]);
  // How high it is now, for the rows: an arrow's move stops above it (app.css).
  useLayoutEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const bar = box.current;
    const seen = new ResizeObserver(([entry]) => bar.parentElement.style.setProperty('--save-h', `${Math.ceil(entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height)}px`));
    seen.observe(bar);
    return () => seen.disconnect();
  }, []);
  return html`<div class=${on ? 'save-room save-bar' : 'save-room'} ref=${box}>
    <p class="save-text" role="status" data-longest=${SAVE_BAR_LONGEST}><span>${saveBarText(changes)}</span></p>
    <div class="actions">
      <${Button} label="Undo changes" variant="ghost" onClick=${onUndo} attrs=${{ disabled: saving }} />
      <${Button} label="Save changes" type="submit" variant="primary" icon="check" busy=${saving} />
    </div>
  </div>`;
}

// ---------------- The tab ----------------
let unsavedNow = null; // the tab that is up says what it holds unsaved
/**
 * What leaving the tab must ask first (app.js, settings.js beforeLeave): null when nothing is unsaved, else
 * leaveQuestion()'s words, `stay()`, for when the person keeps editing, and `onSaved(fn)`: fn() once nothing is unsaved.
 * What is on its way to the server still counts, as the save may fail; saved, the question closes by itself.
 */
export const unsaved = () => unsavedNow?.() ?? null;

export function Tab({ data, section }) {
  const { s, dash, castInfo, apps, first } = data;
  const encoders = dash.tools.encoders;
  const [seed] = useState(() => serverValues(s, state.themes.map((t) => t.id)));
  const store = useFieldStore(seed);
  const [saving, setSaving] = useState(false);
  const [undone, setUndone] = useState(0);
  const cast = useCastDevices(first.cast);
  const https = useSecureAddress(first.https);
  const arr = useDownloadApps(s, first.arr);
  const home = useWebApps(apps);
  const form = useRef(null);
  const last = useRef(null); // the control of the section last focused
  const refused = useRef(null); // the field a save was refused for, in a section that isn't the one shown

  useLayoutEffect(() => {
    const me = () => {
      const n = store.changed().length;
      return n ? { ...leaveQuestion(n), stay, onSaved: (fn) => store.on(() => store.changed().length || fn()) } : null;
    };
    unsavedNow = me;
    // Reloading, closing the tab or typing another address: the browser asks while there are changes.
    const unload = (e) => {
      if (store.changed().length) e.preventDefault();
    };
    addEventListener('beforeunload', unload);
    return () => {
      if (unsavedNow === me) unsavedNow = null;
      removeEventListener('beforeunload', unload);
    };
  }, []);
  /**
   * Back to editing: with the keyboard or a remote, where the focus was in the section (a dialog gives it back to the
   * link pressed).
   */
  function stay() {
    if (!isKeyboardMode() || form.current.contains(document.activeElement) || form.current.closest('[hidden]')) return;
    if (last.current?.isConnected && last.current.checkVisibility?.({ visibilityProperty: true }) !== false) last.current.focus();
    else focusHeading();
  }

  /** The browser points at a field a save was refused for. */
  function report(key) {
    const el = store.element(key);
    if (!el) return;
    el.focus();
    el.reportValidity();
  }
  // The way to that field was overtaken by another address: it is not waited for.
  useLayoutEffect(() => {
    const moved = () => {
      if (refused.current && location.hash !== `#/settings/server/${serverSection(refused.current)}`) refused.current = null;
    };
    addEventListener('hashchange', moved);
    return () => removeEventListener('hashchange', moved);
  }, []);
  useLayoutEffect(() => {
    const key = refused.current;
    if (!key || serverSection(key) !== section) return;
    refused.current = null;
    const timer = setTimeout(() => report(key)); // once the section has been scrolled into place
    return () => clearTimeout(timer);
  }, [section]);

  async function submit(e) {
    e.preventDefault();
    if (saving) return;
    const values = store.values(); // what the form holds now, before anything is awaited
    const bad = serverProblem(values, store.unread);
    refused.current = null;
    if (bad) {
      if (serverSection(bad) === section) return report(bad);
      refused.current = bad;
      return navigate(`#/settings/server/${serverSection(bad)}`);
    }
    setSaving(true);
    try {
      await save(async () => {
        await api.put('/api/admin/settings', serverPayload(values));
        store.saved(values);
      }, 'Server settings saved', "Couldn't save server settings");
    } catch {
      setSaving(false);
      return; // save() has said what went wrong
    }
    setSaving(false);
    // Then, as today: the cast devices and the server's status again. The save has gone through whatever these answer.
    cast.look();
    try {
      state.status = await api.get('/api/status');
      applyTheme();
      document.querySelector('.brand-name').textContent = state.status.serverName; // a one-off write, as today
    } catch {
      // the next page load reads it again
    }
  }
  function undo() {
    store.reset();
    setUndone((n) => n + 1); // the switches and lists are drawn again
    focusHeading();
  }

  const Rows = section ? SECTION[section] : null; // none on a phone's list
  const baseUrl = useMemo(() => ({ found: castInfo?.baseUrl, saved: s.castBaseUrl }), []);
  return html`<form class="server-form" ref=${form} noValidate onSubmit=${submit}>
    <div class="server-rows" data-nav-up="" data-nav-down=".save-bar" onFocusIn=${(e) => (last.current = e.target)}>
      ${Rows ? html`<${Rows} key=${serverFormKey(section, undone)} store=${store} encoders=${encoders} cast=${cast} https=${https} arr=${arr} home=${home} baseUrl=${baseUrl} />` : null}
    </div>
    <${SaveBar} store=${store} saving=${saving} onUndo=${undo} />
  </form>`;
}

/** Undo draws a form section anew; a card that saves on its own stays as it is. */
const serverFormKey = (section, undone) => (['https', 'arr', 'home'].includes(section) ? section : `${section} ${undone}`);
