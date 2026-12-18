# Production deployment runbook

This guide covers a single-host production deployment of the Personal Planet web
app and its standard-library Python backend. It assumes you control the host,
the domain, and the TLS certificate.

The repository ships starting-point deployment assets:

- `Dockerfile`, `.dockerignore`, and `compose.yaml` for a non-root,
  read-only container serving the minified `build/` tree.
- `deploy/personal-planet.service` for a hardened systemd service on a host
  checkout.
- `deploy/Caddyfile` for automatic HTTPS in front of the loopback app port.

These are single-host templates: there is no multi-instance synchronization,
no shared rate limiter, and no support for load-balancing several server
processes against one SQLite database. Adapt paths, the service user, and the
example domain before production use.

## 1. Requirements

- **Python 3.12 or newer** for the server. `web/server.py` uses only the
  standard library, including `sqlite3`; there is nothing to `pip install` for
  production.
- **Node 20 or newer** only to build and test. Node is not needed at runtime
  when serving the source `web/` tree. It is needed to produce the minified
  `build/` tree.
- **HTTPS through a reverse proxy.** The server speaks plain HTTP and should be
  bound to loopback. PWA installation, service workers, the camera used by Hand
  mode, and the native share sheet require a secure context: an `https://`
  origin, or `http://localhost` on the same machine.
- **A dedicated OS user** and a persistent, writable directory for the SQLite
  database, outside every static root. Example paths in this guide use
  `/opt/personal-planet` for the checkout and `/var/lib/personal-planet` for
  state. Replace them with your own.
- **A reverse proxy** such as Caddy or nginx, with a valid certificate.
- Optional: the `sqlite3` command-line tool for `.backup`, or Python's built-in
  backup API (shown below).

Do not serve production traffic with `python -m http.server`. It cannot run the
shared-globe API and does not apply the app's headers or static lockdown.

## 2. Build the deployable tree

From the repository root on the build machine:

```bash
npm ci
npm run verify
```

`npm run verify` runs ESLint, the TypeScript check, the minified build, and the
Node helper tests. Use `npm run build` alone when you only need the output:

```bash
npm ci
npm run build
```

PowerShell equivalent (run the commands separately; Windows PowerShell 5.1 does
not support `&&`):

```powershell
npm ci
npm run build
```

The build writes:

```text
build/
  web/      web shell, minified modules, icons, vendor libraries, manifest, sw.js
  assets/   globe textures and city images
  models/   hand_landmarker.task
```

`build/` is git-ignored; rebuild it for every deploy. The build rejects known
CDN URLs in the shell and fails if it exceeds its size budgets: 1,600,000 bytes
per JavaScript module and 60,000,000 bytes for the whole tree.

The source tree still works without a build:

```bash
python web/server.py --port 8000
```

That serves `web/` plus the repository's `assets/` and `models/`, using
`var/personal-planet.sqlite3` for the database by default.

## 3. Run the server

Create the state directory, owned by the service user and not world-readable:

```bash
sudo install -d -o personalplanet -g personalplanet -m 750 /var/lib/personal-planet
```

Test the built output in the foreground:

```bash
sudo -u personalplanet /usr/bin/python3.12 /opt/personal-planet/web/server.py \
  --host 127.0.0.1 \
  --port 8000 \
  --db /var/lib/personal-planet/globes.sqlite3 \
  --web-root /opt/personal-planet/build/web \
  --root /opt/personal-planet/build
```

The server prints its URL, web root, asset root, health-check URL, and database
path. Open `http://127.0.0.1:8000/web/` through an SSH tunnel or the proxy.

From the repository root, the same built output can be served with relative
paths:

```bash
python web/server.py --host 127.0.0.1 --port 8000 \
  --db /var/lib/personal-planet/globes.sqlite3 \
  --web-root build/web --root build
```

The absolute paths in the service command are safer, because they do not depend
on the current working directory.

Key database rules:

- `--db` must point outside the web root and outside the served tree. Keep it
  outside the repository as well; `var/` is git-ignored, but production state
  should not live in a checkout that may be replaced on upgrade.
- The parent directory is created automatically if missing. The service user
  must be able to create and write the database, plus the `-wal` and `-shm`
  sidecar files SQLite creates in the same directory.
- Put the directory on persistent storage. Losing it loses every shared globe,
  invite, and hashed token.
- Back it up on a schedule and test restores. See section 8.

`--web-root` and `--root` default to paths derived from `server.py`'s location,
not the current working directory. Set them explicitly in production.

### Container option (Docker Compose)

`Dockerfile` builds the minified tree in a Node stage and copies only `build/`
plus `web/server.py` into a `python:3.12-slim-bookworm` runtime. The image runs
as the non-root `personalplanet` user (UID 10001), writes state only to the
`/var/lib/personal-planet` volume, and defines a `HEALTHCHECK` against
`/healthz`. `compose.yaml` uses a read-only root filesystem, drops all Linux
capabilities, publishes only `127.0.0.1:8000:8000` (host loopback), and
persists the database in the `personal-planet-data` named volume.

From the repository root:

```bash
docker compose build
docker compose up -d
docker compose ps
curl -fsS http://127.0.0.1:8000/healthz
docker compose logs -f app
```

Inside the container the server binds `0.0.0.0:8000` so Docker can publish the
port; `compose.yaml` maps it only to host loopback (`127.0.0.1:8000`). Do not
publish the app port publicly, and keep the TLS-terminating reverse proxy on
the host (or on a private network with firewall controls).

On first start Docker populates the named volume with the image's
`/var/lib/personal-planet` ownership (UID 10001). If you replace the named
volume with a host bind mount, `chown 10001:10001` the directory first. Back up
the database before rebuilding or upgrading, then:

```bash
docker compose build --pull
docker compose up -d
```

To take an online backup from the running container:

```bash
docker compose exec app python -c "import sqlite3; s=sqlite3.connect('/var/lib/personal-planet/globes.sqlite3'); d=sqlite3.connect('/tmp/globes-backup.sqlite3'); s.backup(d); d.close(); s.close()"
docker compose cp app:/tmp/globes-backup.sqlite3 ./globes-backup.sqlite3
```

To restore, stop the service first, replace the database in the volume, remove
stale `-wal` and `-shm` files, keep ownership on UID/GID `10001`, and start the
service again. The same rules as section 8 apply.

## 4. Flag reference

| Flag | Default | Behavior |
| --- | --- | --- |
| `--host` | `127.0.0.1` | Bind address. Keep loopback behind a reverse proxy. |
| `--port` | `8000` | TCP port. |
| `--db` | `<repo>/var/personal-planet.sqlite3` | SQLite database path. Must be outside the web root and writable by the service user. |
| `--invite-ttl-hours` | `168` | Hours an invite link remains valid (7 days). `0` disables expiry, which is not recommended for public hosting. Negative values create an already-expired invite. |
| `--rate-limit` | `15` | Maximum unauthenticated preview and join attempts per client IP per minute, combined in one 60-second sliding window. |
| `--create-rate-limit` | `30` | Maximum shared-globe creations per client IP per hour. |
| `--read-rate-limit` | `240` | Maximum authenticated shared-globe reads (fetching a globe or exporting your own member record) per client IP per minute. |
| `--max-members` | `50` | Maximum members per shared globe. Joining a full globe returns 409. Values below 1 are clamped to 1. |
| `--web-root` | `<repo>/web` | Directory containing the web shell. Use `<repo>/build/web` for the minified build. |
| `--root` | `<repo>` | Directory containing `assets/` and `models/`. Use `<repo>/build` for the minified build. |

Notes:

- The three rate-limit values are clamped to at least 1.
- The general limiter covers `GET .../preview` and `POST .../join`. The create
  limiter covers `POST /api/globes`. The read limiter covers
  `GET /api/globes/{id}` and the member export route. Invite rotation, member
  updates, token rotation, leave, and delete are authenticated but are not
  covered by these limiters; protect them with proxy-level limits if needed.
- Invite links, owner tokens, member tokens, and recovery keys are bearer
  secrets. There is no account system and no server-side recovery.
- Set a shorter TTL for a private event only if you accept that every invite
  expires. Rotate the invite instead of sharing it broadly.

## 5. Reverse proxy and TLS

Terminate TLS at the proxy, redirect HTTP to HTTPS, and keep the app port
firewalled from the public internet. The app server itself does not implement
TLS, HSTS, or proxy-header trust.

The repository ships [`deploy/Caddyfile`](../deploy/Caddyfile) as a starting
point. Replace `planet.example.com` with your domain, install it as
`/etc/caddy/Caddyfile` (or import it), and reload Caddy. Caddy obtains and
renews certificates automatically and redirects HTTP to HTTPS. Only enable
HSTS, and especially `includeSubDomains`, after HTTPS works for the domain and
every affected subdomain.

nginx example:

```nginx
server {
    listen 80;
    server_name planet.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    http2 on;
    server_name planet.example.com;

    ssl_certificate     /etc/letsencrypt/live/planet.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/planet.example.com/privkey.pem;

    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    client_max_body_size 1m;

    location / {
        proxy_pass http://127.0.0.1:8000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

### Rate limiting behind a proxy

`server.py` keys its in-memory limiter on the TCP socket peer address
(`self.client_address[0]`). It does not read `X-Forwarded-For` or any other
forwarded header, so clients cannot spoof their way around the limiter by
sending headers. The trade-off is that when a loopback proxy forwards every
request, the server sees one peer address and all users share one bucket.

For a public deployment:

- Enforce per-client limits at the proxy (for example nginx `limit_req`, a
  Caddy rate-limiting module, or an upstream WAF/firewall), or
- Run the app behind a trusted proxy and adapt `_client_key()` to read a
  forwarded address only when the socket peer is a trusted proxy. That is a code
  change; do not blindly trust a client-supplied header.

Forwarding `X-Forwarded-For`, `X-Forwarded-Proto`, and `Host` is still useful
for compatibility and future logging changes. nginx sets them above; Caddy sets
them automatically.

### Single instance only

Run one server process per SQLite database. The rate limiter is in memory, so it
resets on restart and is not shared between processes. SQLite with WAL supports
concurrent readers and a writer within one process, but this project has no
multi-instance coordination, no shared session store, and no conflict handling
between separate writers. Do not put multiple app processes behind a load
balancer against the same database.

## 6. Health monitoring

`GET /healthz` is unauthenticated and not rate limited. It runs a database
check and returns:

```json
{"status": "ok", "database": "ok", "time": 1766000000000}
```

with HTTP 200. If the database check fails, it returns HTTP 503:

```json
{"status": "error", "database": "unavailable"}
```

Local check:

```bash
curl -fsS http://127.0.0.1:8000/healthz
```

Status-only check suitable for an uptime monitor:

```bash
curl -sS -o /dev/null -w '%{http_code}\n' https://planet.example.com/healthz
```

PowerShell:

```powershell
Invoke-RestMethod http://127.0.0.1:8000/healthz
```

Monitor from outside the host, require HTTP 200 and `"status":"ok"`, and alert
after two or three consecutive failures. The endpoint verifies the database
connection only; it does not verify static assets, the reverse proxy, or
third-party feeds. Optionally fetch `https://planet.example.com/web/` as a
second smoke check. Do not expose `/healthz` through a cache.

## 7. Logs

The server logs one line per request to stdout:

```text
GET /api/globes/{id} 200
POST /api/globes/{id}/join 201
```

Route shapes replace globe and member identifiers; some collection-level and
non-app routes are reduced to `/static`. Tokens, invite codes, query strings,
and request bodies are never logged. Unexpected errors log a request
ID, exception class, and route shape, and return a generic 500 with that request
ID. Under systemd, logs go to journald; set a retention policy there or in your
log shipper.

Do not add middleware or proxy logging that records full URLs, headers,
cookies, or bodies. Invite links contain secrets in the URL fragment and query
strings. If you need request tracing, use the API's `X-Request-Id` response
header rather than logging payloads.

## 8. Backups and restore

The database uses WAL mode, so while the server is running the main
`.sqlite3` file alone may not contain the latest committed transactions. Use
SQLite's online backup, or stop the service before a filesystem copy.

### Online backup with the sqlite3 CLI

```bash
sudo install -d -o personalplanet -g personalplanet -m 750 /var/backups/personal-planet
sudo -u personalplanet sqlite3 /var/lib/personal-planet/globes.sqlite3 \
  ".backup '/var/backups/personal-planet/globes-$(date +%F).sqlite3'"
```

The `.backup` command produces a consistent single-file snapshot. Add retention,
for example deleting snapshots older than 14 days:

```bash
sudo find /var/backups/personal-planet -name 'globes-*.sqlite3' -mtime +14 -delete
```

### Online backup with Python

If the `sqlite3` CLI is unavailable, this standard-library snippet takes an
online backup while the server keeps running:

```python
import sqlite3

source = sqlite3.connect("/var/lib/personal-planet/globes.sqlite3", timeout=30)
destination = sqlite3.connect("/var/backups/personal-planet/globes-2026-12-18.sqlite3")
try:
    source.backup(destination)
finally:
    destination.close()
    source.close()
```

Run it as the service user so permissions match. Store backups off the host as
well, and restrict access: they contain display names, city keys, invite codes,
and hashed owner/member tokens.

### Restore

1. Stop the service so nothing writes during the restore.
2. Keep the failed database and sidecars until the restore is verified.
3. Copy the backup into place.
4. Remove stale `-wal` and `-shm` files for the restored database. A snapshot
   from `.backup` or the Python backup API is self-contained; leaving an old WAL
   beside a restored main file can apply unrelated transactions.
5. Fix ownership and permissions, start the service, and check `/healthz`.

```bash
sudo systemctl stop personal-planet
sudo mv /var/lib/personal-planet/globes.sqlite3 /var/lib/personal-planet/globes.failed.sqlite3
sudo rm -f /var/lib/personal-planet/globes.sqlite3-wal /var/lib/personal-planet/globes.sqlite3-shm
sudo -u personalplanet cp /var/backups/personal-planet/globes-2026-12-18.sqlite3 \
  /var/lib/personal-planet/globes.sqlite3
sudo chown personalplanet:personalplanet /var/lib/personal-planet/globes.sqlite3
sudo chmod 600 /var/lib/personal-planet/globes.sqlite3
sudo systemctl start personal-planet
curl -fsS http://127.0.0.1:8000/healthz
```

### Test restores

Restore to a temporary path and inspect it; do not assume a backup is usable
because the file exists:

```bash
cp /var/backups/personal-planet/globes-2026-12-18.sqlite3 /tmp/pp-restore-test.sqlite3
sqlite3 /tmp/pp-restore-test.sqlite3 \
  "PRAGMA integrity_check; SELECT COUNT(*) FROM globes; SELECT COUNT(*) FROM members;"
rm -f /tmp/pp-restore-test.sqlite3 /tmp/pp-restore-test.sqlite3-wal /tmp/pp-restore-test.sqlite3-shm
```

Schedule a restore test, for example monthly, and record the result. A backup
that has never been restored is only a hope.

## 9. systemd unit

The repository ships [`deploy/personal-planet.service`](../deploy/personal-planet.service).
Copy it into place, adjust the placeholders, then enable and start it:

```bash
sudo cp deploy/personal-planet.service /etc/systemd/system/personal-planet.service
sudo systemctl daemon-reload
sudo systemctl enable --now personal-planet
sudo systemctl status personal-planet
sudo journalctl -u personal-planet -f
```

Placeholders to replace: the service user/group (`personalplanet`),
`/opt/personal-planet`, the Python path (`/usr/bin/python3.12`), the database
path, and the port. `ProtectSystem=strict` makes the checkout read-only;
`ReadWritePaths=/var/lib/personal-planet` grants write access only to the state
directory. The unit also enables `NoNewPrivileges`, `PrivateTmp`,
`PrivateDevices`, empty capability sets, and restricted address families and
namespaces. The service needs no environment secrets today. If you add
provider API keys in a fork, load them from a protected environment file or
secret store and never commit them.

`ExecStart` line continuations are valid in systemd unit files. Keep the
backslash at the end of each continued line when editing.

## 10. Upgrades

1. **Back up the database** with `.backup` or the Python snippet above.
2. **Update the checkout**:

   ```bash
   cd /opt/personal-planet
   git pull --ff-only
   ```

3. **Rebuild**:

   ```bash
   npm ci
   npm run verify
   ```

   `npm run verify` includes the build. On a build-only host,
   `npm ci && npm run build` is enough.

4. **Bump the service worker version when the shell changes incompatibly.**
   Edit `web/sw.js` and increase `VERSION` (currently `pp-v5` at the time of
   writing) before building. Do this when HTML entry points, precached URLs,
   vendor bundles, or the offline shell layout change in a way old caches cannot
   handle. Rebuild after editing.

5. **Restart the service**:

   ```bash
   sudo systemctl restart personal-planet
   ```

   Static files are read per request, but a restart is required for changes to
   `server.py` and for the schema initialization that runs at startup. Back up
   before restarting: the server creates missing tables and adds the
   `invite_expires_at` column to older databases, and there is no separate
   migration command.

6. **Verify** `/healthz`, the app shell over HTTPS, creating a test globe, and
   joining it in a private browser window. Remove the test globe afterwards.

### Cache behavior

- `index.html`, `sw.js`, `manifest.webmanifest`, `privacy.html`, and
  `terms.html` are served with `Cache-Control: no-cache`, so browsers
  revalidate the shell.
- API responses use `Cache-Control: no-store` and include `X-Request-Id`.
- Other static files are served without an explicit `Cache-Control` header; the
  service worker manages them.
- The service worker uses network-first navigation, stale-while-revalidate for
  app assets and `/models/`, precaches the lightweight shell and Three.js,
  caches MediaPipe bundle/WASM and the hand model on first Hand-mode use, and
  never caches `/api/` requests.
- Do not add proxy caching for `/api/` or `/healthz`. If you cache static
  assets at the proxy, purge them on deploy and never cache the shell across
  incompatible versions.
- After a shell update, a browser may need one reload to activate the new
  service worker and another to use the new cache. That is normal.

### Rollback

Keep the database backup from before the upgrade. Revert the checkout to the
previous commit, rebuild, and restart. Do not restore an old database over a
newer one unless you intend to discard the newer globes.

## 11. Security checklist

- [ ] HTTPS is enforced at the proxy, HTTP redirects to HTTPS, and HSTS is set
      only after HTTPS is verified.
- [ ] The app binds to `127.0.0.1` and the app port is blocked by the firewall
      from the public internet.
- [ ] The database and its `-wal`/`-shm` files are outside every static root,
      outside the repository, and readable only by the service user.
- [ ] The database directory is on persistent storage and included in tested,
      access-controlled, off-host backups.
- [ ] Per-client rate limits are enforced at the proxy for public deployments,
      or the app's client-key logic has been deliberately adapted for a trusted
      proxy.
- [ ] Only one server process writes to the SQLite database.
- [ ] Invite links are shared privately and the invite TTL is appropriate; the
      owner has stored the recovery key safely.
- [ ] Logs go to journald or a rotated file with a defined retention period.
      Access logging stays limited to method, route shape, and status.
- [ ] No secrets, database files, backups, `localStorage` dumps, or real invite
      URLs are committed to the repository or posted in issues.
- [ ] Python, Node build tooling, npm dependencies, and the vendored libraries
      are reviewed and updated on a schedule; production builds use `npm ci`
      from the committed lockfile.
- [ ] The deployment's operator contact is published alongside the app, and
      `web/privacy.html` has been reviewed for any deployment-specific changes.
- [ ] No third-party scripts or trackers have been added; the strict CSP and
      offline behavior depend on keeping everything same-origin.
- [ ] Camera access remains browser-local; no server endpoint accepts or stores
      camera frames.
- [ ] If using containers, the app port is published only to `127.0.0.1`, the
      database lives on a persistent volume, and the container runs read-only
      as UID 10001 with all capabilities dropped.

## 12. Troubleshooting

- **`/healthz` returns 503.** Check that the database directory exists, is
  writable by the service user, and has free disk space. Check the service log
  for the request ID and exception class.
- **Every client shares one rate-limit bucket.** The proxy is on loopback and
  the app keys on the socket peer. Add proxy-level limits or adapt the client
  key for a trusted proxy.
- **404s after switching to the build.** Confirm `--web-root` ends in
  `build/web` and `--root` points at `build`, not the repository root.
- **PWA install, offline mode, or the camera is unavailable.** The page is not
  in a secure context. Use HTTPS or `localhost`.
- **`database is locked` errors.** Another process is writing the same SQLite
  file. Stop extra instances; run one process per database.
- **Shared globes disappear after a restart.** The service is starting with a
  different `--db` path and has created a new empty database. Use the same
  absolute path every time.
- **Port already in use.** Change `--port` and update the proxy target, or stop
  the conflicting process.
