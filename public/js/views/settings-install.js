// Settings → Profile → Install Atomix (v0.21): install the app on this device, or how to, or why it can't here.
import { html, useState, useLayoutEffect } from '../ui.js';
import { Button } from '../ui/basics.js';
import { SettingGroup, SettingRow } from '../ui/forms.js';
import { toast } from '../components.js';
import { secure, installed, installPrompt } from '../offline/install.js';

const INSECURE = 'Installing and downloads need a secure address (https:// or this computer’s own localhost). On this address you can still save a file from a title’s “…”.';

/** Redrawn when the browser offers (or stops offering) to install; that listener goes when the card does. */
export function InstallCard() {
  const [prompt] = useState(installPrompt);
  const [, redraw] = useState(0);
  const again = () => redraw((n) => n + 1);
  useLayoutEffect(() => prompt.onChange(again), []);
  const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const install = async () => {
    if ((await prompt.prompt()) === 'accepted') toast('Atomix is installing', { type: 'success' });
    again();
  };
  const downloads = html`<p><a href="#/downloads">Your downloads</a></p>`;
  let body;
  if (!secure()) body = html`<p class="muted">${INSECURE}</p>`;
  else if (installed()) body = [html`<p>Atomix is installed on this device. Its downloads play with no connection.</p>`, downloads];
  else
    body = [
      html`<p class="muted">Put Atomix on this device’s home screen like an app, and download films, shows and music to watch offline.</p>`,
      prompt.available
        ? html`<div class="actions"><${Button} label="Install Atomix" icon="download" variant="primary" onClick=${install} /></div>`
        : html`<p>${iphone ? 'In Safari: Share → Add to Home Screen.' : 'Use your browser’s menu: Install Atomix (or Add to Home screen).'}</p>`,
      downloads,
    ];
  return html`<${SettingGroup} title="Install Atomix" class="install-card"><${SettingRow} wide><div class="stack">${body}</div><//><//>`;
}
