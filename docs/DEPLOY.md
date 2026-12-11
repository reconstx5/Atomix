# Deploying Atomix

## 1. On your own PC (simplest)

Follow the Quick start in the README: install Node.js LTS and ffmpeg, then `npm start` or `start-windows.bat`.
To keep it running in the background on Windows you can create a Task Scheduler task that runs
`start-windows.bat` "At log on", or use a service wrapper such as NSSM.

To only allow this computer (not your network), set `ATOMIX_HOST=127.0.0.1`.

## 1b. A secure address at home (phones)

Phones need `https://` to play encrypted Live TV channels and to install Atomix. In **Settings → Server → Secure
address (HTTPS)** choose:

- **Use Tailscale** (recommended): Tailscale on the PC and each phone, HTTPS certificates turned on in Tailscale's admin
  page (DNS → HTTPS Certificates). Atomix runs `tailscale cert` itself and renews the certificate; it serves
  `https://<pc>.<tailnet>.ts.net:8443`. On Windows, Tailscale may only issue certificates to an administrator: if the
  card says "Run this once as administrator", copy the command into an administrator terminal, then choose Use
  Tailscale again, or press **Try again** (Atomix uses that certificate until it's within 30 days of its end; if
  renewing is refused then, the address keeps working and the card shows the command again).
- **Use Atomix's own certificate**: no account. Each phone installs `atomix-home-ca.crt` (Android) or
  `atomix-home-ca.mobileconfig` (iPhone, then trust it in Certificate Trust Settings) once, from the card's links.
  Works on the home network only.

The secure address listens on port 8443 (change it on the card; `ATOMIX_HTTPS_PORT` fixes it). Allow it through Windows
Firewall on private networks when Windows asks. The plain address (8787) is unchanged.

In Docker, the container can't see the host's name or home address: publish 8443 (the compose file does) and set
`ATOMIX_HTTPS_NAMES` to the names and addresses phones use, comma-separated (`ATOMIX_HTTPS_NAMES=mypc.local,192.168.1.20`).
`data/certs/own-ca.key` is the home certificate's key: keep the data folder private (it can only vouch for home names
and private addresses).

## 2. On your home network (Docker)

```sh
cp .env.example .env
# edit MEDIA_MOVIES / MEDIA_TV / MEDIA_MUSIC to your folders, set ATOMIX_TRUST_PROXY=false
docker compose up -d
```

Open `http://<machine-ip>:8787`. In **Settings → Libraries**, add `/media/movies` (Movies), `/media/tv` (TV) and
`/media/music` (Music) — those are the paths *inside* the container.

## 3. On a VPS as your own streaming site

### What you need

- A VPS (2+ vCPU, 2+ GB RAM is comfortable; transcoding 1080p in software needs roughly one modern core per stream).
- A domain name with an **A record** (and AAAA for IPv6) pointing at the VPS, e.g. `media.example.com`.
- Your media on the VPS (upload with `rsync`/`scp`, or mount storage) — or a storage box mounted with `rclone mount`.

### Steps (Ubuntu / Debian)

```sh
# 1. Install Docker
curl -fsSL https://get.docker.com | sh

# 2. Firewall: allow SSH and web only
sudo ufw allow OpenSSH
sudo ufw allow 80,443/tcp
sudo ufw allow 443/udp
sudo ufw enable

# 3. Get Atomix onto the server (git, or scp the folder)
cd /opt && sudo git clone <your repo> atomix && cd atomix

# 4. Configure
sudo cp .env.example .env
sudo nano .env          # ATOMIX_DOMAIN, ATOMIX_TRUST_PROXY=true, MEDIA_MOVIES, MEDIA_TV, MEDIA_MUSIC, TMDB_API_KEY

# 5. Start Atomix + Caddy (automatic HTTPS)
sudo docker compose --profile https up -d
sudo docker compose logs -f
```

Visit `https://media.example.com` and create the admin account. Because the page is public, setup from another
device asks for a one-time **setup code** — find it with `sudo docker compose logs atomix | grep "setup code"`.

Hardening tips:

- Remove the `ports: - "8787:8787"` lines from `docker-compose.yml` so Atomix is only reachable through Caddy.
- Leave `ATOMIX_TRUST_PROXY=true` only when a proxy is in front — otherwise clients could fake their IP.
- Give each person their own **Viewer** account; keep only yourself as **Admin**.
- Set **Max simultaneous conversions** and a default quality of 720p in **Settings → Server** to protect a small VPS
  and slow connections.
- Prefer MP4 (H.264 + AAC) files: they direct-play everywhere and cost the server almost nothing.

### Hardware transcoding

- **Intel / AMD (VAAPI)**: uncomment the `devices: /dev/dri` lines in `docker-compose.yml`, add
  `mesa-va-gallium intel-media-driver` to the `apk add` line in the `Dockerfile`, rebuild
  (`docker compose build`), then choose **VAAPI** in **Settings → Server**.
- **NVIDIA**: install the NVIDIA Container Toolkit, add `deploy.resources.reservations.devices` for the GPU, use an
  ffmpeg build with NVENC, and choose **NVENC**.
- On Windows without Docker, Gyan's ffmpeg build already includes NVENC, Quick Sync and AMF — just pick the one for your GPU.

### Using nginx instead of Caddy

See `deploy/nginx.conf.example`. The important parts are `proxy_buffering off`, long timeouts, and passing
`Host`/`X-Forwarded-*` headers. Set `ATOMIX_TRUST_PROXY=true`.

## 4. A VPS as a front door to Atomix at home

Atomix stays on your PC, with your files and your PC's power for converting. A small VPS gives it a public address
such as `https://atomix.example.nz` and passes everything on to the PC through Tailscale. Only the VPS and the PC need
Tailscale: the people you give accounts to just open the address.

```
viewer ──HTTPS──▶ VPS (Caddy) ──Tailscale──▶ your PC (Atomix, port 8787)
```

### What you need

- **A domain name.** Any registrar that lets you add DNS records will do; a `.com` is roughly US$10–15 a year, a `.nz`
  a little more. You'll point one name in it (e.g. `atomix.`) at the VPS.
- **A small VPS** in the region closest to you (from New Zealand: Sydney or Auckland). It only passes traffic on, so
  1 vCPU and 1 GB of memory is plenty. Choose **Ubuntu 24.04**. Mind its monthly data allowance: every hour watched
  counts once (1080p is roughly 2–4 GB an hour).
- **Tailscale** on the PC, signed in (section 1b).
- **Upload speed at home.** Each viewer needs about 5–10 Mb/s at 1080p, more when an original file plays as it is.
  A speed test shows yours.
- **The PC on and awake** while people watch (Windows: Settings → System → Power → Screen and sleep → Never, when
  plugged in).

### Steps

**1. On the PC: tell Atomix a proxy is in front.** Open `atomix.config.json` in the Atomix folder with Notepad
(create it if it isn't there) and add `"trustProxy": true`. A new file holds just:

```json
{ "trustProxy": true }
```

Then press **R** in the Atomix window. Without this, every viewer seems to come from the VPS: ten wrong passwords from
anyone would lock everyone out, and sign-in cookies wouldn't be marked secure. With it on, Atomix believes the
forwarding headers of every request, so never forward port 8787 from your router straight to the internet: the VPS is
the way in.

**2. On the PC: let the VPS reach Atomix through Tailscale.** In PowerShell **as administrator**:

```powershell
New-NetFirewallRule -DisplayName "Atomix from Tailscale" -Direction Inbound -Protocol TCP -LocalPort 8787 -RemoteAddress 100.64.0.0/10 -Action Allow
tailscale ip -4
```

The rule lets in only Tailscale addresses (100.64.0.0/10), on Atomix's port only. The second line prints the PC's
Tailscale address, like `100.101.102.103`: write it down.

**3. Buy the domain and the VPS.** Create the VPS and note its public **IPv4 address**. In the domain's DNS settings
add an **A record**: name `atomix`, value the VPS's IPv4 address. (If the domain's DNS is on Cloudflare, set the record
to **DNS only**, the grey cloud.) It can take a few minutes to an hour to work everywhere.

**4. On the VPS: Tailscale.** Connect with `ssh root@<the VPS's address>` (PowerShell has `ssh` built in), then:

```sh
curl -fsSL https://tailscale.com/install.sh | sh
tailscale up
```

Open the link it prints and sign in with the **same account as the PC**. Then check the VPS can reach Atomix (your
PC's address from step 2):

```sh
curl http://100.101.102.103:8787/api/health
```

It should print `{"ok":true}`. If it waits and gives up, check step 2's firewall rule and that Atomix is running.

**5. On the VPS: firewall and Caddy.** Caddy gets and renews the HTTPS certificate by itself.

```sh
apt update && apt install -y caddy
ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443 && ufw --force enable
```

Some providers also have a firewall in their own control panel: allow ports 80 and 443 there too. Then change the
first two lines to your address and your PC's Tailscale address, and paste the whole block:

```sh
DOMAIN=atomix.example.nz
PC=100.101.102.103
cat > /etc/caddy/Caddyfile <<EOF
$DOMAIN {
    encode zstd gzip
    reverse_proxy $PC:8787 {
        # Send video on as soon as Atomix produces it.
        flush_interval -1
    }
    handle_errors {
        respond "Atomix can't be reached right now: the computer it runs on may be off or asleep. Try again later." {err.status_code}
    }
}
EOF
caddy validate --config /etc/caddy/Caddyfile && systemctl reload caddy
```

**6. Open your address** (`https://atomix.example.nz`) and sign in. The first visit can take half a minute while Caddy
fetches the certificate.

**7. Give people accounts:** **Settings → Users**, one account each, limited to the libraries you choose. Send them
the address with their name and password. Nobody can make an account themselves.

**8. Limit what the VPS can reach (recommended).** Tailscale lets every device on your account reach every other one,
so a VPS on the internet could reach your PC's shared folders too if someone ever broke into it. A tag limits it to
Atomix, and a tagged device's sign-in also stops expiring (otherwise it lapses after about 180 days and the front door
quietly goes offline). In the Tailscale admin console, **Access controls**:

- Copy the whole policy into Notepad first, as a backup.
- Add an owner for the tag at the top level (keep every other section, such as `nodeAttrs` if you turned on Funnel):

  ```json
  "tagOwners": { "tag:frontdoor": ["autogroup:admin"] },
  ```

- Find the rule that lets everything reach everything (`"src": ["*"]`, in `"grants"` or `"acls"`) and change its
  `"*"` to `"autogroup:member"`: `"*"` would include the tagged VPS, `autogroup:member` is just your own devices.
- Add a rule for the VPS, with your PC's Tailscale address (inside `"acls": [ … ]`; add that section if the policy
  has none):

  ```json
  { "action": "accept", "src": ["tag:frontdoor"], "dst": ["100.101.102.103:8787"] },
  ```

Save (the editor checks the policy and refuses a mistake). Then **Machines** → the VPS → **⋯** → **Edit ACL tags** →
add `tag:frontdoor`. On the VPS, `curl http://100.101.102.103:8787/api/health` should still print `{"ok":true}`.

If you turned on Tailscale Funnel earlier, turn it off once the front door works (`tailscale funnel reset` on the PC),
so there's one way in.

### If something's wrong

- **"Atomix can't be reached right now"** — Caddy is fine but can't reach the PC: it's off or asleep, Atomix isn't
  running, or Tailscale is off on one of them. Test with step 4's `curl` on the VPS.
- **The browser can't find the site, or warns about the certificate** — the A record doesn't point at the VPS yet
  (on the PC, `nslookup atomix.example.nz` should show the VPS's address), or ports 80/443 are closed (step 5).
  `journalctl -u caddy --no-pager | tail -30` on the VPS says what Caddy tried.
- **Everyone is locked out after someone's wrong passwords** — step 1 isn't done (or the file isn't in the Atomix
  folder).
- **Video stutters** — your upload speed is the limit: choose 720p in the player's quality menu, or lower **Max
  simultaneous conversions**.

Caddy renews the certificate itself, and Ubuntu installs security updates by itself. Have a read of
[A word on content](#a-word-on-content) before sharing.

## Backups and updates

Everything Atomix knows lives in the data folder (`./data` or the `/data` volume):

- `atomix.db` (+ `-wal`/`-shm`) — users, profiles, libraries, watch history, settings
- `images/` — downloaded and extracted artwork (re-downloadable)
- `subtitles/` — subtitles downloaded from the player or by the OpenSubtitles plugin
- `plugin-data/` — plugin storage

Back up `atomix.db` while Atomix is stopped, or with `sqlite3 atomix.db ".backup backup.db"` while it runs.

To update: replace the code (e.g. `git pull`), then `docker compose build && docker compose --profile https up -d`
(or just restart `npm start`). Database migrations run automatically.

Updating from NodeFlix (Atomix's old name): the Compose service and containers are now called `atomix` and
`atomix-caddy`, so add `--remove-orphans` the first time (`docker compose --profile https up -d --remove-orphans`)
to replace the old `nodeflix` ones. Your `.env` can keep its `NODEFLIX_` names, or rename them to `ATOMIX_`.
The database file is renamed to `atomix.db` on the first start. Caddy keeps its certificates only if the folder
(and so the Compose project name) stays the same; otherwise it simply fetches new ones.

## A word on content

Running your own streaming site is great for your own recordings, home videos and media you have the rights to.
Sharing copyrighted films or shows with people outside your household is illegal in most countries (including
New Zealand under the Copyright Act 1994), and hosting providers will shut down servers that do it.
