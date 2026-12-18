# Personal Planet — mobile-web version

This is the mobile-first web version of the project. The original Python/OpenCV/MediaPipe desktop app remains in the separate [HandOrbit](https://github.com/chiranjevi123/HandOrbit) repository; this folder contains the current product, built around the corrected positioning:

> **Your people. Their time. One living planet.**

It is deliberately **not** a live GPS friend tracker. People use city-level pins, choose their own display city when they accept an invite, and can pause, archive, hide, or remove pins.

## Run locally

From the repository root, use the bundled backend (serves the web app and the shared-globe API):

```powershell
python web/server.py --port 8000
```

A plain static server (`python -m http.server 8000`) still works for the local-only globe/people/hand features, but shared globes require `web/server.py`.

Hardening options:

```powershell
python web/server.py --port 8000 --invite-ttl-hours 168 --rate-limit 15 --create-rate-limit 30 --read-rate-limit 240 --max-members 50
```

- `--invite-ttl-hours 0` disables invite expiry (not recommended for public hosting).
- `--rate-limit N` caps unauthenticated preview/join attempts per IP per minute.
- `--create-rate-limit N` caps shared-globe creations per IP per hour (default 30).
- `--read-rate-limit N` caps authenticated shared-globe reads per IP per minute (default 240).
- `--max-members N` caps members per shared globe (default 50).
- The SQLite database defaults to `var/personal-planet.sqlite3` (outside the web root, git-ignored). `web/data/` is never served.

Then open:

```text
http://localhost:8000/web/
```

For phone testing, use a secure HTTPS origin or a local tunnel. Mobile browsers normally block camera access on insecure HTTP pages; `localhost` is treated as a secure context on the same computer.

## Tests

Helper/unit tests (Node + Python):

```powershell
npm run test:web
python -m unittest discover -s tests
```

Quality checks and the reproducible build:

```powershell
npm run lint       # ESLint (web modules, scripts, E2E specs)
npm run typecheck  # TypeScript checks for the pure logic modules
npm run build      # minified deployable tree in build/
npm run verify     # lint + typecheck + build + helper tests
```

- `npm run build` minifies each ES module into `build/web/` and copies `assets/` and `models/` next to it. The source `web/` folder is untouched, so `python web/server.py` still serves the unminified app.
- To serve the built output: `python web/server.py --web-root build/web --root build`. Its size budget fails the build if any module or the total tree grows too large.
- `web/vendor/` (Three.js, MediaPipe) is copied verbatim; the build verifies the shell contains no CDN URLs.

Browser end-to-end tests (Playwright drives real Chromium against `web/server.py`):

```powershell
npm install
npx playwright install chromium
npm run test:e2e
```

- `npm run test:e2e` runs `npm run build` first; `e2e/build.spec.mjs` then starts a second server against `build/web` and verifies the minified app renders with no CDN requests.
- The main E2E config starts its own server on `http://127.0.0.1:8123` with a disposable `.e2e-data/globes.sqlite3` database.
- `npm run test:e2e:headed` runs visibly; `npm run test:e2e:ui` opens interactive UI mode; `npm run test:e2e:report` opens the HTML report.
- Covered journeys: Explore mission card minimize/restore/End/Escape/completion, adding a person + persistence + relationship guidance, shared-globe create → guest join (region mode) → pin update → owner removes guest → export → token rotation → owner delete, PWA manifest + offline app shell, modal focus trap/restore, accessibility (accessible names, roving tabindex/arrow keys on tabs, skip link), offline/error states (connection banner, weather/Earth Pulse retry, shared backend unreachable message), security headers + static lockdown, the minified build, and Pixel-5 mobile layout + performance budget tests (shell boot under 4x CPU throttle with JS/asset byte budgets).
- CI runs the same suites on Windows, Ubuntu, and macOS with Node 20 and Python 3.12.
- External weather and Earth Pulse feeds are intercepted with fixtures (`e2e/fixtures.mjs`), so E2E is deterministic and does not depend on third-party availability.
- E2E artifacts (`test-results/`, `playwright-report/`) are git-ignored.
- CI uploads `playwright-report/` and failure artifacts (`test-results/`: traces, screenshots, videos, `error-context.md`) as downloadable GitHub Actions artifacts on every run.

## Install as an app (PWA)

Service workers, the install prompt, the camera (Hand mode), and the native share sheet all require a **secure context**: either `http://localhost` on the same machine or any `https://` origin. Plain `http://192.168.x.x` will render the app, but install/offline/camera will stay unavailable.

- **Chromium (Android/desktop):** open the app over HTTPS or localhost. When the install criteria are met, an **Install app** button appears in the people drawer; the browser menu's *Install app / Add to Home screen* also works.
- **iOS Safari:** Share → **Add to Home Screen**. iOS does not fire `beforeinstallprompt`, so the in-app button stays hidden.
- **Offline behaviour:** the app shell and Three.js are precached on the first online visit. MediaPipe's hand-tracking bundle/WASM and the hand model are cached on demand in the service worker the first time Hand mode uses them, so after one online Hand-mode session they also work offline without downloading ~19 MB for users who never use Hand mode. Only live weather, Earth Pulse, and shared-globe sync need a connection. Shared-globe `/api/` requests are never cached by the service worker.
- **Updating:** `sw.js` bumps its cache version (`VERSION`). Change that value when shipping a clean shell reset; otherwise static assets refresh stale-while-revalidate and navigations are network-first. `index.html`, `manifest.webmanifest`, and `sw.js` are served with `Cache-Control: no-cache` by `server.py`.

Quick HTTPS test on a phone using a tunnel:

```powershell
python web/server.py --port 8000
cloudflared tunnel --url http://localhost:8000
```

Open the `https://…trycloudflare.com/web/` URL on the phone. (Any equivalent tunnel such as ngrok works.)

## Deploying with HTTPS

The shared-globe backend is a single stdlib Python process backed by SQLite, intended to sit behind a TLS-terminating reverse proxy.

1. Run the server bound to loopback on the host:

   ```powershell
   python web/server.py --host 127.0.0.1 --port 8000 --db var/globes.sqlite3 --invite-ttl-hours 168 --rate-limit 15
   ```

2. Put Caddy (automatic HTTPS) in front of it:

   ```caddyfile
   planet.example.com {
       reverse_proxy 127.0.0.1:8000
   }
   ```

   Or nginx with a Let's Encrypt certificate:

   ```nginx
   server {
       listen 443 ssl;
       server_name planet.example.com;
       # ssl_certificate / ssl_certificate_key from certbot
       location / {
           proxy_pass http://127.0.0.1:8000;
           proxy_set_header Host $host;
           proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
       }
   }
   ```

3. Operational notes:
   - Keep the SQLite file (default `var/personal-planet.sqlite3`, git-ignored) on persistent storage outside any static root and back it up regularly (for example `sqlite3 var/globes.sqlite3 ".backup backup.sqlite3"`).
   - The rate limiter is in-memory per process and resets on restart; run a single server process per database. It is keyed by the socket peer address, so behind a reverse proxy enforce per-client limits at the proxy or adapt `_client_key()` with a trusted-proxy setting.
   - Use `--invite-ttl-hours 0` only for a private event; otherwise keep the 7-day default.
   - Member tokens are stored hashed server-side and held in the browser's `localStorage`. **New device token** invalidates tokens on other devices; **Delete globe** is owner-only; the owner can remove a member and copy a device-local **Recovery key** (owner token).
   - There is no account system: invite links are the access mechanism, so share them privately.
   - Health check: `GET /healthz` returns `{"status":"ok","database":"ok"}` or 503 when the database is unavailable.

## Security & privacy hardening

- **Static lockdown:** the server only serves allowlisted asset extensions (`html/css/js/mjs/json/webmanifest/images/fonts/task/wasm/shp`) from `/web/`, `/assets/`, and `/models/`. Dotfiles, `..` traversal, `web/data/`, source files, and the SQLite database return 404.
- **Headers:** HTML and API responses include a Content-Security-Policy, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `Permissions-Policy`, COOP/CORP; API responses also send `Cache-Control: no-store` and `X-Request-Id`.
- **CSP allowlist:** `script-src` is `'self' 'wasm-unsafe-eval'` (no CDN); `connect-src` allows only `'self'`, Open-Meteo, USGS, and NASA EONET. All Three.js/MediaPipe assets are vendored under `web/vendor/`. `style-src` allows inline styles for library compatibility.
- **Region privacy:** region-only pins use country-level centres from `web/country-centroids.json`, never the member's chosen city or the city catalogue. Unknown countries get the region label with no coordinates.
- **Moderation:** owners can remove any member pin from the members list; members can leave or rotate their device token; the owner recovery key can be copied from the shared-globe list (it is device-local, so store it safely).
- **Privacy page:** `web/privacy.html` (linked from the people drawer) documents local/server storage and every third-party request. `web/terms.html` covers acceptable use, ownership, and data disclaimers.
- **Legal and ops docs:** see `LICENSE`, `SECURITY.md`, `TERMS.md`, `CHANGELOG.md`, and `docs/DEPLOYMENT.md` (build, HTTPS proxy, `/healthz` monitoring, backup/restore, upgrades).
- **No GPS:** nothing in the client or API asks for device location; camera frames stay in the browser and video exports contain only the globe plus the hand skeleton.

## Implemented in this first web build

- Touch-first 3D globe using web-optimized derivatives in `web/assets/` (4096px Earth, smoothed 2048px clouds)
- 101-city catalogue across 33 countries, validated by tests for unique keys/aliases, valid IANA timezones, country centroids, coordinates, and gallery photo paths
- Orthographic globe framing and custom shader day/night + cloud blending, modelled on the Python renderer's softer shading
- Drag to spin, tap pins/cities, pinch or wheel to zoom
- Solar day/night lighting using the same NOAA-style solar subpoint approach as the original desktop app
- Slowly drifting cloud layer blended in the globe shader
- Country borders parsed in-browser from the existing Natural Earth shapefile
- Curated city markers and animated great-circle flight routes from the original desktop data
- Layers menu for borders, city markers, routes, clouds, stars, and Earth Pulse (persisted locally)
- Earth Pulse markers for USGS earthquakes, NASA EONET wildfires, and Open-Meteo/CAMS air quality, with source/time details and nearest-event context for the selected city
- Guided web missions (Chase the daylight, Across the Atlantic, Pacific rim) with fly-to stops and route highlighting; the mission card can be minimized to a resume pill and dismissed with End/Close or Escape
- Backend-backed shared globes (`web/server.py`, SQLite, token-based membership): create a globe, invite by link/QR-ready URL, join by choosing your own city-level pin, update/pause your pin, rotate invite links, and leave. Modes are city, region-only, or paused — never GPS.
- Relationship intelligence: a **good time to call** card in the selection sheet (now / next overlap window / message instead), sunrise and sunset times, next sunrise/sunset countdown, and clear date-line labels ("Tomorrow there") for people a day ahead.
- Live shared globes: poll every 15 seconds while open, with join/update/leave activity messages, relative "Updated X ago" timestamps, and briefly highlighted changed pins.
- Unified invites: the person-card **Invite link** now creates a real two-person backend shared globe, so the recipient chooses their own pin on any device (falls back to a local invite link when the backend is offline).
- Deployment hardening: invite links expire after 7 days by default (configurable), rate limiting on preview/join, owner-only globe deletion, export-my-data, per-member device-token rotation, and access logs that never include tokens or invite codes.
- Installable PWA (`manifest.webmanifest`, branded icons, offline service worker): the app shell, local people, and Three.js load offline after the first online visit; shared-globe API traffic and live Earth Pulse/weather feeds are never cached; Chromium browsers show an **Install app** button in the people drawer.
- Demo “Mom · New Delhi” example pin
- My People:
  - Add a person by searching a city or picking a point on the globe
  - Nickname shortcuts and relationship circles
  - Local time, date-line label, and time difference
  - Weather for the selected city when online
  - Three-photo city gallery slideshow with prev/next, dots, auto-advance, and author/licence credit where available
  - Edit, traveling city, hide/archive/remove flows
  - People list sorted by their current part of day
  - Presentation mode using initials
- Hand mode:
  - Touch | Hand toggle at the top
  - Camera-permission primer before enabling the camera
  - One-hand phone tutorial with a ghost-hand guide
  - Two-hand desktop tutorial path
  - Live skeleton overlay
  - Pinch-drag movement and push/pull or two-pinch zoom
  - Index+middle-fingers-up swipe rotation, modelled on the original desktop gesture engine (pinch hysteresis, exact swipe-anchor acceptance window, swipe-velocity gain, sustained spin, pose grace, and coast/friction)
  - Summon state matching the original desktop gesture engine: two-hand pinches first come together (<0.18 separation) and then pull apart (>0.25); one-hand phone mode uses pinch + pull toward camera. Move/zoom/spin controls stay locked until summon succeeds.
  - Live gesture diagnostics in the Hand panel (pose, pinch gaps, pointer velocity, spin speed, summon state) for evidence-based tuning
  - Open-palm/fist visibility controls
  - Gesture cheat sheet with practice steps
- Invite links:
  - Generate a private invite URL for a person
  - Recipient chooses a display name and city-level pin in the browser
  - No account or exact location is required
- Postcard and video sharing:
  - Downloadable PNG postcard generated from the current globe moment
  - 9:16 (720×1280) video export recorded from a composited canvas: globe full-frame, caption band, and hand-skeleton PiP only in Hand mode (raw camera/face is never recorded)
  - Native share sheet where supported

The selected person/city card is collapsed into a bottom-left launcher button by default; clicking it opens the person tab without covering the centre of the globe.

People, preferences, tutorial completion, and learned gestures are stored locally in the browser. There is no server account in this prototype.

## Intentionally not implemented yet

These were placed in later roadmap phases rather than hidden inside V1:

- A broader server-side city/geocoding database
- Creator transparent-overlay output

## Privacy model

- No live GPS tracking
- City- or region-level pins only
- Hand tracking runs in the browser with MediaPipe Tasks `HandLandmarker` in VIDEO mode, using the same model family and confidence thresholds as the original desktop app (fully bundled: `models/hand_landmarker.task` and `web/vendor/mediapipe/`)
- Default hand sharing concept uses the skeleton overlay, not the face
- Invite recipients choose their own displayed city
- Camera can be turned off from Hand mode; by default it stops when leaving Hand mode

## Files

- `index.html` — mobile-web interface
- `styles.css` — responsive touch-first UI
- `app.js` — globe, people, invite, sharing, and tutorial state
- `hand.js` — MediaPipe Tasks HandLandmarker adapter and pose features
- `gesture-engine.js` — pure pinch/summon/swipe/coast logic ported from `controls.py`
- `gesture-engine.test.mjs` — Node tests mirroring the Python gesture cases (`node --test web/gesture-engine.test.mjs`)
- `borders.js` — browser shapefile parser matching `geography.py` output
- `world-data.js` — airport/route/mission data mirrored from `geography.py`/`missions.py`
- `earth-pulse.js` — USGS/EONET/Open-Meteo parsers and fetchers mirrored from `earth_pulse.py`
- `earth-pulse.test.mjs` — Node tests for the Earth Pulse parsers and nearest-event logic
- `shared-globes.js` — shared-globe invite/API/registry client helpers
- `shared-globes.test.mjs` — Node tests for invite parsing and registry helpers
- `manifest.webmanifest` — PWA metadata (standalone display, theme colours, icons)
- `sw.js` - offline service worker (network-first shell, stale-while-revalidate assets and `/models/`, precaches the shell + Three.js, caches MediaPipe bundle/WASM/model on first Hand-mode use, never caches `/api/`)
- `vendor/` - bundled Three.js and MediaPipe Tasks/WASM files (no runtime CDN)
- `icons/` — generated app icons (192, 512, maskable 512, Apple touch 180, favicon 32)
- `../playwright.config.mjs` — Playwright E2E configuration (auto-starts `server.py`)
- `../e2e/` — browser tests for missions, people, shared globes, PWA/offline, and mobile layout
- `server.py` — stdlib HTTP server + SQLite shared-globe API (see `tests/test_web_server.py`)
- `cities.js` — city-level place dataset for the web prototype
- `timeutils.js` — timezone, date-line, solar/sunrise-sunset, call-window, and overlap helpers
- `timeutils.test.mjs` — Node tests for solar times, polar day/night, call guidance, and date-line labels
- `gesture-engine.test.mjs` — Node tests for the Python-ported gesture math
