// Settings → Profile, one section at a time (settings-rules.js SECTIONS.profile): Appearance, Playback, Menu, Home screen,
// Listening, Stats, Apps and scrobbling, Devices (Quick Connect when the server has it on, Install Atomix), Account (or a
// Kids profile's "Profile" card). It loads nothing of its own: it draws from the app's state, and the cards that need
// the server (Home, Stats, Apps, Scrobbling) ask for themselves when their section opens. Everything is in groups of rows
// (ui/forms.js SettingRow): a setting has one of its own, a list or a form sits in a wide one. The section's heading is
// drawn by the frame (settings.js); a group in it may have its own.
// Every choice saves as it is made, through updatePrefs, with the same keys, values and toasts as before.
import { html, useState, useRef, useMemo, useLayoutEffect, useAppState } from '../ui.js';
import { Button, Icon } from '../ui/basics.js';
import { Field, Toggle, PillChoice, Select, SettingGroup, SettingRow, Avatar, useRovingGrid, useId, useSeeded } from '../ui/forms.js';
import { api } from '../api.js';
import { toast } from '../components.js';
import { orderLibraries, movePinned, oledMode, contrastMode, glassLock } from '../appearance-rules.js';
import { ACCENT_SWATCHES, clampAccent, onAccent } from '../tint.js';
import { menuFocusAfter, parseHex } from '../settings-rules.js';
import { save } from './settings-save.js';
import { HomeCard } from './settings-home.js';
import { StatsCard } from './settings-stats.js';
import { MusicAppsCard, ScrobblingCard, QuickConnectCard } from './settings-music.js';
import { InstallCard } from './settings-install.js';
import { state, updatePrefs, signOut, isKidsProfile, glassEnv } from '../app.js';

/** The Profile tab has nothing to fetch before it shows. */
export async function loadTab() {
  return null;
}

// save() has already said what went wrong (a toast); nothing more is done with the failure.
const quietly = (p) => p.catch(() => {});
// `thing` is the setting in lower case ("text size"): "Text size saved", or "Couldn't save the text size. <why>"; `noun` is what
// the error calls it when "the <thing>" would not read right ("the reduce motion setting").
const savePrefs = (prefs, thing, noun = `the ${thing}`) => quietly(save(() => updatePrefs(prefs), `${thing[0].toUpperCase()}${thing.slice(1)} saved`, `Couldn't save ${noun}`));

export function Tab({ section }) {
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
  switch (section) {
    case 'appearance':
      return html`<${Appearance} prefs=${prefs} themes=${themes} current=${current} />`;
    case 'playback':
      return html`<${Playback} prefs=${prefs} />`;
    case 'menu':
      return html`<${MenuCard} pinnedPref=${prefs.pinnedLibraries} />`;
    case 'home':
      return html`<${HomeCard} />`;
    case 'listening':
      return html`<${ListeningCard} prefs=${prefs} />`;
    case 'stats':
      return html`<${StatsCard} />`;
    case 'apps':
      return [html`<${MusicAppsCard} key="apps" />`, html`<${ScrobblingCard} key="scrobbling" />`];
    case 'devices':
      return [quickConnect ? html`<${QuickConnectCard} key="qc" />` : null, html`<${InstallCard} key="install" />`];
    case 'account':
      return kids ? html`<${KidsCard} profile=${profile} />` : html`<${AccountCard} user=${user} profile=${profile} />`;
    default:
      return null; // a phone's section list
  }
}

// ---------------- Appearance ----------------
const GLASS_LOCK_NOTES = {
  contrast: 'Solid while More contrast is on.',
  transparency: "Solid while your device's Reduce transparency is on.",
  noBlur: "Solid on this device: it can't blur.",
};
function Appearance({ prefs, themes, current }) {
  const theme = themes.find((t) => t.id === current) || { colorScheme: 'dark' };
  // Glass shows what the page does (a TV with no blur shows Solid, whatever the pref says).
  const glass = document.documentElement.dataset.glass || 'tinted';
  const contrast = contrastMode(prefs, { prefersMore: matchMedia('(prefers-contrast: more)').matches }) === 'more';
  // Why the page is Solid whatever the choice (More contrast, the system's Reduce transparency, no blur): the row says so.
  const lock = glassLock({ ...glassEnv(), contrastMore: contrast });
  // Drawn again only when a theme or the accent changes, not with every other choice saved here.
  const grid = useMemo(() => html`<${ThemeGrid} themes=${themes} current=${current} />`, [themes, current]);
  const accent = useMemo(() => html`<${AccentPicker} prefs=${prefs} themes=${themes} themeId=${current} />`, [prefs.accent, themes, current]);
  return [
    html`<${SettingGroup} key="theme" title="Theme">${grid}${accent}<//>`,
    html`<${SettingGroup} key="effects" title="Effects">
      <${SettingRow} label="Glass" hint="How see-through menus and panels are. Solid is easiest to read and fastest on TVs." note=${lock ? GLASS_LOCK_NOTES[lock] : null} locked=${Boolean(lock)}>
        <${PillChoice} options=${[['clear', 'Clear'], ['tinted', 'Tinted'], ['solid', 'Solid']]} value=${lock ? 'solid' : glass} onPick=${(v) => savePrefs({ glass: v, reduceEffects: null }, 'glass', 'the glass setting')} />
      <//>
      ${theme.colorScheme === 'light'
        ? null
        : html`<${SettingRow} key="oled" label="True black" hint="A black page with thin edges on panels. Saves power on OLED TVs and phones.">
            <${Toggle} checked=${oledMode(prefs, theme)} onChange=${(v) => savePrefs({ oled: v }, 'true black', 'the true black setting')} />
          <//>`}
      <${SettingRow} key="motion" label="Reduce motion" hint="Nothing grows, slides or zooms. Fades stay, so you can still see what changed.">
        <${Toggle} checked=${prefs.reduceMotion} onChange=${(v) => savePrefs({ reduceMotion: v }, 'reduce motion', 'the reduce motion setting')} />
      <//>
      <${SettingRow} key="cards" label="Play previews on cards" hint="After a moment on a title, a few silent seconds of it play on the card. Never on kids profiles or with Reduce motion on.">
        <${Toggle} checked=${prefs.cardPreviews !== false} onChange=${(v) => savePrefs({ cardPreviews: v }, 'card previews', 'the card previews setting')} />
      <//>
    <//>`,
    html`<${SettingGroup} key="reading" title="Reading">
      <${SettingRow} label="Text size" hint="Makes the words bigger everywhere in Atomix.">
        <${PillChoice} options=${[[1, 'Normal'], [1.15, 'Large'], [1.3, 'Largest']]} value=${prefs.textScale || 1} onPick=${(v) => savePrefs({ textScale: v }, 'text size')} />
      <//>
      <${SettingRow} label="More contrast" hint="Stronger text, solid panels and clear edges on buttons and cards.">
        <${Toggle} checked=${contrast} onChange=${(v) => savePrefs({ contrast: v ? 'more' : 'normal' }, 'more contrast', 'the more contrast setting')} />
      <//>
    <//>`,
  ];
}

function ThemeGrid({ themes, current }) {
  const grid = useRef(null);
  useRovingGrid(grid);
  return html`<${SettingRow} wide label="Theme">
    ${({ labelledby }) => html`<div class="theme-grid" role="radiogroup" aria-labelledby=${labelledby} ref=${grid}>
      ${themes.map((t) => html`<${ThemeCard} key=${t.id} theme=${t} selected=${t.id === current} />`)}
    </div>`}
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
// The strip under them wears the page's accent; while the focus is on a colour (or a colour is typed) it wears that one,
// set on the strip's element alone, with no redraw: the page itself takes a colour only once it is picked (on <html> the
// focus's every move would repaint the page).
const BAD_HEX = 'Enter a colour like #3a7bff.';
const schemeOf = (themes, id) => (themes.find((t) => t.id === id)?.colorScheme === 'light' ? 'light' : 'dark');
const hintText = (themes, id) => (themes.find((t) => t.id === id)?.artworkTint ? 'Used when a title has no artwork to take its colour from. ' : '') + 'Each colour is adjusted so it stays readable in this theme.';

// The swatches as each scheme shows them: the colour maths is done once a scheme, not at every visit.
const SHOWN = new Map();
function swatchesFor(scheme) {
  if (!SHOWN.has(scheme)) SHOWN.set(scheme, ACCENT_SWATCHES.map((s) => ({ ...s, shown: clampAccent(s.hex, scheme) })).map((s) => ({ ...s, ink: onAccent(s.shown) })));
  return SHOWN.get(scheme);
}

/** The strip's colour: `shown`, or (null) the page's own accent again. */
function wear(strip, shown) {
  for (const [prop, v] of [['--accent', shown], ['--on-accent', shown && onAccent(shown)]]) {
    if (v) strip.style.setProperty(prop, v);
    else strip.style.removeProperty(prop);
  }
}

function AccentPicker({ prefs, themes, themeId }) {
  const id = useId('accent');
  const hexId = `${id}-hex`;
  const errorId = `${id}-error`;
  const scheme = schemeOf(themes, themeId);
  const swatches = swatchesFor(scheme);
  const strip = useRef(null);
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
    if (!value) wear(strip.current, null); // the page shows the theme's own now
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
  // Theme default: the page's own accent while it is the choice, else the theme's own (theme.json, not clamped: it is as
  // the theme has it). In the Custom field and on Apply: what is typed.
  const preview = themes.find((t) => t.id === themeId)?.preview;
  const themeColour = chosen ? preview?.defaultAccent || preview?.accent : null;
  const typedColour = () => {
    const full = parseHex(hex.current.value);
    return full && clampAccent(full, scheme);
  };
  const focusIn = (e) => {
    const b = e.target.closest('[data-hex], .accent-default');
    wear(strip.current, !b ? typedColour() : b.dataset.hex ? swatches.find((s) => s.hex === b.dataset.hex).shown : themeColour);
  };
  const focusOut = (e) => {
    if (!e.currentTarget.contains(e.relatedTarget)) wear(strip.current, null);
  };
  const typed = () => {
    setInvalid('false');
    const shown = typedColour();
    if (shown) wear(strip.current, shown);
  };
  // Only on the chosen one (ten unseen ticks would be a sixth of the section, drawn at every visit).
  const tick = html`<span class="accent-tick" aria-hidden="true"><${Icon} name="check" size=${18} /></span>`;
  const picker = ({ labelledby, describedby }) => html`<div class="accent-picker" onfocusin=${focusIn} onfocusout=${focusOut}>
    <div class="accent-swatches" role="group" aria-labelledby=${labelledby} aria-describedby=${describedby}>
      <button type="button" class="btn btn-ghost accent-default" aria-pressed=${String(!chosen)} onClick=${() => pick(null)}>${chosen ? null : tick}<span>Theme default</span></button>
      ${swatches.map(
        (s) => html`<button
          key=${s.hex}
          type="button"
          class="accent-swatch"
          aria-pressed=${String(s.hex === chosen)}
          aria-label=${s.name}
          title=${s.name}
          data-hex=${s.hex}
          style=${{ '--sw': s.shown, '--sw-ink': s.ink }}
          onClick=${() => pick(s.hex)}
        >${s.hex === chosen ? tick : null}</button>`,
      )}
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
        onInput=${typed}
      />
      <${Button} label="Apply" variant="primary" attrs=${{ class: 'btn btn-primary accent-apply' }} onClick=${fromField} />
    </div>
    <p class="accent-error" id=${errorId} role="alert">${invalid === 'true' ? BAD_HEX : ''}</p>
    <div class="accent-strip" aria-hidden="true" ref=${strip}>
      <span class="accent-strip-play">Play</span>
      <span class="accent-strip-bar"><span></span></span>
      <span class="accent-strip-new">New</span>
    </div>
  </div>`;
  return html`<${SettingRow} wide label="Accent colour" hint=${hintText(themes, themeId)}>${picker}<//>`;
}

// ---------------- Playback ----------------
const QUALITIES = [['original', 'Original (best)'], ['1080', '1080p'], ['720', '720p — good for remote/mobile'], ['480', '480p — low bandwidth']];
const SUB_SIZES = [[0.8, 'Small'], [1, 'Medium'], [1.3, 'Large'], [1.7, 'Extra large']];
const language = (e) => e.currentTarget.value.trim().toLowerCase() || null;

function Playback({ prefs }) {
  const subLang = useSeeded(prefs.subtitleLanguage || '');
  const audioLang = useSeeded(prefs.audioLanguage || '');
  return html`<${SettingGroup}>
    <${SettingRow} label="Default quality" hint="Lower quality converts video on the server to save bandwidth.">
      <${Select} options=${QUALITIES} value=${prefs.quality || 'original'} onChange=${(v) => savePrefs({ quality: v }, 'default quality')} />
    <//>
    <${SettingRow} label="Subtitle size" hint="How big subtitles are, on every device.">
      <${Select} options=${SUB_SIZES} value=${prefs.subtitleSize || 1} onChange=${(v) => savePrefs({ subtitleSize: Number(v) }, 'subtitle size')} />
    <//>
    <${SettingRow} label="Preferred subtitle language" hint="Two-letter code. Leave empty to only show forced subtitles.">
      <${Field}><input placeholder="e.g. en" maxlength="3" size="6" ref=${subLang} onChange=${(e) => savePrefs({ subtitleLanguage: language(e) }, 'subtitle language')} /><//>
    <//>
    <${SettingRow} label="Preferred audio language" hint="Two-letter code, for example en. Leave empty to use each title's own.">
      <${Field}><input placeholder="e.g. en" maxlength="3" size="6" ref=${audioLang} onChange=${(e) => savePrefs({ audioLanguage: language(e) }, 'audio language')} /><//>
    <//>
    <${SettingRow} label="Play the next episode automatically" hint="When an episode ends, the next one starts.">
      <${Toggle} checked=${prefs.autoplayNext !== false} onChange=${(v) => savePrefs({ autoplayNext: v }, 'autoplay', 'the autoplay setting')} />
    <//>
    <${SettingRow} label="Skip intros automatically" hint="You can still choose Watch it when it skips.">
      <${Toggle} checked=${prefs.skipIntros === true} onChange=${(v) => savePrefs({ skipIntros: v }, 'skip intros', 'the skip intros setting')} />
    <//>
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
  return html`<${SettingGroup}><${SettingRow} wide hint="Pinned libraries show in the menu in this order. The rest are under More libraries.">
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
  <//><//>`;
}

// ---------------- Listening (v0.22): audiobooks and podcasts skip back and forward by these ----------------
function ListeningCard({ prefs }) {
  const pick = (values, current, key, label) =>
    html`<${SettingRow} label=${label}><${Select} options=${values.map((v) => [v, `${v} seconds`])} value=${current} onChange=${(v) => savePrefs({ [key]: Number(v) }, label.toLowerCase(), `the ${label.toLowerCase()} time`)} /><//>`;
  return html`<${SettingGroup}>
    ${pick([5, 10, 15, 30, 45, 60], prefs.spokenBack ?? 15, 'spokenBack', 'Skip back')}
    ${pick([10, 15, 30, 45, 60, 90, 120], prefs.spokenForward ?? 30, 'spokenForward', 'Skip forward')}
    <${SettingRow} label="Even out volume between songs" hint="Quiet and loud songs play at about the same volume. Not on iPhone or iPad.">
      <${Toggle} checked=${prefs.levelVolume !== false} onChange=${(v) => savePrefs({ levelVolume: v }, 'volume levelling', 'the volume levelling setting')} />
    <//>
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
  return [
    html`<${SettingGroup} key="account">
      <${SettingRow} label="Display name">
        <${Field}><input maxlength="40" autocomplete="nickname" ref=${displayName} onChange=${rename} /><//>
      <//>
      <${SettingRow} wide>
        <p class="muted">${`Signed in as ${user.username} (${user.role}) · watching as ${profile.name}`}</p>
        <div class="actions">
          <${Button} label="Switch profile" icon="users" variant="ghost" href="#/profiles" />
          <${Button} label="Sign out" icon="logout" variant="ghost" onClick=${signOut} />
        </div>
      <//>
    <//>`,
    html`<${SettingGroup} key="password" title="Change password">
      <${SettingRow} wide>
        <form class="stack" ref=${form} onSubmit=${changePassword}>
          <${Field} label="Current password"><input type="password" autocomplete="current-password" required=${true} ref=${cur} /><//>
          <${Field} label="New password" hint="At least 8 characters."><input type="password" autocomplete="new-password" required=${true} minlength="8" ref=${next} /><//>
          <${Field} label="Confirm new password"><input type="password" autocomplete="new-password" required=${true} minlength="8" ref=${confirm} /><//>
          <${Button} label="Change password" type="submit" variant="secondary" />
        </form>
      <//>
    <//>`,
  ];
}

function KidsCard({ profile }) {
  return html`<${SettingGroup}><${SettingRow} wide>
    <div class="profile-line">
      <${Avatar} profile=${profile} size=${48} />
      <div><strong>${profile.name}</strong><p class="muted">Kids profile</p></div>
    </div>
    <div class="actions"><${Button} label="Switch profile" icon="users" href="#/profiles" /></div>
  <//><//>`;
}
