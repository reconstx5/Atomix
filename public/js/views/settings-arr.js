// Settings → Server → Download apps (v0.28): the webhook address Sonarr, Radarr, Lidarr and Readarr call when a
// download lands (Atomix scans that library at once), and the request page "Request it" on Search opens.
// Its own card: it loads its address and saves as you go, like the secure address card.
import { html, useState, useRef, useLayoutEffect } from '../ui.js';
import { Button } from '../ui/basics.js';
import { Field, Panel } from '../ui/forms.js';
import { api } from '../api.js';
import { toast } from '../components.js';
import { failedToast } from '../toast-text.js';
import { useLatest, useFirstRead } from './settings-save.js';

/** Copy `text`; without the clipboard, select it in `target` instead (an element taken before the wait). */
async function copy(text, target) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Copied');
  } catch {
    const range = document.createRange();
    range.selectNodeContents(target);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  }
}

const hookAddress = (key) => `${location.origin}/api/hooks/arr?key=${key}`;
/** The address line for the first read's answer: the address, or what went wrong; null for an answer that isn't one. */
const addressOf = (settled) => (settled.error ? failedToast("Couldn't load the address", settled.error) : settled.value !== null && typeof settled.value === 'object' ? hookAddress(settled.value.key) : null);

/**
 * `settings`: the saved server settings (the request address goes in its field once). `first`: the card's first read
 * (a firstRead() that the Server tab's loadTab() started); drawn with the card when it is already in, else when it
 * comes. An answer that isn't one leaves "…".
 */
export function DownloadAppsCard({ settings, first }) {
  const [address, setAddress] = useState(() => (first.settled && addressOf(first.settled)) || '…');
  const code = useRef(null);
  const request = useRef(null);
  const ask = useLatest();
  useLayoutEffect(() => {
    request.current.value = settings.requestUrl || '';
  }, []);
  useFirstRead(first, ask, (settled) => {
    const line = addressOf(settled);
    if (line !== null) setAddress(line);
  });
  async function saveRequest() {
    const field = request.current; // taken before the request: the card may have gone by the time the answer comes
    try {
      await api.put('/api/admin/settings', { requestUrl: field.value.trim() });
      toast(field.value.trim() ? 'Request address saved' : 'Request button turned off', { type: 'success' });
    } catch (err) {
      toast(failedToast("Couldn't save the request address", err), { type: 'error' });
    }
  }
  async function newAddress() {
    const current = ask();
    try {
      const { key } = await api.post('/api/admin/arr/key', {});
      if (current()) setAddress(hookAddress(key));
      toast('The old address no longer works. Paste the new one into your download apps.');
    } catch (err) {
      toast(failedToast("Couldn't make a new address", err), { type: 'error' });
    }
  }
  // The card sits inside the Server tab's form: Enter here saves this address, not the whole form.
  const requestKey = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      saveRequest();
    }
  };
  return html`<${Panel} title="Download apps" class="arr-card">
    <p class="muted">Sonarr, Radarr, Lidarr and Readarr can tell Atomix when a download lands, so it shows up straight away instead of at the next scan. In each app go to Settings → Connect → + → Webhook, paste this address, tick On Import, On Rename and On Delete, then press Test and Save.</p>
    <div class="arr-address-row"><code class="arr-address" ref=${code}>${address}</code></div>
    <div class="actions">
      <${Button} label="Copy address" icon="check" variant="ghost" onClick=${() => copy(code.current.textContent, code.current)} />
      <${Button} label="Make a new address" icon="refresh" variant="ghost" onClick=${newAddress} />
    </div>
    <${Field} label="Request address" hint="Where “Request it” on Search sends people: your Seerr, Overseerr, Jellyseerr or Ombi page. Leave it empty for no button.">
      <input type="url" name="requestUrl" placeholder="http://192.168.1.20:5055" autocomplete="off" ref=${request} onKeyDown=${requestKey} />
    <//>
    <div class="actions"><${Button} label="Save request address" variant="ghost" onClick=${saveRequest} /></div>
  <//>`;
}
