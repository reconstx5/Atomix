// Settings → Profile: Appearance, Playback, Menu, Home, Listening, Stats, Apps, Scrobbling, Quick Connect (when the
// server has it on), Install Atomix, then Account (or a Kids profile's "Profile" card). It loads nothing of its own: it
// draws from the app's state, and the cards that need the server (Home, Stats, Apps, Scrobbling) ask for themselves.
// Every choice saves as it is made, through updatePrefs, with the same keys, values and toasts as before.
import { html, useState, useRef, useMemo, useLayoutEffect, useAppState } from '../ui.js';
import { Button, Icon } from '../ui/basics.js';
import { Field, Toggle, PillChoice, Select, Panel, Avatar, useRovingRadios, useId, useSeeded } from '../ui/forms.js';
import { api } from '../api.js';
import { toast } from '../components.js';
import { orderLibraries, movePinned, oledMode } from '../appearance-rules.js';
import { ACCENT_SWATCHES, clampAccent, onAccent } from '../tint.js';
import { menuFocusAfter, parseHex } from '../settings-rules.js';
import { save } from './settings-save.js';
import { HomeCard } from './settings-home.js';
import { StatsCard } from './settings-stats.js';
import { MusicAppsCard, ScrobblingCard, QuickConnectCard } from './settings-music.js';
import { InstallCard } from './settings-install.js';
import { state, updatePrefs, signOut, isKidsProfile } from '../app.js';

/** The Profile tab has nothing to fetch before it shows. */
export async function loadTab() {
  return null;
}

// save() has already said what went wrong (a toast); nothing more is done with the failure.
const quietly = (p) => p.catch(() => {});
// `thing` is the setting in lower case ("text size"): "Text size saved", or "Couldn't save the text size. <why>"; `noun` is what
// the error calls it when "the <thing>" would not read right ("the reduce motion setting").
const savePrefs = (prefs, thing, noun = `the ${thing}`) => quietly(save(() => updatePrefs(prefs), `${thing[0].toUpperCase()}${thing.slice(1)} saved`, `Couldn't save ${noun}`));

export function Tab() {
  // While signing out the user and profile go before the sign-in page replaces this one: the tab stays as drawn.
  const last = useRef({});
  const user = useAppState((s) => s.user) || last.current.user;
  const profile = useAppState((s) => s.profile) || last.current.profile;
  last.current = { user, profile };
  const allThemes = useAppState((s) => s.themes);
  const defaultTheme = useAppState((s) => s.status?.defaultTheme);
  const quickConnect = useAppState((s) => s.status?.quickConnect);
  const kids = useAppState(() => isKidsProfile());
  // The server's default theme first (Orbit, normally); the rest as the server lists them.
  const themes = useMemo(() => [...allThemes].sort((a, b) => (b.id === defaultTheme) - (a.id === defaultTheme)), [allThemes, defaultTheme]);
  const prefs = profile.prefs || {};
  const current = prefs.theme || defaultTheme;
  return [
    html`<${Appearance} key="appearance" prefs=${prefs} themes=${themes} current=${current} />`,
    html`<${Playback} key="playback" prefs=${prefs} />`,
    html`<${MenuCard} key="menu" pinnedPref=${prefs.pinnedLibraries} />`,
    html`<${HomeCard} key="home" />`,
    html`<${ListeningCard} key="listening" prefs=${prefs} />`,
    html`<${StatsCard} key="stats" />`,
    html`<${MusicAppsCard} key="apps" />`,
    html`<${ScrobblingCard} key="scrobbling" />`,
    quickConnect ? html`<${QuickConnectCard} key="qc" />` : null,
    html`<${InstallCard} key="install" />`,
    kids ? html`<${KidsCard} key="kids" profile=${profile} />` : html`<${AccountCard} key="account" user=${user} profile=${profile} />`,
  ];
}

// ---------------- Appearance ----------------
function Appearance({ prefs, themes, current }) {
  // These start from what the page shows when the tab opens (a TV with no blur shows Solid, whatever the pref says).
  const [start] = useState(() => {
    const root = document.documentElement;
    return {
      glass: root.dataset.glass || 'tinted',
      contrast: root.dataset.contrast === 'more',
      oled: root.style.colorScheme === 'light' ? null : oledMode(prefs, themes.find((t) => t.id === current) || { colorScheme: 'dark' }),
    };
  });
  const grid = useRef(null);
  useRovingRadios(grid);
  return html`<${Panel} title="Appearance">
    <div class="theme-grid" role="radiogroup" aria-label="Theme" ref=${grid}>
      ${themes.map((t) => html`<${ThemeCard} key=${t.id} theme=${t} selected=${t.id === current} />`)}
    </div>
    <${AccentPicker} prefs=${prefs} themes=${themes} themeId=${current} />
    <${Toggle} label="Reduce motion" checked=${prefs.reduceMotion} onChange=${(v) => savePrefs({ reduceMotion: v }, 'reduce motion', 'the reduce motion setting')} hint="Nothing grows, slides or zooms. Fades stay, so you can still see what changed." />
    <${PillChoice}
      label="Glass"
      options=${[['clear', 'Clear'], ['tinted', 'Tinted'], ['solid', 'Solid']]}
      value=${start.glass}
      onPick=${(v) => savePrefs({ glass: v, reduceEffects: null }, 'glass', 'the glass setting')}
      hint="How see-through menus and panels are. Solid is easiest to read and fastest on TVs."
    />
    ${start.oled === null
      ? null
      : html`<${Toggle} label="True black (for OLED screens)" checked=${start.oled} onChange=${(v) => savePrefs({ oled: v }, 'true black', 'the true black setting')} hint="A black page with thin edges on panels. Saves power on OLED TVs and phones." />`}
    <${Toggle} label="More contrast" checked=${start.contrast} onChange=${(v) => savePrefs({ contrast: v ? 'more' : 'normal' }, 'more contrast', 'the more contrast setting')} hint="Stronger text, solid panels and clear edges on buttons and cards." />
    <${PillChoice}
      label="Text size"
      options=${[[1, 'Normal'], [1.15, 'Large'], [1.3, 'Largest']]}
      value=${prefs.textScale || 1}
      onPick=${(v) => savePrefs({ textScale: v }, 'text size')}
      hint="Makes the words bigger everywhere in Atomix."
    />
    <${Toggle}
      label="Play previews on cards"
      checked=${prefs.cardPreviews !== false}
      onChange=${(v) => savePrefs({ cardPreviews: v }, 'card previews', 'the card previews setting')}
      hint="After a moment on a title, a few silent seconds of it play on the card. Never on kids profiles or with Reduce motion on."
    />
  <//>`;
}

/** A theme as a radio: its little picture, name and description. Chosen once the save has gone through. */
function ThemeCard({ theme: t, selected }) {
  const p = t.preview || {};
  const style = { '--sw-bg': p.background || '#111', '--sw-surface': p.surface || '#222', '--sw-accent': p.accent || '#f60' };
  return html`<button type="button" class="theme-card" role="radio" aria-checked=${String(selected)} onClick=${() => quietly(save(() => updatePrefs({ theme: t.id }), `Theme: ${t.name}`, "Couldn't save the theme"))}>
    <span class="theme-swatch" style=${style}><span class=${`sw-nav sw-${t.layout}`}></span><span class="sw-card"></span><span class="sw-card"></span><span class="sw-card"></span></span>
    <span class="theme-name">${t.name}</span>
    <span class="theme-desc">${t.description}</span>
  </button>`;
}

// ---------------- Accent colour (visual refresh A6) ----------------
// Ten curated colours, "Theme default" and a "Custom…" hex field, in every theme. The colour is stored as chosen; each
// theme clamps it to what reads on it (tint.js clampAccent), and each swatch shows the clamped colour for the theme in
// use. Swatches are plain buttons with aria-pressed and the colour's name, so the arrows reach them like any control.
const BAD_HEX = 'Enter a colour like #3a7bff.';
const schemeOf = (themes, id) => (themes.find((t) => t.id === id)?.colorScheme === 'light' ? 'light' : 'dark');
const hintText = (themes, id) => (themes.find((t) => t.id === id)?.artworkTint ? 'Used when a title has no artwork to take its colour from. ' : '') + 'Each colour is adjusted so it stays readable in this theme.';

function AccentPicker({ prefs, themes, themeId }) {
  const labelId = useId('accent');
  const hexId = `${labelId}-hex`;
  const errorId = `${labelId}-error`;
  const scheme = schemeOf(themes, themeId);
  const [chosen, setChosen] = useState(() => (prefs.accent ? prefs.accent.toLowerCase() : null));
  const [picks, setPicks] = useState(0); // each pick that saved: the field shows the colour again
  const [invalid, setInvalid] = useState(null); // no aria-invalid until the field is first checked or a colour is picked
  const hex = useRef(null);
  const custom = Boolean(chosen && !ACCENT_SWATCHES.some((s) => s.hex === chosen));
  // The field shows a custom colour, but never while the person is in it.
  useLayoutEffect(() => {
    if (custom && document.activeElement !== hex.current) hex.current.value = chosen;
  }, [chosen, scheme, picks]);
  async function pick(value) {
    setInvalid('false');
    try {
      await save(() => updatePrefs({ accent: value }), value ? 'Accent colour saved' : 'Accent colour: theme default', "Couldn't save the accent colour");
    } catch {
      return; // save() has said what went wrong
    }
    setChosen(value);
    setPicks((n) => n + 1);
  }
  function fromField() {
    const full = parseHex(hex.current.value);
    if (!full) return setInvalid('true');
    pick(full);
  }
  const keyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      fromField();
    }
  };
  const tick = html`<span class="accent-tick" aria-hidden="true"><${Icon} name="check" size=${18} /></span>`;
  return html`<div class="field accent-picker">
    <p class="field-label" id=${labelId}>Accent colour</p>
    <p class="hint">${hintText(themes, themeId)}</p>
    <div class="accent-swatches" role="group" aria-labelledby=${labelId}>
      <button type="button" class="btn btn-ghost accent-default" aria-pressed=${String(!chosen)} onClick=${() => pick(null)}>${tick}<span>Theme default</span></button>
      ${ACCENT_SWATCHES.map((s) => {
        const shown = clampAccent(s.hex, scheme);
        return html`<button
          key=${s.hex}
          type="button"
          class="accent-swatch"
          aria-pressed=${String(s.hex === chosen)}
          aria-label=${s.name}
          title=${s.name}
          data-hex=${s.hex}
          style=${{ '--sw': shown, '--sw-ink': onAccent(shown) }}
          onClick=${() => pick(s.hex)}
        >${tick}</button>`;
      })}
    </div>
    <div class="accent-custom">
      <label for=${hexId} class="field-label">Custom…</label>
      <span class=${custom ? 'accent-preview' : 'accent-preview is-empty'} aria-hidden="true" style=${{ '--sw': custom ? clampAccent(chosen, scheme) : 'transparent' }}></span>
      <input
        id=${hexId}
        class="accent-hex"
        type="text"
        inputmode="text"
        autocomplete="off"
        spellcheck=${false}
        maxlength="7"
        size="9"
        placeholder="#3a7bff"
        aria-describedby=${errorId}
        aria-invalid=${invalid}
        ref=${hex}
        onKeyDown=${keyDown}
        onInput=${() => setInvalid('false')}
      />
      <${Button} label="Apply" variant="primary" attrs=${{ class: 'btn btn-primary accent-apply' }} onClick=${fromField} />
    </div>
    <p class="accent-error" id=${errorId} role="alert">${invalid === 'true' ? BAD_HEX : ''}</p>
  </div>`;
}

// ---------------- Playback ----------------
const QUALITIES = [['original', 'Original (best)'], ['1080', '1080p'], ['720', '720p — good for remote/mobile'], ['480', '480p — low bandwidth']];
const SUB_SIZES = [[0.8, 'Small'], [1, 'Medium'], [1.3, 'Large'], [1.7, 'Extra large']];
const language = (e) => e.currentTarget.value.trim().toLowerCase() || null;

function Playback({ prefs }) {
  const subLang = useSeeded(prefs.subtitleLanguage || '');
  const audioLang = useSeeded(prefs.audioLanguage || '');
  return html`<${Panel} title="Playback">
    <div class="form-grid">
      <${Field} label="Default quality" hint="Lower quality converts video on the server to save bandwidth.">
        <${Select} options=${QUALITIES} value=${prefs.quality || 'original'} onChange=${(v) => savePrefs({ quality: v }, 'default quality')} />
      <//>
      <${Field} label="Subtitle size">
        <${Select} options=${SUB_SIZES} value=${prefs.subtitleSize || 1} onChange=${(v) => savePrefs({ subtitleSize: Number(v) }, 'subtitle size')} />
      <//>
      <${Field} label="Preferred subtitle language" hint="Two-letter code. Leave empty to only show forced subtitles.">
        <input placeholder="e.g. en" maxlength="3" size="6" ref=${subLang} onChange=${(e) => savePrefs({ subtitleLanguage: language(e) }, 'subtitle language')} />
      <//>
      <${Field} label="Preferred audio language">
        <input placeholder="e.g. en" maxlength="3" size="6" ref=${audioLang} onChange=${(e) => savePrefs({ audioLanguage: language(e) }, 'audio language')} />
      <//>
    </div>
    <${Toggle} label="Play the next episode automatically" checked=${prefs.autoplayNext !== false} onChange=${(v) => savePrefs({ autoplayNext: v }, 'autoplay', 'the autoplay setting')} />
    <${Toggle} label="Skip intros automatically" checked=${prefs.skipIntros === true} onChange=${(v) => savePrefs({ skipIntros: v }, 'skip intros', 'the skip intros setting')} hint="You can still choose Watch it when it skips." />
  <//>`;
}

// ---------------- Menu (v0.29 visual refresh B3) ----------------
/** Which libraries the menu shows, and in what order. The rest are under "More libraries". */
function MenuCard({ pinnedPref }) {
  const libraries = useAppState((s) => s.libraries);
  const box = useRef(null);
  const [focus, setFocus] = useState(null); // { id, control } after a change: the control that gets the focus back
  const { pinned, rest } = orderLibraries(libraries, pinnedPref);
  const ids = pinned.map((l) => l.id);
  async function set(list, id, action) {
    try {
      await save(() => updatePrefs({ pinnedLibraries: list }), 'Menu saved', "Couldn't save the menu");
    } catch {
      return; // save() has said what went wrong
    }
    setFocus({ id, control: menuFocusAfter(action, orderLibraries(libraries, list).pinned.map((l) => l.id), id) });
  }
  // After the redraw: the same library's same control, or its Pin switch when that button is now disabled.
  useLayoutEffect(() => {
    if (!focus) return;
    const row = box.current?.querySelector(`[data-library="${focus.id}"]`);
    const buttons = [...(row?.querySelectorAll('button:not([disabled])') || [])];
    const target = focus.control === 'pin' ? row?.querySelector('input') : buttons.find((b) => b.textContent.trim() === focus.control) || row?.querySelector('input');
    target?.focus();
  }, [focus]);
  return html`<${Panel} title="Menu">
    <p class="hint">Pinned libraries show in the menu in this order. The rest are under More libraries.</p>
    <div class="menu-libraries" ref=${box}>
      ${[...pinned, ...rest].map((l) => {
        const i = ids.indexOf(l.id);
        return html`<div key=${l.id} class="menu-library" data-library=${String(l.id)}>
          <${Toggle} label=${`Pin ${l.name}`} checked=${i >= 0} onChange=${(v) => set(movePinned(ids, l.id, v ? 'pin' : 'unpin'), l.id, 'pin')} />
          <${Button} label="Move up" variant="ghost" onClick=${() => set(movePinned(ids, l.id, -1), l.id, 'Move up')} attrs=${{ disabled: i <= 0 }} />
          <${Button} label="Move down" variant="ghost" onClick=${() => set(movePinned(ids, l.id, 1), l.id, 'Move down')} attrs=${{ disabled: i < 0 || i >= ids.length - 1 }} />
        </div>`;
      })}
    </div>
  <//>`;
}

// ---------------- Listening (v0.22): audiobooks and podcasts skip back and forward by these ----------------
function ListeningCard({ prefs }) {
  const pick = (values, current, key, label) =>
    html`<${Field} label=${label}><${Select} options=${values.map((v) => [v, `${v} seconds`])} value=${current} onChange=${(v) => savePrefs({ [key]: Number(v) }, label.toLowerCase(), `the ${label.toLowerCase()} time`)} /><//>`;
  return html`<${Panel} title="Listening">
    <p class="muted">For audiobooks and podcasts: the skip buttons, J and L, and Left and Right on the player bar.</p>
    <div class="form-grid">
      ${pick([5, 10, 15, 30, 45, 60], prefs.spokenBack ?? 15, 'spokenBack', 'Skip back')}
      ${pick([10, 15, 30, 45, 60, 90, 120], prefs.spokenForward ?? 30, 'spokenForward', 'Skip forward')}
    </div>
    <${Toggle} label="Even out volume between songs" checked=${prefs.levelVolume !== false} onChange=${(v) => savePrefs({ levelVolume: v }, 'volume levelling', 'the volume levelling setting')} hint="Quiet and loud songs play at about the same volume. Not on iPhone or iPad." />
  <//>`;
}

// ---------------- Account, or a Kids profile's "Profile" card ----------------
function AccountCard({ user, profile }) {
  const displayName = useSeeded(user.displayName);
  const form = useRef(null);
  const cur = useRef(null);
  const next = useRef(null);
  const confirm = useRef(null);
  const rename = (e) => {
    const value = e.currentTarget.value;
    quietly(
      save(async () => {
        state.user = (await api.patch('/api/me', { displayName: value })).user;
      }, 'Display name saved', "Couldn't save the display name"),
    );
  };
  async function changePassword(e) {
    e.preventDefault();
    if (next.current.value !== confirm.current.value) return toast("New passwords don't match", { type: 'error' });
    const fields = form.current; // taken before the request: the card may have gone by the time the answer comes
    try {
      await save(() => api.post('/api/me/password', { current: cur.current.value, password: next.current.value }), 'Password changed. Other devices were signed out.', "Couldn't change the password");
    } catch {
      return; // save() has said what went wrong
    }
    fields.reset();
  }
  return html`<${Panel} title="Account">
    <div class="form-grid">
      <${Field} label="Display name"><input maxlength="40" autocomplete="nickname" ref=${displayName} onChange=${rename} /><//>
      <div>
        <p class="muted">${`Signed in as ${user.username} (${user.role}) · watching as ${profile.name}`}</p>
        <div class="actions">
          <${Button} label="Switch profile" icon="users" variant="ghost" href="#/profiles" />
          <${Button} label="Sign out" icon="logout" variant="ghost" onClick=${signOut} />
        </div>
      </div>
    </div>
    <h3>Change password</h3>
    <form class="stack" ref=${form} onSubmit=${changePassword}>
      <${Field} label="Current password"><input type="password" autocomplete="current-password" required=${true} ref=${cur} /><//>
      <${Field} label="New password" hint="At least 8 characters."><input type="password" autocomplete="new-password" required=${true} minlength="8" ref=${next} /><//>
      <${Field} label="Confirm new password"><input type="password" autocomplete="new-password" required=${true} minlength="8" ref=${confirm} /><//>
      <${Button} label="Change password" type="submit" variant="secondary" />
    </form>
  <//>`;
}

function KidsCard({ profile }) {
  return html`<${Panel} title="Profile">
    <div class="profile-line">
      <${Avatar} profile=${profile} size=${48} />
      <div><strong>${profile.name}</strong><p class="muted">Kids profile</p></div>
    </div>
    <div class="actions"><${Button} label="Switch profile" icon="users" href="#/profiles" /></div>
  <//>`;
}
