// Settings → Users: everyone who can sign in, with their role, libraries, downloads and last sign-in; Edit, Delete
// (not your own) and "Add person". After a dialog's "ok" or a delete the list is read again in place: focus stays on
// the control used, and after a delete it goes to the row that took the deleted one's place (else the one before).
import { html, useState, useRef, useLayoutEffect, useAppState } from '../ui.js';
import { Button } from '../ui/basics.js';
import { RowActions, Panel } from '../ui/forms.js';
import { api } from '../api.js';
import { timeAgo } from '../dom.js';
import { confirmDialog } from '../components.js';
import { asRows, focusAfterRemove, countNoun } from '../settings-rules.js';
import { userDialog } from './settings-dialogs.js';
import { focusRowAction } from './settings-save.js';
import { wordLabel, wordShort, wordTitle } from '../word-rules.js';

export async function loadTab() {
  return asRows(await api.get('/api/users'));
}

export function Tab({ data: users, reload }) {
  const meId = useAppState((s) => s.user?.id);
  const head = useRef(null);
  const body = useRef(null);
  const [focus, setFocus] = useState(null); // { id } after a delete: the row whose first action gets the focus
  useLayoutEffect(() => {
    if (focus) focusRowAction(body.current, users, focus.id, head.current);
  }, [focus]);
  const edited = async (u) => (await userDialog(u)) === 'ok' && reload();
  async function remove(u) {
    if (!(await confirmDialog(wordTitle('deleteUser', u.username), 'Their watch history will be removed too.', { confirm: wordLabel('deleteUser'), danger: true }))) return;
    const ids = users.map((x) => x.id);
    await api.del(`/api/users/${u.id}`);
    await reload();
    setFocus({ id: focusAfterRemove(ids, u.id) });
  }
  return [
    html`<div key="head" class="panel-head" ref=${head}>
      <p class="muted">Everyone gets their own watch history and preferences.</p>
      <${Button} label="Add person" icon="plus" variant="primary" onClick=${() => edited()} />
    </div>`,
    html`<${Panel} key="table">
      <div class="table-wrap"><table class="table">
        <thead><tr>${['Name', 'Role', 'Last sign-in', ''].map((c) => html`<th scope="col">${c}</th>`)}</tr></thead>
        <tbody ref=${body}>
          ${users.map(
            (u) => html`<tr key=${u.id}>
              <td><strong>${u.displayName}</strong><br /><small class="muted">${u.username}</small></td>
              <td>
                ${u.role === 'admin' ? 'Admin' : 'Viewer'}
                ${u.libraryAccess ? html`<br /><small class="muted">${`${u.libraryAccess.length} ${countNoun(u.libraryAccess.length, 'library', 'libraries')}`}</small>` : null}
                ${u.role !== 'admin' && u.canDownload ? html`<br /><small class="muted">Downloads</small>` : null}
              </td>
              <td>${timeAgo(u.lastLogin)}</td>
              <td class="row-actions-cell">
                <${RowActions}
                  title=${u.username}
                  items=${[
                    { label: 'Edit', icon: 'edit', title: `Edit ${u.username}`, onSelect: () => edited(u) },
                    u.id !== meId ? { label: wordShort('deleteUser'), icon: 'trash', danger: true, title: `Delete ${u.username}`, onSelect: () => remove(u) } : null,
                  ]}
                />
              </td>
            </tr>`,
          )}
        </tbody>
      </table></div>
    <//>`,
  ];
}
