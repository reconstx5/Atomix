// Settings → Server: the big form (General, Metadata, Playback and transcoding, Casting, Background tasks, Online extras,
// Signing in, Downloads, Last.fm), the cards inside it that load and save on their own (Secure address, Download apps),
// and the household's Home screen under it.
// The form's fields are seeded once from the saved settings and read when it is saved, as they are then (a value put
// in with no event, by a password manager say, is saved too): no redraw, answer or poll writes to a field, and a save
// leaves what is in the fields as it is.
import { html, useState, useRef, useCallback, useLayoutEffect, useAppState } from '../ui.js';
import { Button, EmptyState, Icon } from '../ui/basics.js';
import { Field, Toggle, Select, Panel } from '../ui/forms.js';
import { api } from '../api.js';
import { addDeviceDialog } from '../cast.js';
import { toast, confirmDialog } from '../components.js';
import { state, applyTheme } from '../app.js';
import {
  asObject, serverEncoders, asWebApps, castAnswer, castDeviceLine, hwLabel, serverPayload, serverValues,
  RATING_COUNTRIES, HW_ACCEL, PRESETS, SOFTWARE_HEIGHTS, PICKER_IDLE, QUALITIES, DOWNLOAD_QUALITIES,
} from '../settings-rules.js';
import { save, useLatest, firstRead, useFirstRead } from './settings-save.js';
import { HttpsCard } from './settings-https.js';
import { DownloadAppsCard } from './settings-arr.js';
import { LastfmFields } from './settings-music.js';
import { HouseholdHome } from './settings-home.js';
import { wordLabel, wordShort, wordTitle } from '../word-rules.js';
import { failedToast } from '../toast-text.js';

/**
 * The settings, the dashboard (for the encoders) and the cast devices (a failure is null: the address hint does
 * without), then the web apps, in today's order. Everything the tab draws without a guard is checked here.
 * In between, the first reads of the three cards that load themselves (the devices list, Secure address, Download
 * apps) start, in that order, as before the move, and are not waited for: a card whose answer came before the web
 * apps' is drawn with the page, a slower one fills in when its answer comes. The tab never calls reload(); were
 * loadTab() run again, the cards already drawn would keep what they show (they read `first` once, when first drawn).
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

/** The cast devices list's question: a failure is `{ error }` (its message is shown in the list). */
const castDevices = (refresh = false) => api.get(`/api/cast/devices${refresh ? '?refresh=1' : ''}`).catch((err) => ({ error: failedToast("Couldn't look for cast devices", err) }));
/** The line read out with a devices list (castAnswer's); null: the line stays as it is. */
const summaryOf = (shown) => (shown?.devices ? (shown.devices.length ? `${shown.devices.length} ${shown.devices.length === 1 ? 'device' : 'devices'} found` : 'No devices found') : null);

/**
 * The form's fields, read when it is saved: `field(key)` gives an input its ref (it is filled once, from `seed`, when
 * first drawn; no `value` prop, so nothing Preact draws writes to it again); `refOf(key)` gives a select or a switch
 * its ref. `read()` gives every field's value as it is now (`checked` for a switch), whether or not an event said so,
 * the seed for a field not on the page.
 */
function useFields(seed) {
  const [made] = useState(() => new Map());
  const els = useRef({});
  useLayoutEffect(() => {
    for (const [key, el] of Object.entries(els.current)) if (el.tagName === 'INPUT' && el.type !== 'checkbox') el.value = seed[key];
  }, []);
  const refOf = (key) => {
    if (!made.has(key)) {
      made.set(key, (el) => {
        if (el) els.current[key] = el;
      });
    }
    return made.get(key);
  };
  const field = (key) => ({ ref: refOf(key) });
  const read = () => {
    const values = { ...seed };
    for (const [key, el] of Object.entries(els.current)) values[key] = el.type === 'checkbox' ? el.checked : el.value;
    return values;
  };
  return { field, refOf, read };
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

export function Tab({ data }) {
  const { s, dash, castInfo, apps, first } = data;
  const encoders = dash.tools.encoders;
  const themes = useAppState(() => state.themes);
  const [seed] = useState(() => serverValues(s, themes.map((t) => t.id)));
  const { field, refOf, read } = useFields(seed);
  const cast = useCastDevices(first.cast);

  async function submit(e) {
    e.preventDefault();
    const values = read(); // what is in the fields now, before anything is awaited
    try {
      await save(async () => {
        await api.put('/api/admin/settings', serverPayload(values));
        cast.look();
        state.status = await api.get('/api/status');
        applyTheme();
        document.querySelector('.brand-name').textContent = state.status.serverName; // a one-off write, as today
      }, 'Server settings saved', "Couldn't save server settings");
    } catch {
      // save() has said what went wrong
    }
  }
  async function testKey() {
    try {
      const r = await api.post('/api/admin/metadata/test', {});
      toast(r.ok ? `Key works — found “${r.sample}”` : 'Key accepted, but no results came back', { type: r.ok ? 'success' : 'info' });
    } catch (err) {
      toast(failedToast("Couldn't test the key", err), { type: 'error' });
    }
  }
  async function removeDevice(d) {
    if (!(await confirmDialog(wordTitle('removeFromCastDevices', d.name), 'It goes off the list. Devices on your network come back when Atomix finds them.', { confirm: wordLabel('removeFromCastDevices'), danger: true }))) return;
    try {
      await save(() => api.del(`/api/cast/devices/${encodeURIComponent(d.id)}`), `${d.name} removed from cast devices`, `Couldn't remove ${d.name} from cast devices`);
    } catch {
      return; // save() has said what went wrong
    }
    cast.look();
  }
  async function addDevice() {
    if (await addDeviceDialog()) cast.look();
  }

  const { list } = cast;
  const devices = !list
    ? null
    : list.looking
    ? html`<p class="muted">Looking for devices…</p>`
    : list.error
    ? html`<p class="error-text">${list.error}</p>`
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

  return [
    html`<form class="stack" onSubmit=${submit}>
      <${Panel} title="General">
        <div class="form-grid">
          <${Field} label="Server name"><input maxlength="60" ...${field('serverName')} /><//>
          <${Field} label="Default theme" hint="People can still pick their own in Profile.">
            <${Select} options=${themes.map((t) => [t.id, t.name])} value=${seed.defaultTheme} ref=${refOf('defaultTheme')} />
          <//>
          <${Field} label="Ask who's watching after" hint="How long Atomix can sit untouched before it asks again. Playing a video or music counts as being there.">
            <${Select} name="pickerIdleMinutes" options=${PICKER_IDLE} value=${seed.pickerIdleMinutes} ref=${refOf('pickerIdleMinutes')} />
          <//>
          <${Field} label="Sign-in page message"><input maxlength="200" placeholder="Optional note on the sign-in page" ...${field('loginMessage')} /><//>
          <${Field} label="Rescan every (minutes)" hint="0 turns automatic scanning off."><input type="number" min="0" max="10080" ...${field('scanIntervalMinutes')} /><//>
          <${Field} label="Sync connected servers every (hours)" hint="0 turns automatic syncing off; Sync now in Libraries still works.">
            <input type="number" min="0" max="168" ...${field('remoteSyncHours')} />
          <//>
          <${Field} label="Check podcast feeds every (hours)" hint="0 checks them only when someone presses Check now on a podcasts library.">
            <input name="podcastCheckHours" type="number" min="0" max="168" step="1" class="input-year" inputmode="numeric" ...${field('podcastCheckHours')} />
          <//>
          <${Field} label="Picture cache (MB)" hint="Smaller copies of artwork for faster pages. The least used go first when it's full.">
            <input type="number" min="100" max="100000" ...${field('thumbCacheMB')} />
          <//>
        </div>
      <//>
      <${HttpsCard} first=${first.https} />
      <${Panel} title="Metadata">
        <div class="form-grid">
          <${Field} label="TMDB API key" hint='Get a free key at themoviedb.org → Settings → API (either the "API Key" or the "Read Access Token" works).'>
            <input type="password" autocomplete="off" spellcheck=${false} ...${field('tmdbApiKey')} />
          <//>
          <${Field} label="Language" hint="For titles and descriptions, e.g. en-US, en-NZ, fr-FR."><input maxlength="10" placeholder="en-US" ...${field('metadataLanguage')} /><//>
          <${Field} label="Age ratings from" hint="Used for Kids profiles. If a title has no rating for this country, the US rating is used.">
            <${Select} options=${RATING_COUNTRIES} value=${seed.ratingCountry} ref=${refOf('ratingCountry')} />
          <//>
        </div>
        <${Button} label="Test key" icon="check" variant="ghost" onClick=${testKey} />
      <//>
      <${Panel} title="Playback and transcoding">
        <${Toggle} label="Convert video when needed" checked=${seed.transcodingEnabled} hint="Let the server convert videos the browser can’t play." inputRef=${refOf('transcodingEnabled')} />
        <div class="form-grid">
          <${Field}
            label="Hardware acceleration"
            hint=${encoders.length ? `Your ffmpeg includes: ${encoders.join(', ')}. Hardware options also need a matching GPU and drivers.` : 'ffmpeg not found — install it to enable conversion.'}
          >
            <${Select} options=${HW_ACCEL.map(([id, label, enc]) => hwLabel(id, label, enc, encoders))} value=${seed.hwAccel} ref=${refOf('hwAccel')} />
          <//>
          <${Field} label="CPU encoder speed" hint="Faster presets use less CPU but look slightly worse.">
            <${Select} options=${PRESETS} value=${seed.x264Preset} ref=${refOf('x264Preset')} />
          <//>
          <${Field} label="Max simultaneous conversions" hint="Protects a small VPS from overload."><input type="number" min="1" max="32" ...${field('maxTranscodes')} /><//>
          <${Field} label="Max software conversion height" hint="Without a hardware encoder, bigger pictures are scaled down to keep up; hardware encoders ignore this.">
            <${Select} options=${SOFTWARE_HEIGHTS} value=${seed.maxSoftwareHeight} ref=${refOf('maxSoftwareHeight')} />
          <//>
          <${Field} label="Default quality for everyone"><${Select} options=${QUALITIES} value=${seed.defaultQuality} ref=${refOf('defaultQuality')} /><//>
          <${Field} label="VAAPI device" hint="Only used with VAAPI."><input ...${field('vaapiDevice')} /><//>
        </div>
      <//>
      <${Panel} title="Casting" class="cast-panel">
        <${Toggle} label="Enable casting" checked=${seed.castEnabled} hint="Play on Chromecasts and DLNA TVs on your home network, with this page or a phone as the remote." inputRef=${refOf('castEnabled')} />
        <${Field} label="Address the TV uses" hint=${`Change this if your TV can't load videos (it must be this computer's address on your home network).${castInfo?.baseUrl && !s.castBaseUrl ? ` Found: ${castInfo.baseUrl}` : ''}`}>
          <input name="castBaseUrl" placeholder=${castInfo?.baseUrl || 'http://192.168.1.20:8787'} inputmode="url" spellcheck=${false} autocomplete="off" ...${field('castBaseUrl')} />
        <//>
        <h3 class="cast-devices-title">Devices</h3>
        <div class="cast-devices">${devices}</div>
        <p class="visually-hidden" aria-live="polite">${cast.summary}</p>
        <div class="actions">
          <${Button} label="Find devices again" icon="refresh" onClick=${() => cast.look(true)} />
          <${Button} label="Add a device by address…" icon="plus" onClick=${addDevice} />
        </div>
      <//>
      <${Panel} title="Background tasks">
        <p class="muted">These run one at a time at low priority, and wait while someone watches a video the server is converting.</p>
        <${Toggle} label="Seek-bar previews" checked=${seed.previewsEnabled} hint="Small pictures above the seek bar and for extras (a few MB per movie)." inputRef=${refOf('previewsEnabled')} />
        <${Toggle} label="Make preview clips for cards" checked=${seed.cardClips} hint="A silent 5-second clip of each title (a few hundred KB) that cards play after a moment. Needs seek-bar previews on." inputRef=${refOf('cardClips')} />
        <${Toggle} label="Find TV intros, recaps and credits" checked=${seed.introDetection} hint="So viewers can skip them, and Up next comes up as the credits start." inputRef=${refOf('introDetection')} />
        <${Toggle}
          label="Use shared skip times from TheIntroDB"
          checked=${seed.communityTimestamps}
          hint="Fills in recaps and anything the files can’t tell. Atomix sends only the show’s TMDB number, the season and episode numbers and the episode’s length."
          inputRef=${refOf('communityTimestamps')}
        />
      <//>
      <${Panel} title="Online extras">
        <${Toggle} label="Online trailers" checked=${seed.onlineTrailers} hint="Play the movie’s YouTube trailer when there is no local one (never on kids profiles)." inputRef=${refOf('onlineTrailers')} />
        <${Toggle} label="Online lyrics" checked=${seed.onlineLyrics} hint="Ask LRCLIB for lyrics your files don’t have (only the song’s name, artist, album and length are sent)." inputRef=${refOf('onlineLyrics')} />
      <//>
      <${Panel} title="Signing in">
        <${Toggle} label="Quick Connect" name="quickConnect" checked=${seed.quickConnect} hint="TVs can sign in by showing a code that someone signed in approves." inputRef=${refOf('quickConnect')} />
      <//>
      <${Panel} title="Downloads" class="downloads-card">
        <${Toggle} label="Allow downloads" name="downloadsEnabled" checked=${seed.downloadsEnabled} hint="People you allow can download titles into the Atomix app to watch offline." inputRef=${refOf('downloadsEnabled')} />
        <div class="form-grid">
          <${Field} label="Folder for prepared copies" hint="Leave empty for the data folder.">
            <input name="downloadsDir" placeholder="In the data folder" spellcheck=${false} autocomplete="off" ...${field('downloadsDir')} />
          <//>
          <${Field} label="Keep prepared copies under (GB)" hint="The oldest are removed first; unused ones after 7 days.">
            <input name="downloadsCacheGb" type="number" min="1" max="2000" class="input-year" ...${field('downloadsCacheGb')} />
          <//>
          <${Field} label="Default quality"><${Select} name="downloadQuality" options=${DOWNLOAD_QUALITIES} value=${seed.downloadQuality} ref=${refOf('downloadQuality')} /><//>
          <${Field} label="Downloads last offline (days)" hint="After this long without reaching Atomix, a device stops playing them.">
            <input name="downloadOfflineDays" type="number" min="7" max="90" class="input-year" ...${field('downloadOfflineDays')} />
          <//>
          <${Field} label="Space per device (GB)"><input name="downloadDeviceGb" type="number" min="1" max="500" class="input-year" ...${field('downloadDeviceGb')} /><//>
        </div>
      <//>
      <${DownloadAppsCard} settings=${s} first=${first.arr} />
      <${LastfmFields} field=${field} />
      <div class="actions sticky-actions"><${Button} label="Save settings" type="submit" variant="primary" icon="check" /></div>
    </form>`,
    html`<${HouseholdHome} apps=${apps} />`,
  ];
}
