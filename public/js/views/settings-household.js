// Settings → Household: the household's profiles, each with Edit and (unless it is the main profile) Delete, and
// "Add profile". After a dialog's "ok" or a delete the list is read again in place: focus stays on the control used,
// and after a delete it goes to the row that took the deleted one's place (else the one before, else "Add profile").
import { html, useState, useRef, useLayoutEffect, useAppState } from '../ui.js';
import { Button } from '../ui/basics.js';
import { RowActions, Avatar } from '../ui/forms.js';
import { api } from '../api.js';
import { confirmDialog } from '../components.js';
import { asRows, profileSummary, focusAfterRemove } from '../settings-rules.js';
import { profileDialog } from './settings-dialogs.js';
import { focusRowAction } from './settings-save.js';
import { wordLabel, wordShort, wordTitle } from '../word-rules.js';

export async function loadTab() {
  return asRows(await api.get('/api/profiles'));
}

export function Tab({ data: profiles, reload }) {
  const meId = useAppState((s) => s.profile?.id);
  const head = useRef(null);
  const list = useRef(null);
  const [focus, setFocus] = useState(null); // { id } after a delete: the row whose first action gets the focus
  useLayoutEffect(() => {
    if (focus) focusRowAction(list.current, profiles, focus.id, head.current);
  }, [focus]);
  const edited = async (p) => (await profileDialog(p)) === 'ok' && reload();
  async function remove(p) {
    if (!(await confirmDialog(wordTitle('deleteProfile', p.name), 'Their watch history and preferences will be removed.', { confirm: wordLabel('deleteProfile'), danger: true }))) return;
    const ids = profiles.map((x) => x.id);
    await api.del(`/api/profiles/${p.id}`);
    await reload();
    setFocus({ id: focusAfterRemove(ids, p.id) });
  }
  return [
    html`<div key="head" class="panel-head" ref=${head}>
      <p class="muted">Each profile has its own watch history, Continue Watching row and preferences. Kids profiles only see titles up to the rating you choose.</p>
      <${Button} label="Add profile" icon="plus" variant="primary" autofocus=${true} onClick=${() => edited()} />
    </div>`,
    html`<ul key="list" class="profile-list" role="list" ref=${list}>
      ${profiles.map(
        (p) => html`<li key=${p.id} class="panel profile-row">
          <${Avatar} profile=${p} size=${56} />
          <div class="profile-row-info"><h2>${p.name}${p.id === meId ? html`<span class="chip">You</span>` : null}</h2><p class="muted">${profileSummary(p)}</p></div>
          <${RowActions}
            title=${p.name}
            items=${[
              { label: 'Edit', icon: 'edit', title: `Edit ${p.name}`, onSelect: () => edited(p) },
              p.isPrimary ? null : { label: wordShort('deleteProfile'), icon: 'trash', danger: true, title: `Delete ${p.name}`, onSelect: () => remove(p) },
            ]}
          />
        </li>`,
      )}
    </ul>`,
  ];
}
