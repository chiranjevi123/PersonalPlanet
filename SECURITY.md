# Security policy

Personal Planet is a city-level shared-globe web app with a small Python
standard-library backend. This policy covers the code in this repository. It
does not cover independent deployments operated by other people.

## Supported versions

| Version | Supported |
| --- | --- |
| 1.0.x (current release) | Yes |
| 0.1.x | No. Upgrade to 1.0.x. |
| 0.0.1 (legacy desktop app) | No. The original Python/OpenCV/MediaPipe app moved to [HandOrbit](https://github.com/chiranjevi123/HandOrbit). |

Security fixes land on the current release line. If you are unsure whether a
deployment is current, compare its commit with the `main` branch of
[chiranjevi123/PersonalPlanet](https://github.com/chiranjevi123/PersonalPlanet).

## Reporting a vulnerability

Please report privately through GitHub Security Advisories:

1. Open the repository's **Security** tab.
2. Choose **Report a vulnerability** (direct link:
   <https://github.com/chiranjevi123/PersonalPlanet/security/advisories/new>).
3. Describe the issue there.

Do not open a public issue with exploit details. If private reporting is
unavailable, open a minimal public issue asking for a private contact channel,
without technical details or reproduction steps.

Never include any of the following in a report, screenshot, or log:

- real owner tokens, member tokens, or owner recovery keys;
- real invite codes or invite URLs;
- database files or dumps;
- display names, city choices, or other data belonging to real users;
- request headers, cookies, or `localStorage` contents from a real deployment.

Reproduce with a local instance and test data, then redact anything that could
identify a person or grant access to a globe.

A useful report includes the affected version or commit, how the app was
running (source tree or built `build/` output), the deployment shape if
relevant, minimal reproduction steps, impact, and any suggested fix.

## Scope

In scope:

- the browser app under `web/` (HTML, CSS, modules, service worker, vendored
  Three.js and MediaPipe integration);
- the standard-library server in `web/server.py` (static hosting, headers,
  request parsing, SQLite storage);
- the shared-globe API (create, preview, join, read, update, leave, delete,
  invite rotation, token rotation, member export);
- privacy behavior that the project claims: region-only pins, paused pins,
  hashed tokens, safe access logs, and local-only camera processing.

Out of scope:

- **Operator misconfiguration.** Missing HTTPS, an exposed database or backup,
  a permissive reverse proxy, disabled proxy rate limits, publicly posted
  invite links, an unpatched host, or other deployment choices made by whoever
  runs an instance.
- **Third-party services and feeds.** Open-Meteo, USGS, NASA EONET, browser
  implementations, and upstream Three.js/MediaPipe issues, unless the project's
  integration creates a new exploitable condition.
- **Denial of service and volumetric abuse.** Traffic floods, load testing,
  brute-force or credential-stuffing runs, and resource-exhaustion attempts.
- **Social engineering and phishing.** Including fake invite links sent to
  people who did not expect them.
- **Physical access.** Compromised devices, browser profiles, or
  `localStorage` on an unlocked machine.
- **Modified forks and custom deployments.** Report those to their operators.
- **Upstream dependency advisories with no plausible impact** on how this app
  uses the dependency.

## Existing hardening

The current code includes:

- **Static lockdown.** Only allowlisted extensions are served from `/web/`,
  `/assets/`, and `/models/`. Dotfiles, `..` traversal, source files,
  `web/data/`, and SQLite files return 404. The database lives outside the
  static roots (default `var/personal-planet.sqlite3`).
- **Headers.** HTML and API responses send a Content-Security-Policy,
  `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`,
  `X-Frame-Options: DENY`, a restrictive `Permissions-Policy` (geolocation
  disabled), and COOP/CORP. API responses add `Cache-Control: no-store` and an
  `X-Request-Id`.
- **Hashed bearer tokens.** Owner and member tokens are generated with
  `secrets.token_urlsafe(32)` and stored as SHA-256 hashes. Invite codes are
  separate bearer secrets and are stored so the owner can retrieve them; the
  database must therefore be protected like a credential store.
- **Rate limits and caps.** Preview/join attempts, globe creation, and
  authenticated reads are rate limited per socket peer address. Request bodies
  are capped at 64 KiB, members per globe are capped, and invites expire after
  seven days by default.
- **Privacy defaults.** Region mode uses country-level centroids rather than
  the member's chosen city; paused mode returns no coordinates. There is no GPS
  or device-location request anywhere in the client or API.
- **Local camera processing.** Hand tracking runs in the browser. Camera frames
  are never uploaded, and exported video contains the rendered globe plus a hand
  skeleton, not the raw camera image.
- **Safe logs.** Access logs contain only method, route shape, and status.
  Tokens, invite codes, query strings, member IDs, and request bodies are not
  logged. Unexpected errors log a request ID, exception class, and route shape.
- **Owner controls.** Owners can remove members, rotate invites, rotate their
  device token, export their own record, and delete a globe. Deletion cascades
  to member rows.

## Safe harbor and testing expectations

Good-faith research is welcome under these conditions:

- Test only a local instance or a deployment you own or have explicit written
  permission to test. Do not test someone else's Personal Planet deployment.
- Use test globes, test display names, and test invite codes. Do not join,
  read, modify, or delete real users' globes, and do not use real invite links.
- Do not perform denial-of-service testing, stress or load testing, automated
  scanning against public instances, brute force, spam, or any activity that
  degrades service for others.
- Do not access data beyond what is needed to demonstrate the issue. Stop
  immediately if you encounter real user data and report what happened.
- Do not pivot to other systems, establish persistence, or test third-party
  services such as Open-Meteo, USGS, or NASA EONET.
- Give the maintainers reasonable time to fix the issue before public
  disclosure, and do not publish working exploit details for unresolved issues.

If you follow this policy in good faith, the project will not pursue legal
action against you for your research, and will work with you on remediation and
credit. This safe harbor covers the project maintainers only; it cannot
authorize testing of deployments run by other operators. It does not waive
rights against bad-faith activity, extortion, privacy violations, or service
disruption.

## Response targets

These are best-effort targets, not a contractual SLA:

- Acknowledge a private report within 3 business days.
- Complete initial triage and severity assessment within 7 business days.
- Target a fix or mitigation within 30 days for critical/high issues and within
  90 days for medium/low issues, depending on complexity.
- Coordinate disclosure with the reporter, normally within 90 days or once a
  fix is available, whichever comes first.

There is no bug bounty program. Reporters can be credited in the advisory if
they want to be.
