// Settings cards for Home you can arrange (v0.22): Profile → Home screen (this profile's arrangement) and Server → Home
// screen (the household's default and its web apps). Both are components; the web-app dialog's body is still elements.
import { html, useState, useRef, useEffect, useLayoutEffect } from '../ui.js';
import { Button } from '../ui/basics.js';
import { RowActions, SettingGroup, SettingRow } from '../ui/forms.js';
import { api } from '../api.js';
import { h } from '../dom.js';
import { toast, openDialog, field, confirmDialog } from '../components.js';
import { asWebApps, loadFailedToast, WHAT } from '../settings-rules.js';
import { useLatest } from './settings-save.js';
import { wordLabel, wordTitle } from '../word-rules.js';
import { failedToast } from '../toast-text.js';

const HOME_STATUS = {
  household: 'Choose which rows Home shows and in what order.',
  profile: 'This profile has its own arrangement.',
  reset: 'Home follows the household arrangement again.',
};

/** Profile → Home screen: open the editor; reset this profile's own arrangement (when it has one). */
export function HomeCard() {
  const [status, setStatus] = useState('household');
  const actions = useRef(null);
  const ask = useLatest();
  useEffect(() => {
    const current = ask();
    api
      .get('/api/home/layout')
      .then((d) => {
        if (current() && d.source === 'profile') setStatus('profile');
      })
      .catch(() => {});
  }, []);
  // The Reset button has gone: the focus goes to the first action left (Arrange home).
  useLayoutEffect(() => {
    if (status === 'reset') actions.current?.querySelector('a, button')?.focus();
  }, [status]);
  const reset = async () => {
    await api.del('/api/home/layout');
    setStatus('reset');
  };
  return html`<${SettingGroup} id="home-screen"><${SettingRow} wide>
    <p class="muted">${HOME_STATUS[status]}</p>
    <div class="actions" ref=${actions}>
      <${Button} label="Arrange home" icon="edit" href="#/arrange-home" />
      ${status === 'profile' ? html`<${Button} label="Reset to household" icon="refresh" variant="ghost" onClick=${reset} />` : null}
    </div>
  <//><//>`;
}

/** The web-app dialog (Add, or Edit `existing`): its body is still built as elements. The name typed on "ok", else null. */
async function appDialog(existing) {
  const name = h('input', { value: existing?.name || '', required: true, maxlength: 40, 'data-autofocus': true });
  const url = h('input', { value: existing?.url || '', required: true, type: 'url', placeholder: 'https://' });
  const image = h('input', { value: '', type: 'url', placeholder: existing?.image ? 'Leave empty to keep the picture' : 'Optional' });
  const kids = h('input', { type: 'checkbox', checked: Boolean(existing?.kids) });
  const out = await openDialog({
    title: existing ? `Edit ${existing.name}` : 'Add a web app',
    body: h('div', { class: 'stack' }, field('Name', name), field('Address', url), field('Picture address', image, 'A logo or picture for the tile. Without one, the tile shows the first letter.'), h('label', { class: 'check' }, kids, h('span', {}, 'For Kids (Kids profiles see this one)'))),
    actions: [
      { label: 'Cancel', value: 'cancel' },
      { label: existing ? 'Save' : 'Add', value: 'ok', variant: 'primary' },
    ],
    onSubmit: async () => {
      const body = { name: name.value, url: url.value, kids: kids.checked, ...(image.value.trim() ? { imageUrl: image.value.trim() } : {}) };
      const r = existing ? await api.patch(`/api/admin/web-apps/${existing.id}`, body) : await api.post('/api/admin/web-apps', body);
      if (r.imageError) toast(r.imageError, { type: 'error' });
      return true;
    },
  });
  return out === 'ok' ? name.value.trim() : null;
}

/**
 * The web apps as the Server tab holds them: `first`, the list it loaded, then what refresh() reads after a change (a
 * failure says so and keeps the rows). `focus`: the name whose row refresh() was asked to focus, when that is done.
 */
export function useWebApps(first) {
  const [apps, setApps] = useState(first);
  const [focus, setFocus] = useState(null);
  const ask = useLatest();
  async function refresh(focusName) {
    const current = ask();
    try {
      const next = asWebApps(await api.get('/api/admin/web-apps'));
      if (!current()) return;
      setApps(next);
      if (focusName) setFocus({ name: focusName });
    } catch (err) {
      if (current()) toast(loadFailedToast(err, WHAT.server), { type: 'error' });
    }
  }
  return { apps, focus, refresh };
}

/**
 * Server → Home screen: the household's arrangement and the web apps (shortcut tiles to sites with no API). `home`:
 * useWebApps()'s.
 */
export function HouseholdHome({ home }) {
  const { apps, focus, refresh } = home;
  const list = useRef(null);
  const seen = useRef(focus); // one from before this was on the page moves no focus
  // After a dialog's "ok": the first button of the row whose text starts with the name typed, as today.
  useLayoutEffect(() => {
    if (focus !== seen.current) [...list.current.querySelectorAll('.webapp-row')].find((r) => r.textContent.startsWith(focus.name))?.querySelector('button')?.focus();
  }, [focus]);
  async function edit(existing) {
    const name = await appDialog(existing);
    if (name !== null) refresh(name);
  }
  async function remove(a) {
    if (!(await confirmDialog(wordTitle('removeFromHome', a.name), 'Its tile leaves everyone’s Home.', { confirm: wordLabel('removeFromHome'), danger: true }))) return;
    try {
      await api.del(`/api/admin/web-apps/${a.id}`);
    } catch (err) {
      return toast(failedToast(`Couldn't remove ${a.name}`, err), { type: 'error' });
    }
    refresh();
  }
  return html`<${SettingGroup} id="home-screen"><${SettingRow} wide hint="The arrangement every profile starts with. A profile that changes its own Home keeps its changes; Reset to household brings this one back. Saves on its own.">
    <div class="actions"><${Button} label="Arrange the household’s Home" icon="edit" href="#/arrange-home?scope=household" /></div>
  <//><//>
  <${SettingGroup} title="Web apps"><${SettingRow} wide hint="Saves on its own.">
    <ul class="webapp-list" role="list" ref=${list}>
      ${apps.length
        ? apps.map(
            (a) => html`<li key=${a.id} class="webapp-row">
              <span class="webapp-name">${a.name}${a.kids ? html`<span class="muted"> · for Kids</span>` : null}</span>
              <span class="webapp-url muted">${a.url}</span>
              <${RowActions}
                title=${a.name}
                items=${[
                  { label: 'Edit', icon: 'edit', onSelect: () => edit(a) },
                  { label: wordLabel('removeFromHome'), icon: 'trash', danger: true, onSelect: () => remove(a) },
                ]}
              />
            </li>`,
          )
        : html`<li class="muted">No web apps yet. A web app is a tile on Home that opens a site (one with no Atomix add-on) in a new tab.</li>`}
    </ul>
    <div class="actions"><${Button} label="Add a web app" icon="plus" onClick=${() => edit(null)} /></div>
  <//><//>`;
}
