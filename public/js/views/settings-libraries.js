// Settings → Libraries (admins): "Add library", the connected servers, a panel per library (Scan or Sync now, Edit, and
// for a folder library "Remove missing titles" and Delete), then the collections. With no libraries the collections
// are not drawn (as before). After a dialog's "ok", a save or a delete the tab is read again in place (the menus
// first, where they were before): focus stays on the control used, and after a delete it goes to the row or panel
// that took the deleted one's place, else "Add library".
import { html, useState, useRef, useLayoutEffect } from '../ui.js';
import { Button, EmptyState, Icon, MoreButton } from '../ui/basics.js';
import { Panel } from '../ui/forms.js';
import { api } from '../api.js';
import { timeAgo } from '../dom.js';
import { toast, confirmDialog, TOASTS } from '../components.js';
import { asLibraries, asCollections, libraryCaption, serverState, serverLine, serverGone, LIBRARY_ICON, focusAfterRemove } from '../settings-rules.js';
import { libraryDialog, connectServerDialog, chooseLibrariesDialog, reconnectDialog, renameCollection, collectionDialog } from './settings-dialogs.js';
import { refreshLibraries } from '../app.js';
import { wordLabel, wordShort, wordTitle } from '../word-rules.js';
import { failedToast } from '../toast-text.js';

export async function loadTab() {
  const [libs, servers] = await Promise.all([api.get('/api/libraries'), api.get('/api/servers')]);
  asLibraries(libs, servers);
  const cols = libs.length ? asCollections(await api.get('/api/collections?all=1')) : null;
  return { libs, servers, cols };
}

/** The first button in `el` that the layout shows (the wide one, or the "…" on a phone). */
const shownButton = (el) => el && [...el.querySelectorAll('button')].find((b) => b.getClientRects().length > 0);

export function Tab({ data: { libs, servers, cols }, reload }) {
  const head = useRef(null);
  const serverList = useRef(null);
  const colBody = useRef(null);
  const panels = useRef(new Map()); // library id → its panel
  const [focus, setFocus] = useState(null); // { kind, id } after a delete: whose first action gets the focus
  useLayoutEffect(() => {
    if (!focus) return;
    const at = (list, items) => list?.children[items.findIndex((x) => x.id === focus.id)];
    const el = focus.id == null ? null : focus.kind === 'library' ? panels.current.get(focus.id) : focus.kind === 'server' ? at(serverList.current, servers) : at(colBody.current, cols || []);
    (shownButton(el) || shownButton(head.current))?.focus();
  }, [focus]);
  // The menus first (they list the libraries), then this tab. A failed read of the menus is left to reload()'s toast.
  const refreshed = async () => {
    await refreshLibraries().catch(() => {});
    await reload();
  };
  // After a dialog: read again (by `then`) only when it answered "ok".
  const ok = async (dialog, then = reload) => (await dialog()) === 'ok' && then();
  // A delete: asked first; then sent, read again (by `then`), and the focus moves to what took the row's place.
  async function remove(kind, items, x, [title, text, confirm], path, then) {
    if (!(await confirmDialog(title, text, { confirm, danger: true }))) return;
    const ids = items.map((y) => y.id);
    await api.del(path);
    await then();
    setFocus({ kind, id: focusAfterRemove(ids, x.id) });
  }
  const actions = {
    ok,
    reload,
    refreshed,
    removeServer: (s) =>
      remove('server', servers, s, [wordTitle('disconnectServer', s.name), 'Its libraries leave Atomix, with everyone’s watch history for them. Nothing changes on that server.', wordLabel('disconnectServer')], `/api/servers/${s.id}`, refreshed),
    removeLibrary: (lib) =>
      remove('library', libs, lib, [wordTitle('deleteLibrary', lib.name), 'This removes it from Atomix (and everyone’s watch history for it). Your files stay where they are.', wordLabel('deleteLibrary')], `/api/libraries/${lib.id}`, refreshed),
    removeCollection: (c) => remove('collection', cols, c, [wordTitle('deleteCollection'), `“${c.name}” goes; the films stay.`, wordLabel('deleteCollection')], `/api/collections/${c.id}`, reload),
  };
  const gone = new Set(servers.flatMap((s) => s.libraries.filter((l) => l.gone).map((l) => l.id)));
  return [
    html`<div key="head" class="panel-head" ref=${head}>
      <p class="muted">Point Atomix at folders on this computer or server, or connect a media server you already run. They are scanned automatically.</p>
      <${Button} label="Add library" icon="plus" variant="primary" autofocus=${true} onClick=${() => ok(() => libraryDialog(), refreshed)} />
    </div>`,
    html`<${ServersPanel} key="servers" servers=${servers} listRef=${serverList} actions=${actions} />`,
    libs.length
      ? libs.map((lib) => html`<${LibraryPanel} key=${`lib-${lib.id}`} lib=${lib} gone=${gone} panels=${panels} actions=${actions} />`)
      : html`<${Panel} key="none"><${EmptyState} title="No libraries yet" text="Add your movie folder first, then your TV folder." icon="film" level=${2} /><//>`,
    cols ? html`<${CollectionsPanel} key="collections" cols=${cols} bodyRef=${colBody} actions=${actions} />` : null,
  ];
}

/** Connected servers (Jellyfin, Emby, Plex, Atomix): each with its state, Sync now or Sign in again, Libraries…, Remove. */
function ServersPanel({ servers, listRef, actions: { ok, refreshed, removeServer } }) {
  return html`<section class="panel servers-panel">
    <div class="panel-head">
      <div>
        <h2>Connected servers</h2>
        <p class="muted">A Jellyfin, Emby, Plex or Atomix server you already run. Its libraries appear beside your own and play through this Atomix.</p>
      </div>
      <${Button} label="Connect a server…" icon="plus" variant="primary" onClick=${() => ok(() => connectServerDialog(), refreshed)} />
    </div>
    ${servers.length
      ? html`<div class="server-list" ref=${listRef}>
          ${servers.map((s) => {
            const st = serverState(s, timeAgo);
            return html`<div key=${s.id} class="server-row" data-id=${s.id}>
              <${Icon} name="server" size=${28} />
              <div class="server-info">
                <h3>${s.name}</h3>
                <p class="muted">${serverLine(s)}</p>
                <p class=${`server-state${st.bad ? ' bad' : ''}`}>${st.bad ? html`<${Icon} name="info" size=${16} />` : null}${st.text}${serverGone(s)}</p>
              </div>
              <div class="actions">
                ${s.status === 'unauthorized'
                  ? html`<${Button} label="Sign in again" icon="lock" variant="primary" onClick=${() => ok(() => reconnectDialog(s))} />`
                  : html`<${Button} label="Sync now" icon="refresh" onClick=${async () => (await api.post(`/api/servers/${s.id}/sync`, {}), toast(`Syncing ${s.name}…`))} />`}
                <${Button} label="Libraries…" icon="grid" variant="ghost" onClick=${() => ok(() => chooseLibrariesDialog(s), refreshed)} />
                <${Button} label=${wordLabel('disconnectServer')} icon="trash" variant="danger" onClick=${() => removeServer(s)} />
              </div>
            </div>`;
          })}
        </div>`
      : html`<${EmptyState} title="No servers connected" icon="cloud" level=${3} />`}
  </section>`;
}

/**
 * A library's panel. "Remove missing titles" clears the catalogue entries whose files are already gone (nothing on disk is touched); it counts them first, then asks inside the panel with the focus on Remove;
 * Cancel (or the removal) puts the focus back on the panel's first action.
 */
function LibraryPanel({ lib, gone, panels, actions: { ok, refreshed, removeLibrary } }) {
  const box = useRef(null);
  const [ask, setAsk] = useState(null); // { count } while the question is open
  const open = useRef(false); // the question is open (a second "Remove missing titles" does nothing then)
  const move = useRef(null); // after the question opens or closes: 'remove' or 'first' (the panel's first action)
  useLayoutEffect(() => {
    const map = panels.current;
    const el = box.current;
    map.set(lib.id, el);
    return () => map.get(lib.id) === el && map.delete(lib.id);
  }, []);
  useLayoutEffect(() => {
    const to = move.current;
    move.current = null;
    if (to === 'remove') box.current.querySelector('.library-confirm button')?.focus();
    else if (to === 'first') box.current.querySelector('.actions button')?.focus();
  }, [ask]);
  const remote = Boolean(lib.serverId);
  async function removeMissing() {
    if (open.current) return;
    const r = await api.post(`/api/admin/libraries/${lib.id}/remove-missing`, { dryRun: true });
    if (!r || typeof r !== 'object') return; // not an answer that says how many: nothing to ask
    if (!r.count) return toast('Nothing missing. Every title in this library still has its file.'); // M11
    if (open.current) return;
    open.current = true;
    move.current = 'remove';
    setAsk({ count: r.count });
  }
  const close = () => {
    open.current = false;
    move.current = 'first';
    setAsk(null);
  };
  async function removeThem(e) {
    e.currentTarget.disabled = true;
    const r = await api.post(`/api/admin/libraries/${lib.id}/remove-missing`, {}).catch((err) => (toast(failedToast("Couldn't remove the missing titles", err), { type: 'error' }), null));
    close();
    if (r) {
      toast(r.removed === 1 ? 'Removed 1 title' : `Removed ${r.removed} titles`);
      await refreshed();
    }
  }
  return html`<section class=${`panel library-panel${remote ? ' library-remote' : ''}`} ref=${box}>
    <div class="library-panel-head">
      <${Icon} name=${remote ? 'cloud' : LIBRARY_ICON[lib.type] || 'film'} size=${28} />
      <div><h2>${lib.name}</h2><p class="muted">${libraryCaption(lib, gone, timeAgo)}</p></div>
    </div>
    ${remote ? null : html`<ul class="plain-list">${lib.paths.map((p) => html`<li><code>${p}</code></li>`)}</ul>`}
    <div class="actions">
      <${Button}
        label=${remote ? 'Sync now' : 'Scan now'}
        icon="refresh"
        onClick=${async () => (await api.post(`/api/libraries/${lib.id}/scan`, {}), remote ? TOASTS.syncStarted() : TOASTS.scanStarted())}
      />
      <${Button} label="Edit" icon="edit" variant="ghost" onClick=${() => ok(() => libraryDialog(lib), refreshed)} />
      ${remote ? null : html`<${MoreButton} title=${lib.name} items=${[{ label: wordLabel('removeMissingTitles'), icon: 'trash', onSelect: removeMissing }]} />`}
      ${remote ? null : html`<${Button} label=${wordLabel('deleteLibrary')} icon="trash" variant="danger" onClick=${() => removeLibrary(lib)} />`}
    </div>
    ${ask
      ? html`<div class="library-confirm" role="group" aria-label=${wordLabel('removeMissingTitles')}>
          <p>${ask.count === 1 ? 'Remove 1 title whose file is gone?' : `Remove ${ask.count} titles whose files are gone?`}</p>
          <div class="actions">
            <${Button} label=${wordShort('removeMissingTitles')} variant="danger" onClick=${removeThem} />
            <${Button} label="Cancel" variant="ghost" onClick=${close} />
          </div>
        </div>`
      : null}
  </section>`;
}

/** Collections: TMDB film series (Rename, Hide or Show) and hand-made ones (Edit, Rename, Delete), and "Add a collection". */
function CollectionsPanel({ cols, bodyRef, actions: { ok, reload, removeCollection } }) {
  async function hide(c) {
    await api.patch(`/api/collections/${c.id}`, { hidden: !c.hidden });
    await reload();
  }
  return html`<section class="panel collections-panel">
    <div class="panel-head">
      <div>
        <h2>Collections</h2>
        <p class="muted">Film series come from TMDB as your films are matched. Make your own from films and shows.</p>
      </div>
      <${Button} label="Add a collection" icon="plus" variant="primary" onClick=${() => ok(() => collectionDialog(null))} />
    </div>
    ${cols.length
      ? html`<div class="table-scroll">
          <table class="table">
            <thead><tr><th scope="col">Name</th><th scope="col">In your library</th><th scope="col">From</th><th scope="col"><span class="visually-hidden">Actions</span></th></tr></thead>
            <tbody ref=${bodyRef}>
              ${cols.map(
                (c) => html`<tr key=${c.id}>
                  <td>${c.name}</td>
                  <td class="muted">${`${c.owned} of ${c.total}`}</td>
                  <td class="muted">${c.manual ? 'Hand-made' : 'TMDB'}${c.hidden ? ' · hidden' : ''}</td>
                  <td class="row-actions">
                    ${c.manual ? html`<${Button} label="Edit" icon="edit" variant="ghost" onClick=${() => ok(() => collectionDialog(c))} />` : null}
                    <${Button} label="Rename" icon="edit" variant="ghost" onClick=${() => ok(() => renameCollection(c))} />
                    ${c.manual
                      ? html`<${Button} label=${wordShort('deleteCollection')} icon="trash" variant="ghost" onClick=${() => removeCollection(c)} />`
                      : html`<${Button} label=${c.hidden ? 'Show' : 'Hide'} icon=${c.hidden ? 'eye' : 'eyeOff'} variant="ghost" onClick=${() => hide(c)} />`}
                  </td>
                </tr>`,
              )}
            </tbody>
          </table>
        </div>`
      : // M10: its action is the "Add a collection" button in this panel's head.
        html`<${EmptyState} title="No collections yet" text="Collections group titles across a library, by hand or from TMDB." icon="list" level=${3} />`}
  </section>`;
}
