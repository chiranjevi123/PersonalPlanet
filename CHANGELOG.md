# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-18

Phase 1: self-contained, reproducible production build.

### Added

- Vendored Three.js and MediaPipe Tasks/WASM assets under `web/vendor/`, plus
  the bundled hand model at `models/hand_landmarker.task`. The app makes no
  runtime CDN requests, and the build fails if the shell references a CDN.
- Reproducible minified build (`npm run build`, esbuild) that writes a
  deployable tree to `build/` with the web shell, copied assets, and models.
  Per-module JavaScript and total-tree size budgets fail the build when
  exceeded.
- `--web-root` and `--root` server flags, so the built output can be served
  directly (`--web-root build/web --root build`) without touching the source
  `web/` tree.
- ESLint (`npm run lint`) and TypeScript (`npm run typecheck`) quality gates,
  plus an aggregate `npm run verify` command.
- Cross-platform CI matrix on Windows, Ubuntu, and macOS with Node 20 and
  Python 3.12. CI runs the Python server/security tests, lint, typecheck, build,
  web helper tests, and Playwright end-to-end tests, and uploads the HTML report
  and failure artifacts.
- Deterministic Playwright fixtures for the Open-Meteo, USGS, and NASA EONET
  feeds, so end-to-end runs do not depend on third-party availability.
- Browser coverage for the minified `build/` output (including a no-CDN check),
  a Pixel-5 layout and performance-budget test, an accessibility regression test
  (accessible names, tab semantics with arrow keys, skip link), and offline/error
  state tests for weather, Earth Pulse, and shared-globe backend failures.
- Accessibility pass: skip link, roving tabindex and arrow-key support for all
  tablists, `aria-selected` on tab controls, additional live regions, labelled
  search, 44px mobile touch targets, and visible focus styles on all controls.
- Offline UX: persistent connection banner, retry of weather, Earth Pulse, and
  shared-globe refresh when connectivity returns, and a friendly shared-globe
  service-unreachable message.
- Production deployment assets: a multi-stage non-root `Dockerfile` (Node build
  stage plus Python 3.12 slim runtime with a `/healthz` healthcheck), a
  `.dockerignore`, a `compose.yaml` with a loopback-only published port,
  read-only root filesystem, dropped capabilities, and named database volume,
  a hardened `deploy/personal-planet.service` systemd unit, and a
  `deploy/Caddyfile` reverse-proxy template. A CI container job validates the
  Compose file, builds the image, and smoke-tests `/healthz` and `/web/`.
- Static deployment-artifact tests validating the container, Compose, systemd,
  and Caddy files and their database/static-root separation.
- CI container job that validates the Compose file, builds the image, and
  smoke-tests `/healthz`, `/web/`, and the image healthcheck.

### Changed

- Playwright records trace/screenshot diagnostics on first retry instead of
  continuously retaining video/trace for every test, avoiding WebGL readback
  stalls and teardown timeouts on Windows CI software rendering.
- Service worker (`pp-v5`) precaches only the lightweight app shell and
  Three.js; the ~19 MB MediaPipe bundle/WASM and hand model are cached on first
  Hand-mode use (and `/models/` is covered by runtime caching). Non-PWA E2E
  specs disable service-worker registration to keep Windows CI fast and
  deterministic.
- Expanded city catalogue (see `web/cities.js`).
- Legal and operations documentation: `LICENSE` (MIT), `SECURITY.md`,
  `TERMS.md`, `CHANGELOG.md`, and `docs/DEPLOYMENT.md`.

### Changed

- Production deployments can serve the minified build while local development
  continues to serve the unminified source tree.
- Documented the built-output layout, reverse-proxy requirements, backup and
  restore procedure, health monitoring, and upgrade steps.

### Security

- Vendoring removes third-party code delivery at runtime; the Content Security
  Policy keeps scripts limited to the app origin.
- CI now exercises the same security and browser suites on all three supported
  operating systems.

## [0.1.0] - 2026-12-18

Phase 0: the first mobile-web release.

### Added

- Touch-first 3D globe with day/night shading, drifting clouds, country borders,
  city markers, great-circle routes, layer controls, and guided missions.
- Earth Pulse markers for USGS earthquakes, NASA EONET wildfires, and
  Open-Meteo/CAMS air quality, with source and time details.
- My People: city search or globe selection, nicknames and relationship
  circles, local time and date-line labels, weather, city galleries, traveling
  city, hide/archive/remove flows, and presentation mode.
- Relationship guidance: a "good time to call" card, sunrise/sunset times,
  countdowns, and next-overlap windows.
- Hand mode: local MediaPipe `HandLandmarker` tracking, skeleton overlay,
  pinch-drag, push/pull and two-pinch zoom, swipe rotation, the summon gesture,
  coast/friction, tutorials, and live gesture diagnostics.
- Shared globes: create a globe, invite by link or QR-ready URL, join with a
  self-chosen city-level pin, update/pause a pin, 15-second live polling,
  activity messages, leave, rotate invite links, rotate a device token, export
  your own member data, and owner-only member removal and globe deletion.
- Unified person invites backed by a real two-person shared globe, with a
  local-link fallback when the backend is offline.
- Installable PWA: manifest, icons, offline app shell, install prompt, and a
  service worker that never caches `/api/` traffic.
- Postcard PNG export and 9:16 video export; video contains the rendered globe
  and, in Hand mode, a hand-skeleton overlay, never the raw camera image.
- Privacy page documenting local storage, server storage, and third-party
  requests.

### Changed

- Moved the SQLite database to `var/personal-planet.sqlite3`, outside the web
  root, and stopped serving `web/data/`.

### Security

- Static lockdown: allowlisted asset extensions only; dotfiles, traversal,
  source files, `web/data/`, and database files return 404.
- Content-Security-Policy and security headers on HTML and API responses;
  `no-store` and `X-Request-Id` on API responses.
- Hashed owner/member tokens, expiring invites, rate limits and member caps,
  owner-only deletion, member removal, a copyable device-local owner recovery
  key, and per-device token rotation.
- Region-only pins use country-level centroids; paused pins return no
  coordinates.
- Access logs contain only method, route shape, and status, never tokens,
  invite codes, query strings, or member IDs.
- Added `/healthz`, a modal focus trap, and invite-fragment clearing from the
  address bar after an invite is consumed.
- No GPS or geolocation requests; camera processing stays in the browser.

## [0.0.1] - legacy

### Changed

- The original Python/OpenCV/MediaPipe desktop app is no longer part of this
  repository. It moved to the separate
  [HandOrbit](https://github.com/chiranjevi123/HandOrbit) repository.

[1.0.0]: https://github.com/chiranjevi123/PersonalPlanet/releases/tag/v1.0.0
[0.1.0]: https://github.com/chiranjevi123/PersonalPlanet/releases/tag/v0.1.0
[0.0.1]: https://github.com/chiranjevi123/HandOrbit
