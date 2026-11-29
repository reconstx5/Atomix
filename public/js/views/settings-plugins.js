// Settings → Plugins (admins): a card per plugin in the plugins folder: its name, version and author, the On/Off switch,
// why it failed to load, its status, what it provides, its actions, each live source's last refresh (with Refresh now)
// and its settings form. The switch saves at once and, once saved, the list is read again in place (nothing else: the
// menus wait, as before); a failed save says why and reads nothing, as before. What is being typed in a settings form stays
// through that read: the fields are filled once, when first drawn.
import { html, useRef, useLayoutEffect } from '../ui.js';
import { Button, EmptyNote } from '../ui/basics.js';
import { Field, Toggle, Select, Panel } from '../ui/forms.js';
import { api } from '../api.js';
import { timeAgo } from '../dom.js';
import { toast } from '../components.js';
import { asPlugins, providesChips, sourceStatus, liveSourceText } from '../settings-rules.js';
import { save } from './settings-save.js';
import { refreshLibraries } from '../app.js';
import { failedToast, failedFromTitle, refreshFailedToast } from '../toast-text.js';

export async function loadTab() {
  const plugins = asPlugins(await api.get('/api/admin/plugins'));
  const liveStatus = plugins.some((p) => p.provides.live?.length) ? await api.get('/api/live/status').catch(() => null) : null;
  return { plugins, liveStatus };
}

export function Tab({ data, reload }) {
  // The reload counter: it changes only when the list has been read again (the switches show the server's value then:
  // after a saved switch or Refresh now).
  const seen = useRef(null);
  if (!seen.current || seen.current.data !== data) seen.current = { data, rev: (seen.current?.rev ?? 0) + 1 };
  const { plugins, liveStatus } = data;
  return [
    html`<div key="head" class="panel-head"><p class="muted">Plugins live in the <code>plugins</code> folder. Drop a new one in and restart Atomix. See docs/PLUGINS.md to write your own.</p></div>`,
    // M01: the tab has no add or install control (a plugin is a folder you drop in), so no action.
    plugins.length ? null : html`<${Panel} key="none"><${EmptyNote} title="No plugins installed" text="Plugins add sources such as IPTV playlists and connected servers." /><//>`,
    plugins.map((p) => html`<${PluginPanel} key=${p.id} p=${p} liveStatus=${liveStatus} rev=${seen.current.rev} reload=${reload} />`),
  ];
}

function PluginPanel({ p, liveStatus, rev, reload }) {
  const chips = providesChips(p);
  async function switchTo(on) {
    try {
      await save(() => api.post(`/api/admin/plugins/${p.id}/enabled`, { enabled: on }), `${p.name} ${on ? 'enabled' : 'disabled'}`, `Couldn't ${on ? 'enable' : 'disable'} ${p.name}`);
    } catch {
      return; // save() has said what went wrong; as before, nothing is read again and the switch stays as flipped
    }
    await reload();
  }
  async function run(e, a) {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const r = await api.post(`/api/admin/plugins/${p.id}/actions/${a.id}`, {});
      toast(r.message, { type: /failed/i.test(r.message) ? 'error' : 'success', timeout: 7000 });
    } catch (err) {
      toast(failedToast(failedFromTitle(a.label), err), { type: 'error' });
    } finally {
      btn.disabled = false;
    }
  }
  const actions = p.enabled && p.actions?.some((a) => a.available) ? p.actions.filter((a) => a.available) : null;
  return html`<section class="panel plugin-panel">
    <div class="plugin-head">
      <div><h2>${p.name}${' '}<small class="muted">${`v${p.version}`}</small></h2><p>${p.description}</p>${p.author ? html`<p class="muted small">${`by ${p.author}`}</p>` : null}</div>
      <${Toggle} label=${p.enabled ? 'On' : 'Off'} checked=${p.enabled} rev=${rev} onChange=${switchTo} />
    </div>
    ${p.error ? html`<p class="form-error">${`Failed to load: ${p.error}`}</p>` : null}
    ${p.enabled && p.status ? html`<p class="muted small plugin-status">${p.status}</p>` : null}
    ${chips.length ? html`<ul class="chips" role="list">${chips.map((x) => html`<li class="chip">${x}</li>`)}</ul>` : null}
    ${actions
      ? html`<div class="actions plugin-actions">${actions.map((a) => html`<${Button} key=${a.id} label=${a.label} icon="sparkle" variant="ghost" onClick=${(e) => run(e, a)} />`)}</div>`
      : null}
    ${p.enabled ? (p.provides.live || []).map((src) => html`<${LiveSource} key=${src.key} source=${src} status=${liveStatus} reload=${reload} />`) : null}
    ${p.settings.length ? html`<${SettingsForm} plugin=${p} />` : null}
  </section>`;
}

/** A plugin's live source on its card: the last refresh (or why it failed), channels without guide, Refresh now. */
function LiveSource({ source, status, reload }) {
  const st = sourceStatus(status, source.key);
  const text = liveSourceText(st, timeAgo);
  if (!text) return null; // not set up yet: its settings below are the next step
  async function refresh(e) {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const r = await api.post(`/api/live/sources/${encodeURIComponent(source.key)}/refresh`, {});
      if (r.ok) toast(`Refreshed — ${r.channels} ${r.channels === 1 ? 'channel' : 'channels'}`, { type: 'success' });
      else toast(refreshFailedToast(source.name, r.error), { type: 'error', timeout: 9000 }); // M15
      refreshLibraries?.()?.catch(() => {}); // the menus and the Live TV tab; not waited for, as before
    } catch (err) {
      toast(refreshFailedToast(source.name, err), { type: 'error', timeout: 9000 }); // M15
    } finally {
      btn.disabled = false;
      reload();
    }
  }
  return html`<div class="plugin-live stack">
    <p><strong>${`${source.name}: `}</strong>${text.line}</p>
    ${st.error ? html`<p class="form-error" role="status">${st.error}</p>` : null}
    ${st.warning ? html`<p class="muted">${st.warning}</p>` : null}
    ${text.unmatched ? html`<details><summary>${text.unmatched.summary}</summary><p class="muted small">${text.unmatched.text}</p></details>` : null}
    ${text.radio ? html`<details><summary>${text.radio.summary}</summary><p class="muted small">${text.radio.text}</p></details>` : null}
    <div class="actions"><${Button} label="Refresh now" icon="refresh" variant="secondary" attrs=${{ class: 'btn btn-secondary plugin-live-refresh' }} onClick=${refresh} /></div>
  </div>`;
}

const optionsOf = (s) => (Array.isArray(s.options) ? s.options : []).map((o) => (o !== null && typeof o === 'object' ? [o.value, o.label || o.value] : [o, o]));
const inputType = (s) => (s.type === 'number' ? 'number' : s.type === 'password' ? 'password' : 'text');
/** The control of setting `i`: each setting draws one element in the form, in order (a Field, or a checkbox label). */
const controlOf = (form, i) => form?.children[i]?.querySelector('input, select, textarea');

/**
 * A plugin's settings, folded under "Settings". The fields are filled once, when first drawn (properties, no
 * attributes); a select shows its value through its options, a textarea holds its text as its child. Save sends every
 * field: booleans from the checkboxes, text from the rest.
 */
function SettingsForm({ plugin }) {
  const form = useRef(null);
  const filled = useRef(new WeakSet());
  useLayoutEffect(() => {
    plugin.settings.forEach((s, i) => {
      const el = controlOf(form.current, i);
      if (!el || filled.current.has(el)) return;
      filled.current.add(el);
      const value = plugin.config[s.key];
      if (s.type === 'boolean') el.checked = Boolean(value);
      else if (el.localName === 'input') el.value = value ?? '';
    });
  });
  async function submit(e) {
    e.preventDefault();
    const values = {};
    plugin.settings.forEach((s, i) => {
      const el = controlOf(e.currentTarget, i);
      values[s.key] = s.type === 'boolean' ? el.checked : el.value;
    });
    await save(() => api.put(`/api/admin/plugins/${plugin.id}/config`, values), `${plugin.name} settings saved`, `Couldn't save ${plugin.name} settings`).catch(() => {});
  }
  const fields = plugin.settings.map((s) => {
    const value = plugin.config[s.key];
    if (s.type === 'boolean') return html`<label class="check"><input type="checkbox" /><span>${s.label}</span></label>`;
    if (s.type === 'select') return html`<${Field} label=${s.label} hint=${s.help}><${Select} options=${optionsOf(s)} value=${value} /><//>`;
    if (s.type === 'textarea') return html`<${Field} label=${s.label} hint=${s.help}><textarea rows=${5}>${value ?? ''}</textarea><//>`;
    return html`<${Field} label=${s.label} hint=${s.help}><input type=${inputType(s)} /><//>`;
  });
  return html`<details class="plugin-settings">
    <summary>Settings</summary>
    <form class="stack plugin-form" ref=${form} onSubmit=${submit}>${fields}<${Button} label="Save settings" type="submit" /></form>
  </details>`;
}
