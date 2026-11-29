// Settings dialogs: the pop-ups the Settings tabs open (profile, library, connected server, collection, user), plus the
// folder picker, the library picker and the `select` helper they use. Moved out of settings.js unchanged.
import { api } from '../api.js';
import { h, icon, clear } from '../dom.js';
import { button, emptyNote, toast, openDialog, field, toggle, spinner, avatar, AVATAR_NAMES, rovingRadios, TOASTS } from '../components.js';
import { state, applyTheme, canAdmin, renderNav } from '../app.js';
import { KIDS_LEVELS, LIBRARY_NOUN, SERVER_KINDS } from '../settings-rules.js';
import { wordShort } from '../word-rules.js';
import { failedToast } from '../toast-text.js';

/** Checkboxes for picking libraries; returns { el, value() } where value() is null for "all". */
function libraryPicker(libraries, selected, { allLabel = 'All libraries' } = {}) {
  const all = h('input', { type: 'checkbox', checked: selected == null });
  const boxes = (libraries || []).map((l) => ({ id: l.id, box: h('input', { type: 'checkbox', checked: selected == null || selected.includes(l.id), disabled: selected == null }) }));
  all.addEventListener('change', () => {
    for (const b of boxes) {
      b.box.disabled = all.checked;
      if (all.checked) b.box.checked = true;
    }
  });
  const el = h(
    'fieldset',
    { class: 'library-picker' },
    h('legend', {}, 'Libraries'),
    h('label', { class: 'check' }, all, h('span', {}, allLabel)),
    boxes.map((b, i) => h('label', { class: 'check indent' }, b.box, h('span', {}, libraries[i].name))),
  );
  return { el, value: () => (all.checked ? null : boxes.filter((b) => b.box.checked).map((b) => b.id)) };
}

const select = (options, value, attrs = {}) =>
  h('select', attrs, options.map(([v, label]) => h('option', { value: v, selected: String(value) === String(v) }, label)));

export async function profileDialog(existing) {
  const p = existing || { name: '', avatar: AVATAR_NAMES[Math.floor(Math.random() * AVATAR_NAMES.length)], kids: false, maxAge: 10, allowUnrated: false, libraries: null, hasPin: false };
  const name = h('input', { value: p.name, required: true, maxlength: 30, 'data-autofocus': true });
  let chosenAvatar = p.avatar;
  const avatars = h(
    'div',
    { class: 'avatar-choices', role: 'radiogroup', 'aria-label': 'Colour' },
    AVATAR_NAMES.map((a) => {
      const b = h('button', { type: 'button', role: 'radio', class: 'avatar-choice', 'aria-checked': String(a === chosenAvatar), 'aria-label': a, onClick: () => {
        chosenAvatar = a;
        for (const c of avatars.children) c.setAttribute('aria-checked', String(c === b));
      } }, avatar({ name: name.value || '?', avatar: a }, 40));
      return b;
    }),
  );
  rovingRadios(avatars);
  name.addEventListener('input', () => {
    for (const el of avatars.querySelectorAll('.avatar')) el.textContent = (name.value.trim()[0] || '?').toUpperCase();
  });
  const kids = h('input', { type: 'checkbox', checked: p.kids, disabled: p.isPrimary });
  const level = select(KIDS_LEVELS, p.maxAge ?? 10);
  const unrated = h('input', { type: 'checkbox', checked: p.allowUnrated });
  const kidsOptions = h('div', { class: 'stack kids-options', hidden: !p.kids }, field('Allowed ratings', level, 'Titles rated above this are hidden. Ratings come from TMDB or .nfo files.'), h('label', { class: 'check' }, unrated, h('span', {}, 'Also show titles with no rating (home videos, add-ons)')));
  kids.addEventListener('change', () => (kidsOptions.hidden = !kids.checked));
  const libs = libraryPicker(state.libraries, p.libraries, { allLabel: 'All libraries this account can see' });
  const liveGroups = canAdmin() ? await liveGroupsField(existing) : null;
  // Only on a Kids profile (ticking "Kids profile" brings it in).
  if (liveGroups) {
    if (kids.checked) kidsOptions.append(liveGroups.el);
    kids.addEventListener('change', () => (kids.checked ? kidsOptions.append(liveGroups.el) : liveGroups.el.remove()));
  }
  const pin = h('input', { type: 'password', inputmode: 'numeric', pattern: '[0-9]{4,8}', maxlength: 8, autocomplete: 'new-password', placeholder: p.hasPin ? 'Leave empty to keep' : 'Optional' });
  const removePin = p.hasPin ? h('input', { type: 'checkbox' }) : null;

  const body = h(
    'div',
    { class: 'stack' },
    field('Name', name),
    h('div', {}, h('p', { class: 'field-label' }, 'Colour'), avatars),
    h('label', { class: 'check' }, kids, h('span', {}, p.isPrimary ? "Kids profile (the main profile can't be one)" : 'Kids profile')),
    kidsOptions,
    libs.el,
    field('PIN', pin, 'Ask for 4–8 digits before anyone can open this profile. Set one on grown-up profiles so kids can’t switch into them.'),
    removePin ? h('label', { class: 'check' }, removePin, h('span', {}, 'Remove the PIN')) : null,
  );
  return openDialog({
    title: existing ? `Edit ${existing.name}` : 'Add a profile',
    wide: true,
    body,
    actions: [
      { label: 'Cancel', value: 'cancel' },
      { label: existing ? 'Save' : 'Add profile', value: 'ok', variant: 'primary' },
    ],
    onSubmit: async () => {
      const payload = { name: name.value.trim(), avatar: chosenAvatar, kids: kids.checked, maxAge: Number(level.value), allowUnrated: unrated.checked, libraries: libs.value() };
      if (removePin?.checked) payload.pin = null;
      else if (pin.value) payload.pin = pin.value;
      const saved = existing ? await api.patch(`/api/profiles/${existing.id}`, payload) : await api.post('/api/profiles', payload);
      if (liveGroups && saved.kids) await api.put(`/api/profiles/${saved.id}/live-groups`, liveGroups.value());
      if (saved.id === state.profile.id) {
        state.profile = saved;
        applyTheme();
        renderNav();
      }
      toast(existing ? 'Profile saved' : `${saved.name} added`, { type: 'success' });
      return true;
    },
  });
}

/**
 * A Kids profile's Live TV: a box per group per source; none ticked means no Live TV for them. Null when no live
 * source has channels.
 */
async function liveGroupsField(existing) {
  const status = await api.get('/api/live/status').catch(() => null);
  const sources = (status?.sources || []).filter((s) => s.channels > 0 && s.groups?.length);
  if (!sources.length) return null;
  const ticked = existing?.kids ? await api.get(`/api/profiles/${existing.id}/live-groups`).catch(() => []) : [];
  const on = new Set(ticked.map((g) => `${g.source}\u0000${g.group}`));
  const boxes = [];
  const el = h(
    'fieldset',
    { class: 'stack live-groups-field' },
    h('legend', {}, 'Live TV groups'),
    h('p', { class: 'muted small' }, 'Kids see only the channels in the groups ticked here. None ticked: no Live TV.'),
    sources.map((s) =>
      h(
        'div',
        { class: 'live-groups-source' },
        sources.length > 1 ? h('p', { class: 'field-label' }, s.name) : null,
        h(
          'div',
          { class: 'live-groups-boxes' },
          s.groups.map((g) => {
            const box = h('input', { type: 'checkbox', checked: on.has(`${s.id}\u0000${g}`) });
            boxes.push({ box, source: s.id, group: g });
            return h('label', { class: 'check' }, box, h('span', {}, g));
          }),
        ),
      ),
    ),
  );
  // Only the sources shown here are replaced: ticks for a source not listed (no channels or groups right now) stay.
  return { el, value: () => ({ sources: sources.map((s) => s.id), groups: boxes.filter((b) => b.box.checked).map((b) => ({ source: b.source, group: b.group })) }) };
}

// ---------------- Folder picker ----------------
async function pickFolder(startPath = '') {
  let current = startPath;
  let chosen = null;
  const list = h('ul', { class: 'folder-list', role: 'list' });
  const pathLabel = h('code', { class: 'folder-path' });
  async function open(p) {
    clear(list).append(spinner('Loading folders'));
    try {
      const data = await api.get(`/api/admin/fs?path=${encodeURIComponent(p)}`);
      current = data.path;
      pathLabel.textContent = data.path || 'Choose a drive or folder';
      clear(list);
      if (data.parent !== null) list.append(h('li', {}, h('button', { type: 'button', class: 'folder-item', onClick: () => open(data.parent) }, icon('back', { size: 18 }), ' Up one level')));
      for (const d of data.dirs) list.append(h('li', {}, h('button', { type: 'button', class: 'folder-item', onClick: () => open(d.path) }, icon('folder', { size: 18 }), ` ${d.name}`)));
      if (!data.dirs.length) list.append(h('li', { class: 'muted' }, 'No sub-folders here.'));
      list.querySelector('button')?.focus();
    } catch (err) {
      clear(list).append(h('li', { class: 'form-error' }, failedToast("Couldn't open that folder", err)));
    }
  }
  open(startPath);
  const result = await openDialog({
    title: 'Choose a folder',
    wide: true,
    body: h('div', {}, pathLabel, list),
    actions: [
      { label: 'Cancel', value: 'cancel' },
      { label: 'Use this folder', value: 'ok', variant: 'primary' },
    ],
    onSubmit: () => {
      if (!current) {
        toast('Open a folder first');
        return false;
      }
      chosen = current;
      return true;
    },
  });
  return result === 'ok' ? chosen : null;
}

const LIBRARY_HINTS = {
  movies: 'Example: Movies/Movie Title (2010)/Movie Title (2010).mkv — one folder per movie is best, but loose files work too.',
  tv: 'Example: TV/Show Name (2019)/Season 01/Show Name S01E01.mkv',
  music: 'Example: Music/Artist/Album (2004)/01 - Song.flac — artist, album and track numbers are read from the tags when the files have them. Put cover.jpg in the album folder for artwork.',
  podcasts: 'A folder for the episodes Atomix downloads. Add podcasts from the library page with Subscribe.',
  audiobooks: 'Example: Audiobooks/Author/Book Title/01.mp3 — a folder of files is one book; a single .m4b is one book with its chapters.',
  books: 'Example: Books/Author/Book Title.epub — the title, author, series and cover are read from the book.',
  comics: 'Example: Comics/Series Name/Series Name 012.cbz — a folder of pictures is one comic too. .cbr and .cb7 need 7-Zip (Settings → Dashboard).',
};

export async function libraryDialog(lib) {
  const name = h('input', { value: lib?.name || '', required: true, maxlength: 60, placeholder: 'e.g. Movies' });
  if (lib?.serverId) {
    // A connected server's library: the server owns its folders and media, so only the name is ours to change.
    return openDialog({
      title: `Edit ${lib.name}`,
      body: h('div', { class: 'stack' }, field('Name', name, `On ${lib.serverName}. What it holds is set on that server.`)),
      actions: [
        { label: 'Cancel', value: 'cancel' },
        { label: 'Save', value: 'ok', variant: 'primary' },
      ],
      onSubmit: async () => {
        await api.put(`/api/libraries/${lib.id}`, { name: name.value.trim() });
        TOASTS.saved('Library');
        return true;
      },
    });
  }
  const type = select(
    [
      ['movies', 'Movies'],
      ['tv', 'TV shows'],
      ['music', 'Music'],
      ['podcasts', 'Podcasts'],
      ['audiobooks', 'Audiobooks'],
      ['books', 'Books (EPUB)'],
      ['comics', 'Comics (CBZ, CBR, CB7)'],
    ],
    lib?.type || 'movies',
    { disabled: Boolean(lib) },
  );
  const paths = [...(lib?.paths || [])];
  const list = h('ul', { class: 'path-list', role: 'list' });
  const newPath = h('input', { placeholder: 'D:\\Movies  or  /media/movies', 'aria-label': 'Folder path' });
  const previews = h('input', { type: 'checkbox', checked: lib?.options?.previews !== false });
  const previewsRow = h('label', { class: 'check', hidden: !['movies', 'tv'].includes(type.value) }, previews, h('span', {}, 'Make seek-bar previews'));
  function renderPaths() {
    clear(list);
    if (!paths.length) list.append(h('li', { class: 'muted' }, emptyNote({ title: 'No folders yet', text: 'Add the folders this library reads from.' }))); // M06: its action is the "Add a folder" button under the list
    paths.forEach((p, i) =>
      list.append(h('li', {}, icon('folder', { size: 18 }), h('code', {}, p), button('', { icon: 'trash', variant: 'ghost', title: `Remove ${p}`, onClick: () => (paths.splice(i, 1), renderPaths()) }))),
    );
  }
  renderPaths();
  const addPath = () => {
    const v = newPath.value.trim();
    if (v && !paths.includes(v)) paths.push(v);
    newPath.value = '';
    renderPaths();
  };
  newPath.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addPath();
    }
  });
  const body = h(
    'div',
    { class: 'stack' },
    h('div', { class: 'form-grid' }, field('Name', name), field('Type', type, lib ? "Type can't be changed after creation." : 'TV expects Show/Season folders; music is sorted by its tags.')),
    h('div', {}, h('p', { class: 'field-label', id: 'folders-label' }, 'Folders'), list, h('div', { class: 'inline-fields' }, newPath, button('Add a folder', { icon: 'plus', onClick: addPath }), button('Browse…', { icon: 'folder', onClick: async () => { const p = await pickFolder(paths[paths.length - 1] || ''); if (p && !paths.includes(p)) { paths.push(p); renderPaths(); } } }))),
    previewsRow,
    h('p', { class: 'hint' }, LIBRARY_HINTS[type.value]),
  );
  type.addEventListener('change', () => {
    body.querySelector('.hint').textContent = LIBRARY_HINTS[type.value];
    previewsRow.hidden = !['movies', 'tv'].includes(type.value);
  });
  return openDialog({
    title: lib ? `Edit ${lib.name}` : 'Add a library',
    wide: true,
    body,
    actions: [
      { label: 'Cancel', value: 'cancel' },
      { label: lib ? 'Save' : 'Add and scan', value: 'ok', variant: 'primary' },
    ],
    onSubmit: async () => {
      if (newPath.value.trim()) addPath();
      const payload = { name: name.value.trim(), type: type.value, paths, options: { previews: previews.checked } };
      if (lib) await api.put(`/api/libraries/${lib.id}`, payload);
      else await api.post('/api/libraries', payload);
      toast(lib ? 'Library saved' : 'Library added. Scanning it now', { type: 'success' });
      return true;
    },
  });
}

/** The kind pills act as one radio group: Left/Right move the choice (and focus) within the group. */
function kindPills(initial = 'jellyfin') {
  let value = initial;
  const group = h('div', { class: 'kind-pills', role: 'radiogroup', 'aria-label': 'Kind of server' });
  const pick = (k, focus = false) => {
    value = k;
    for (const b of group.children) {
      b.setAttribute('aria-checked', String(b.dataset.kind === k));
      b.tabIndex = b.dataset.kind === k ? 0 : -1;
      if (focus && b.dataset.kind === k) b.focus();
    }
    group.dispatchEvent(new Event('change'));
  };
  for (const [k, label] of SERVER_KINDS) {
    group.append(h('button', { type: 'button', role: 'radio', class: 'pill', 'data-kind': k, 'aria-checked': String(k === value), tabindex: k === value ? 0 : -1, onClick: () => pick(k) }, label));
  }
  group.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    e.stopPropagation();
    const i = SERVER_KINDS.findIndex(([k]) => k === value);
    pick(SERVER_KINDS[(i + (e.key === 'ArrowRight' ? 1 : SERVER_KINDS.length - 1)) % SERVER_KINDS.length][0], true);
  });
  return { el: group, get value() { return value; } };
}

/**
 * The plex.tv link code: a big code to type at plex.tv/link, polled every 2 s while the dialog is open.
 * `onLinked(pinId, servers)` is called once linked. Returns { el, start(), stop() }.
 */
function plexLinkStep({ onLinked }) {
  const el = h('div', { class: 'plex-link stack', 'aria-live': 'polite' });
  let timer = null;
  let live = false;
  let pinId = null;
  let linked = false;
  let failures = 0; // polls that failed in a row: plex.tv hiccups are retried quietly up to three times
  const stop = () => {
    live = false;
    clearTimeout(timer);
  };
  const show = (...children) => {
    clear(el);
    el.append(...children);
  };
  const problem = (text, label) => show(h('p', { class: 'danger-text plex-problem' }, icon('info', { size: 16 }), ' ', text), button(label, { icon: 'refresh', onClick: () => start() }));
  async function poll() {
    if (!live || !el.isConnected) return stop();
    try {
      const r = await api.get(`/api/servers/plex/pins/${pinId}`);
      if (!live || !el.isConnected) return stop();
      failures = 0;
      if (r.expired) return (stop(), problem('That code has expired', 'New code'));
      if (r.linked) {
        stop();
        linked = true;
        if (!r.servers.length) return show(h('p', { class: 'muted' }, 'This Plex account has no servers.'));
        return onLinked(pinId, r.servers);
      }
    } catch (err) {
      if (!live) return;
      if (++failures < 3) {
        timer = setTimeout(poll, 2000);
        return;
      }
      stop();
      return problem(failedToast("Couldn't reach plex.tv", err), 'Try again');
    }
    timer = setTimeout(poll, 2000);
  }
  /** Back on the Plex pill with a code still waiting: carry on polling it (no new code). */
  function resume() {
    if (live || linked || !pinId) return false;
    live = true;
    poll();
    return true;
  }
  async function start() {
    stop();
    live = true;
    linked = false;
    pinId = null;
    failures = 0;
    show(spinner('Getting a Plex code'));
    try {
      const pin = await api.post('/api/servers/plex/pins', {});
      if (!live) return;
      pinId = pin.pinId;
      show(
        h('p', { class: 'plex-code', 'aria-label': `Code ${pin.code.split('').join(' ')}` }, pin.code),
        h('p', { class: 'plex-howto' }, 'Go to ', h('strong', {}, 'plex.tv/link'), ' on your phone or computer and enter this code'),
        h('p', { class: 'muted plex-waiting' }, h('span', { class: 'plex-dot', 'aria-hidden': 'true' }), ' Waiting for Plex…'),
      );
      timer = setTimeout(poll, 2000);
    } catch (err) {
      if (live) problem(failedToast("Couldn't reach plex.tv", err), 'Try again');
      live = false;
    }
  }
  return { el, start, stop, show, resume };
}

/** Pick a server: one row per server ("Yours" / "Shared by <owner>"); Up/Down move, Enter or a click picks. */
function plexServerList(servers, onPick) {
  const group = h('div', { class: 'plex-servers', role: 'radiogroup', 'aria-label': 'Pick a server' });
  servers.forEach((sv, i) => {
    group.append(
      h('button', { type: 'button', role: 'radio', class: 'plex-server', 'data-id': sv.id, 'aria-checked': String(i === 0), tabindex: i === 0 ? 0 : -1, 'data-autofocus': i === 0 || null, onClick: () => onPick(sv) },
        icon('server', { size: 22 }), h('span', { class: 'plex-server-name' }, sv.name), h('span', { class: 'muted' }, sv.owned ? 'Yours' : `Shared by ${sv.owner}`)),
    );
  });
  group.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    e.stopPropagation();
    const rows = [...group.children];
    const i = Math.max(0, rows.indexOf(document.activeElement));
    const next = rows[Math.min(rows.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)))];
    for (const r of rows) { r.setAttribute('aria-checked', String(r === next)); r.tabIndex = r === next ? 0 : -1; }
    next.focus();
  });
  return group;
}

/** Step one of Connect a server…: kind, address, sign-in. A good sign-in goes straight to the libraries step. */
export async function connectServerDialog() {
  const kind = kindPills('jellyfin');
  const url = h('input', { name: 'url', required: true, placeholder: 'jellyfin.local:8096', autocomplete: 'off', 'data-autofocus': true });
  const username = h('input', { name: 'username', required: true, autocomplete: 'off' });
  const password = h('input', { name: 'password', type: 'password', required: true, autocomplete: 'new-password' });
  const httpNote = h('p', { class: 'hint http-note', hidden: true }, icon('info', { size: 16 }), ' Sign-ins travel unencrypted over http. Fine on your own network; use https across the internet.');
  const hint = h('p', { class: 'hint kind-hint' });
  const hints = { jellyfin: 'Your Jellyfin account on that server.', emby: 'Your Emby account on that server.', atomix: 'An account on that Atomix with a profile that has no PIN.', plex: '' };
  url.addEventListener('input', () => (httpNote.hidden = !/^\s*http:\/\//i.test(url.value)));
  let connected = null;
  let pickedPin = null;
  let picked = null;
  // Plex: no address or password — a link code, then the account's servers.
  let busy = false;
  let posting = null; // the pick being posted (the dialog may be cancelled before it answers)
  const plexConnect = async (sv) => {
    if (busy) return; // a double press posts once
    busy = true;
    picked = sv;
    plexStep.el.querySelector('.plex-problem')?.remove();
    plexStep.el.querySelector('.plex-servers')?.setAttribute('aria-busy', 'true');
    try {
      posting = api.post('/api/servers', { kind: 'plex', pinId: pickedPin, serverId: sv.id });
      connected = await posting;
      plexStep.el.closest('dialog')?.close('ok');
    } catch (e) {
      plexStep.el.append(h('p', { class: 'danger-text plex-problem' }, icon('info', { size: 16 }), ' ', failedToast(`Couldn't connect to ${sv.name}`, e)));
    } finally {
      busy = false;
      posting = null;
      plexStep.el.querySelector('.plex-servers')?.removeAttribute('aria-busy');
    }
  };
  const plexStep = plexLinkStep({
    onLinked: (pinId, servers) => {
      pickedPin = pinId;
      plexStep.show(h('p', { class: 'field-label' }, 'Pick a server'), plexServerList(servers, plexConnect));
      plexStep.el.querySelector('[data-autofocus]')?.focus();
    },
  });
  const signIn = h(
    'div',
    { class: 'stack' },
    field('Address', url, 'With the port if it has one. https is assumed when you leave it out.'),
    httpNote,
    h('div', { class: 'form-grid' }, field('Username', username), field('Password', password)),
  );
  const setKind = () => {
    hint.textContent = hints[kind.value];
    const plex = kind.value === 'plex';
    signIn.hidden = plex;
    for (const i of [url, username, password]) i.required = !plex;
    plexStep.el.hidden = !plex;
    if (plex && !pickedPin && !plexStep.el.childElementCount) plexStep.start();
    else if (plex && !pickedPin) plexStep.resume();
    if (!plex) plexStep.stop();
  };
  kind.el.addEventListener('change', setKind);
  const body = h(
    'div',
    { class: 'stack' },
    h('div', {}, h('p', { class: 'field-label' }, 'Kind'), kind.el),
    signIn,
    plexStep.el,
    hint,
  );
  setKind();
  const r = await openDialog({
    title: 'Connect a server…',
    wide: true,
    body,
    actions: [
      { label: 'Cancel', value: 'cancel' },
      { label: 'Connect', value: 'ok', variant: 'primary' },
    ],
    onSubmit: async () => {
      if (kind.value === 'plex') {
        // Connect with a Plex server row chosen (the checked one); before the code is linked there is nothing to do.
        const row = plexStep.el.querySelector('.plex-server[aria-checked="true"]');
        if (row) await plexConnect({ id: row.dataset.id });
        else if (!pickedPin) {
          plexStep.el.querySelector('.plex-first')?.remove();
          plexStep.el.append(h('p', { class: 'danger-text plex-first', role: 'alert' }, icon('info', { size: 16 }), ' Enter the code at plex.tv/link first'));
        }
        return false;
      }
      connected = await api.post('/api/servers', { kind: kind.value, url: url.value.trim(), username: username.value.trim(), password: password.value });
      return true;
    },
  });
  plexStep.stop();
  // Cancelled while a pick was still posting: once it answers, the panel still has to show the new server.
  if (r !== 'ok' && posting) {
    await posting.catch(() => null);
    return connected ? 'ok' : r;
  }
  if (r !== 'ok' || !connected) return r;
  await chooseLibrariesDialog(connected, connected.available);
  return 'ok'; // the server exists either way: the panel must show it even when the libraries step was cancelled
}

/** Step two (and Libraries… later): tick the server's libraries to show in Atomix. */
export async function chooseLibrariesDialog(server, available = null) {
  const list = h('div', { class: 'stack lib-choices' }, spinner('Loading libraries'));
  const dialog = openDialog({
    title: available ? `Add libraries from ${server.name}` : `Libraries on ${server.name}`,
    failed: "Couldn't save the libraries",
    body: h('div', { class: 'stack' }, h('p', { class: 'muted' }, 'Ticked libraries appear beside your own, for everyone, under the same access and kids rules.'), list),
    actions: [
      { label: 'Cancel', value: 'cancel' },
      { label: available ? 'Add' : 'Save', value: 'ok', variant: 'primary' },
    ],
    onSubmit: async () => {
      const remoteIds = [...list.querySelectorAll('input[name=lib]:checked')].map((c) => c.value);
      await api.put(`/api/servers/${server.id}/libraries`, { remoteIds });
      toast(remoteIds.length ? `Syncing from ${server.name}…` : 'Libraries saved', { type: 'success' });
      return true;
    },
  });
  try {
    const libs = available || (await api.get(`/api/servers/${server.id}/available`));
    const have = new Set((server.libraries || []).map((l) => l.remoteId));
    clear(list);
    if (!libs.length) list.append(h('p', { class: 'muted' }, `${server.name} has no movie, TV or music libraries that this account can see.`));
    libs.forEach((l, i) =>
      list.append(h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'lib', value: l.remoteId, checked: available ? true : have.has(l.remoteId), 'data-autofocus': i === 0 || null }), h('span', {}, `${l.name} `, h('small', { class: 'muted' }, LIBRARY_NOUN[l.type] ? `(${l.type === 'tv' ? 'TV shows' : l.type})` : '')))),
    );
    for (const l of server.libraries || []) if (l.gone && !libs.some((x) => x.remoteId === l.remoteId)) list.append(h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'lib', value: l.remoteId, checked: true }), h('span', {}, `${l.name} `, h('small', { class: 'muted' }, `(no longer on ${server.name})`))));
    list.querySelector('[data-autofocus]')?.focus();
  } catch (err) {
    clear(list);
    list.append(h('p', { class: 'danger-text' }, failedToast(`Couldn't load the libraries on ${server.name}`, err)));
  }
  return dialog;
}

/** Sign in again: a new token or password for a server that stopped accepting the stored one. */
export async function reconnectDialog(server) {
  if (server.kind === 'plex') {
    // A fresh link code; once linked, the same server is reached again with that account's token.
    const msg = h('div');
    const step = plexLinkStep({
      onLinked: async (pinId) => {
        step.show(h('p', { class: 'muted plex-waiting' }, h('span', { class: 'plex-dot', 'aria-hidden': 'true' }), ` Signing in to ${server.name}…`));
        try {
          await api.post(`/api/servers/${server.id}/reconnect`, { pinId });
          toast(`Signed in to ${server.name}`, { type: 'success' });
          step.el.closest('dialog')?.close('ok');
        } catch (e) {
          step.show(h('p', { class: 'danger-text plex-problem' }, icon('info', { size: 16 }), ' ', failedToast(`Couldn't sign in to ${server.name}`, e)), button('New code', { icon: 'refresh', onClick: () => step.start() }));
        }
      },
    });
    const done = openDialog({
      title: `Sign in to ${server.name}`,
      body: h('div', { class: 'stack' }, h('p', { class: 'muted' }, `${server.name} no longer accepts the saved sign-in.`), step.el, msg),
      actions: [{ label: 'Cancel', value: 'cancel' }],
    });
    step.start();
    const r = await done;
    step.stop();
    return r;
  }
  const username = h('input', { name: 'username', value: server.username, required: true, autocomplete: 'off' });
  const password = h('input', { name: 'password', type: 'password', required: true, autocomplete: 'new-password', 'data-autofocus': true });
  return openDialog({
    title: `Sign in to ${server.name}`,
    body: h('div', { class: 'stack' }, h('p', { class: 'muted' }, `${server.name} no longer accepts the saved sign-in. Enter the password again (or a different account).`), h('div', { class: 'form-grid' }, field('Username', username), field('Password', password))),
    actions: [
      { label: 'Cancel', value: 'cancel' },
      { label: 'Sign in', value: 'ok', variant: 'primary' },
    ],
    onSubmit: async () => {
      await api.post(`/api/servers/${server.id}/reconnect`, { username: username.value.trim(), password: password.value });
      toast(`Signed in to ${server.name}`, { type: 'success' });
      return true;
    },
  });
}

/** Rename a collection. Resolves with the dialog's answer ('ok' once saved): the caller reads the list again then. */
export function renameCollection(c) {
  const name = h('input', { type: 'text', name: 'name', value: c.name, maxlength: '80', required: true, 'data-autofocus': true });
  return openDialog({
    title: 'Rename collection',
    body: field('Name', name),
    actions: [{ label: 'Cancel', value: 'cancel' }, { label: 'Save', value: 'ok', variant: 'primary' }],
    onSubmit: async () => {
      await api.patch(`/api/collections/${c.id}`, { name: name.value });
      TOASTS.saved('Collection');
    },
  });
}

/** New or edit a hand-made collection: a name, a search box that adds films and shows, the members in order. */
export async function collectionDialog(existing) {
  const full = existing ? await api.get(`/api/collections/${existing.id}?all=1`) : null;
  const members = full ? full.items.map((i) => ({ id: i.id, title: i.title, year: i.year })) : [];
  const name = h('input', { type: 'text', name: 'name', value: existing?.name || '', maxlength: '80', required: true, 'data-autofocus': true });
  const overview = h('textarea', { name: 'overview', rows: '2' }, existing?.overview || '');
  const search = h('input', { type: 'search', placeholder: 'Find a film or show', 'aria-label': 'Find a film or show', autocomplete: 'off' });
  // Enter here picks the first hit (or does nothing); it must not save and close the dialog.
  search.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    e.stopPropagation();
    results.querySelector('button')?.click();
  });
  const results = h('div', { class: 'pick-results' });
  const list = h('ol', { class: 'pick-members', role: 'list' });
  const artwork = h('select', { 'aria-label': 'Artwork from' });
  function drawMembers() {
    clear(list);
    members.forEach((m, i) => {
      list.append(
        h(
          'li',
          {},
          h('span', { class: 'pick-title' }, `${m.title}${m.year ? ` (${m.year})` : ''}`),
          button('', { icon: 'up', variant: 'ghost', title: 'Move up', onClick: () => { if (i > 0) { members.splice(i - 1, 0, members.splice(i, 1)[0]); drawMembers(); } } }),
          button('', { icon: 'chevronDown', variant: 'ghost', title: 'Move down', onClick: () => { if (i < members.length - 1) { members.splice(i + 1, 0, members.splice(i, 1)[0]); drawMembers(); } } }),
          button('', { icon: 'close', variant: 'ghost', title: wordShort('removeFromCollection'), onClick: () => { members.splice(i, 1); drawMembers(); } }),
        ),
      );
    });
    clear(artwork).append(h('option', { value: '' }, 'First title'), members.map((m) => h('option', { value: String(m.id) }, m.title)));
  }
  drawMembers();
  let timer;
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const q = search.value.trim();
      clear(results);
      if (q.length < 2) return;
      const r = await api.get(`/api/search?q=${encodeURIComponent(q)}`);
      const hits = [...r.movies, ...r.shows].filter((i) => !members.some((m) => m.id === i.id)).slice(0, 12);
      const nodes = hits.map((i) => button(`${i.title}${i.year ? ` (${i.year})` : ''}`, { icon: 'plus', variant: 'ghost', onClick: () => { members.push({ id: i.id, title: i.title, year: i.year }); drawMembers(); clear(results); search.value = ''; } }));
      results.append(...(nodes.length ? nodes : [h('p', { class: 'muted small' }, 'Nothing matches.')]));
    }, 250);
  });
  return openDialog({
    title: existing ? 'Edit collection' : 'New collection',
    failed: "Couldn't save the collection",
    wide: true,
    body: h('div', { class: 'stack' }, field('Name', name), field('Description', overview), field('Add titles', search), results, h('div', { class: 'field' }, h('label', {}, 'Titles, in order'), list), field('Artwork from', artwork)),
    actions: [{ label: 'Cancel', value: 'cancel' }, { label: 'Save', value: 'ok', variant: 'primary' }],
    onSubmit: async () => {
      const body = { name: name.value, overview: overview.value, itemIds: members.map((m) => m.id) };
      if (artwork.value) body.artworkFrom = Number(artwork.value);
      if (existing) await api.patch(`/api/collections/${existing.id}`, body);
      else await api.post('/api/collections', body);
      TOASTS.saved('Collection');
    },
  });
}

export async function userDialog(user) {
  const username = h('input', { value: user?.username || '', required: true, disabled: Boolean(user), autocomplete: 'off', pattern: '[A-Za-z0-9._\\-]{2,32}' });
  const displayName = h('input', { value: user?.displayName || '', maxlength: 40 });
  const password = h('input', { type: 'password', autocomplete: 'new-password', minlength: 8, required: !user, placeholder: user ? 'Leave empty to keep' : '' });
  const role = select(
    [
      ['user', 'Viewer'],
      ['admin', 'Admin (can change settings)'],
    ],
    user?.role || 'user',
  );
  const allLibraries = await api.get('/api/libraries');
  const access = libraryPicker(allLibraries, user?.libraryAccess ?? null);
  // v0.21: downloads to the app on this person's devices (admins always may).
  const dlSw = toggle('Can download', Boolean(user?.canDownload), null, { hint: 'Download films, episodes and music into the Atomix app to watch offline.' });
  const dlOn = dlSw.querySelector('input');
  dlOn.name = 'canDownload';
  const dlNote = h('p', { class: 'muted small', id: `dl-note-${Math.random().toString(36).slice(2, 8)}`, hidden: true }, 'Admins can always download.');
  dlOn.setAttribute('aria-describedby', [dlOn.getAttribute('aria-describedby'), dlNote.id].filter(Boolean).join(' '));
  // Admin forces it on; back to Viewer puts back what it was (a demoted admin's own setting, off for someone new).
  let chosen = user ? user.role !== 'admin' && Boolean(user.canDownload) : false;
  dlOn.addEventListener('change', () => (chosen = dlOn.checked));
  const syncDownloads = () => {
    const admin = role.value === 'admin';
    dlOn.disabled = admin;
    dlOn.checked = admin || chosen;
    dlNote.hidden = !admin;
  };
  role.addEventListener('change', syncDownloads);
  syncDownloads();
  return openDialog({
    title: user ? `Edit ${user.username}` : 'Add a person',
    wide: true,
    body: h('div', { class: 'stack' }, h('div', { class: 'form-grid' }, field('Username', username), field('Display name', displayName), field(user ? 'New password' : 'Password', password, 'At least 8 characters.'), field('Role', role)), h('div', {}, dlSw, dlNote), access.el),
    actions: [
      { label: 'Cancel', value: 'cancel' },
      { label: user ? 'Save' : 'Add', value: 'ok', variant: 'primary' },
    ],
    onSubmit: async () => {
      if (user) {
        const body = { displayName: displayName.value, role: role.value, libraryAccess: access.value(), canDownload: role.value === 'admin' || chosen };
        if (password.value) body.password = password.value;
        await api.patch(`/api/users/${user.id}`, body);
      } else {
        await api.post('/api/users', { username: username.value.trim(), displayName: displayName.value.trim(), password: password.value, role: role.value, libraryAccess: access.value(), canDownload: dlOn.checked });
      }
      toast(`${username.value.trim()} ${user ? 'saved' : 'added'}`, { type: 'success' });
      return true;
    },
  });
}
