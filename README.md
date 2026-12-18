# Personal Planet — Your people. Their time.

A mobile-web-first 3D globe for the people who matter: where they are, what time it is for them, and when it is a good time to call. Built with Three.js, a small Python stdlib server, and SQLite. **No GPS, no exact addresses, no tracking.**

This repository contains the web version. The original Python/OpenCV/MediaPipe desktop app is kept in the separate [HandOrbit](https://github.com/chiranjevi123/HandOrbit) repository.

## Features

- **Touch-first globe** with drag-to-spin, pinch/wheel zoom, city pins, country borders, animated great-circle routes, drifting clouds, stars, and solar day/night shading.
- **My People** — add people by city or by tapping the globe; nicknames, relationship circles, local time, time difference, sunrise/sunset, weather, and a three-photo city gallery.
- **Hand mode (optional)** — one-hand phone gestures or two-hand desktop gestures via MediaPipe in the browser. Camera frames never leave the device, and video exports contain only the globe plus a hand-skeleton overlay.
- **Shared globes** — create a globe, invite by link, and let each person choose their own city-level pin. Members can use city, region-only, or paused visibility; owners can remove pins, rotate invites, export their data, and delete the globe.
- **Earth Pulse** — USGS earthquakes, NASA EONET wildfires, and Open-Meteo/CAMS air-quality estimates.
- **Guided missions**, postcard/video sharing (9:16), presentation mode, and an installable PWA with an offline app shell.

- **Accessibility and offline states:** skip link, full keyboard tab navigation with arrow keys, visible focus, labelled controls, 44px mobile touch targets, a persistent offline banner, and clear retry/error states for weather, Earth Pulse, and shared globes.
- **Performance budgets:** `npm run build` enforces per-module and total-tree limits; the Pixel-5 Playwright project enforces initial JS/asset byte budgets and a throttled boot-time budget.

## Quick start

Requires Python 3.12+ and (for tests) Node.js 20+.

```powershell
python web/server.py --port 8000
```

Open <http://localhost:8000/web/>.

Useful options:

```powershell
python web/server.py --port 8000 --db var/globes.sqlite3 --invite-ttl-hours 168 `
  --rate-limit 15 --create-rate-limit 30 --read-rate-limit 240 --max-members 50
```

- The SQLite database defaults to `var/personal-planet.sqlite3`, outside the web root and git-ignored.
- `GET /healthz` returns `{"status":"ok","database":"ok"}` (or 503 when the database is unavailable).
- The server only serves allowlisted static files from `web/`, `assets/`, and `models/`; source files, dotfiles, `web/data/`, and the database are never exposed.

## Tests

```powershell
# Python server + privacy/security regression tests
python -m unittest discover -s tests -v

# Lint, type check, build, and web helper unit tests
npm run verify

# Browser E2E (builds first, then starts the server on port 8123)
npm run test:e2e
```

`npm run build` produces a minified deployable tree in `build/`; serve it with
`python web/server.py --web-root build/web --root build`. Playwright runs a
desktop Chromium project plus a Pixel 5 mobile project and also verifies the
built output. CI runs everything on Windows, Ubuntu, and macOS. See
`web/README.md` for reporting, headed/UI modes, and CI notes.

## Project layout

```
web/            web app, service worker, icons, shared-globe server, docs
e2e/            Playwright end-to-end specs
tests/          Python server/security and deployment-artifact tests
assets/         city gallery photos + Natural Earth country boundaries
models/         bundled MediaPipe hand-landmarker model
deploy/         hardened systemd unit and Caddy reverse-proxy config
var/            local SQLite database (git-ignored)
```

## Deployment

For a container deployment, build and start the loopback-only Compose stack:

```bash
docker compose up -d --build
curl -fsS http://127.0.0.1:8000/healthz
```

`Dockerfile` builds the minified tree, runs as a non-root user with a
`/healthz` healthcheck, and `compose.yaml` persists SQLite in a named volume
while publishing the app only on `127.0.0.1:8000`. Put `deploy/Caddyfile`
(adjusted for your domain) or your own HTTPS reverse proxy in front of it.

Without Docker, serve `web/` and the API from `web/server.py` behind an HTTPS
reverse proxy, ideally with the hardened `deploy/personal-planet.service`
systemd unit. Keep the SQLite file on persistent storage outside any static
root, back it up regularly, and enforce per-client rate limits at the proxy
when exposing the app publicly. The service worker never caches `/api/`
traffic. A reverse proxy must forward the client address used for rate
limiting, or limits should be enforced at the proxy.

See [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) for the production runbook:
container and host builds, HTTPS reverse-proxy setup, systemd installation,
`/healthz` monitoring, SQLite backup and restore, upgrades, and the security
checklist.

## Privacy, terms, and security

Personal Planet stores city-level pins only. My People and shared-globe tokens live in the browser's `localStorage`; shared globes store display names, city keys, visibility mode, timestamps, and hashed tokens. Access logs contain only method, route shape, and status. See [`web/privacy.html`](web/privacy.html) for the full data and third-party disclosure and [`web/terms.html`](web/terms.html) for the plain-language terms of use.

- [`LICENSE`](LICENSE) — MIT licence.
- [`SECURITY.md`](SECURITY.md) — supported versions and private vulnerability reporting.
- [`TERMS.md`](TERMS.md) — full terms of use (source for `web/terms.html`).
- [`CHANGELOG.md`](CHANGELOG.md) — release history; the project follows Semantic Versioning (see the versioning policy below).

### Versioning

Version numbers follow [Semantic Versioning](https://semver.org/). `MAJOR` covers breaking changes to shared-globe APIs, storage formats, or deployment requirements; `MINOR` covers user-facing features and backwards-compatible additions; `PATCH` covers fixes and security updates. Record every release in `CHANGELOG.md`, keep the `package.json` version and `CHANGELOG.md` in sync, and bump the service-worker `VERSION` in `web/sw.js` when changing the precached shell.

## Credits

- Earth textures: NASA Blue Marble; cloud maps from the CC0 daily-cloud-maps archive.
- Country boundaries: [Natural Earth 1:110m Admin 0 Countries](https://www.naturalearthdata.com/downloads/110m-cultural-vectors/110m-admin-0-countries/) (public domain).
- Weather and air quality: [Open-Meteo](https://open-meteo.com/) (CC BY 4.0).
- Earthquakes: [USGS](https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php). Wildfires: [NASA EONET](https://eonet.gsfc.nasa.gov/docs/v3).
- Hand tracking: [MediaPipe Hand Landmarker](https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task).
- City photos: Wikimedia Commons; per-file credits are shown in the gallery and listed in [`assets/city_galleries/SOURCES.md`](assets/city_galleries/SOURCES.md).
