# Terms of use

Last updated: 18 December 2026

These terms explain what Personal Planet is, what you may do with it, and the
limits of what it promises. They are written in plain language. They are a
practical template for the open-source project, not legal advice; if you run a
public deployment, have qualified counsel review them for your jurisdiction.

In these terms, "the app" means this Personal Planet web app and its
shared-globe service. "Operator" means the person or organization hosting the
deployment you are using. The repository maintainers publish the software; a
separate operator may run the instance you visit.

## 1. What the service is

Personal Planet shows city-level pins for people you care about, alongside local
time, weather, and Earth Pulse data, on an interactive 3D globe. You can use it
locally without an account, or create a shared globe and invite people to place
their own city-level pin.

Personal Planet is **not**:

- a live GPS tracker or a way to find anyone's exact location;
- an account system, contact list, or messaging service;
- an emergency, safety, medical, or dispatch service;
- a guarantee that another person is at the location shown. Pins are
  self-declared, may be out of date, and can be paused or removed at any time.

Do not rely on this app to locate someone, to confirm that someone is safe, or
to make emergency decisions. Call local emergency services instead.

## 2. Accounts, invites, and responsibility

There are no user accounts and no password recovery. Access to a shared globe
works through invite links and bearer tokens stored in the browser:

- Share invite links privately with the people you intend to invite.
- Anyone who has an invite link can join while it is valid and the globe is not
  full. Treat invite links like keys.
- The person who creates a globe is its owner. The owner can rotate the invite,
  remove members, and delete the globe and all its pins.
- The owner recovery key can be copied from the owner's shared-globe list on
  the device where the globe was created. If that key and the device's stored
  token are both lost, the project cannot restore ownership.
- Clearing browser data removes local people, preferences, and stored globe
  tokens. This cannot be undone by the operator.

You are responsible for the invites you create and share, and for the display
name and pin you choose.

## 3. Acceptable use

You agree not to:

- harass, threaten, stalk, impersonate, or discriminate against anyone;
- post or share illegal content, or use the app to plan or carry out illegal
  activity;
- try to access, modify, disrupt, or delete another person's globe, tokens, or
  data without permission;
- guess, brute-force, scrape, or enumerate invite codes, tokens, globe IDs, or
  member records;
- use bots, scripts, or automated requests to overload the service, bypass rate
  limits, or create globes in bulk;
- upload or distribute malware, or attempt to break the app's security,
  headers, or access controls;
- use the app in a way that violates the terms of a data provider or applicable
  law.

The operator may remove content, remove members, delete globes, or restrict
access to protect users or the service.

## 4. Your content and display names

You keep whatever rights you have in the display names, pins, and other content
you add. You grant the operator permission to store and display that content to
the members of the globes you join, as needed to run the service.

Choose a display name you have the right to use. Do not impersonate another
person or organization. Display names and city/region labels are visible to
everyone in a shared globe, so do not put sensitive information in them.

## 5. Shared globe ownership and moderation

A shared globe belongs to its creator. The owner controls the invite link, can
remove any member's pin, can rotate the link, and can delete the globe. Deleting
a globe immediately removes its member rows.

Members can update their own pin, switch between city, region-only, and paused
modes, rotate their device token, export their own member record, or leave at
any time. In region mode, other members see a country-level label and a
country-level centre, not the member's chosen city. In paused mode, no
coordinates are returned.

Moderation is handled by the owner and the operator, not by the software
maintainers. If a globe is being misused, contact its owner or the operator of
the deployment.

## 6. Third-party data and services

The app contacts third parties directly from your browser when you use certain
features:

- **Open-Meteo** provides current weather and air-quality model data. Open-Meteo
  publishes its own terms, which include attribution requirements and limits on
  free/non-commercial use. If you operate this app publicly or commercially,
  review those terms and obtain any plan or API key you need. The Earth Pulse
  panel identifies its sources; the operator is responsible for meeting each
  provider's current attribution requirements for their deployment.
- **USGS** provides earthquake feeds. **NASA EONET** provides wildfire events.
  Both are informational sources, may be delayed or incomplete, and are not
  safety-critical.
- **Earth Pulse is informational only.** Earthquake, wildfire, and air-quality
  markers are not warnings, forecasts, or health advice. Do not use them for
  emergency response, evacuation, travel safety, or medical decisions.

These services are not controlled by the project. Their availability, accuracy,
licensing, and privacy practices are their own. If a provider changes or stops
its API, the related feature may stop working.

## 7. Availability and changes

The app is provided as-is and as-available. The operator may change, suspend, or
discontinue any part of the service at any time, including features, limits, and
retention. There is no SLA, uptime guarantee, or promise that data will be
preserved. Backups, if any, are the operator's responsibility.

The project may update these terms. The updated version will be published with
the app or repository, with a new "Last updated" date. Continued use after a
change means you accept the updated terms.

## 8. Disclaimer of warranty

To the maximum extent permitted by law, the app and all data are provided
without warranties of any kind, express or implied, including warranties of
merchantability, fitness for a particular purpose, accuracy, and
non-infringement. The project does not warrant that the app will be
uninterrupted, error-free, secure, or that any pin, time, weather reading, or
event marker is accurate or current.

## 9. Limitation of liability

To the maximum extent permitted by law, the maintainers, contributors, and
operator are not liable for indirect, incidental, special, consequential, or
punitive damages, or for lost data, lost profits, or missed communications,
arising from use of or inability to use the app. Where liability cannot be
excluded, it is limited to the greater of the amount you paid to use the app (if
any) or the minimum amount required by applicable law.

Nothing in these terms limits liability that cannot legally be limited.

## 10. Termination

You may stop using the app at any time and clear its data from your browser. The
operator may suspend or remove access, globes, or content for violations of
these terms or to protect the service. Sections that by their nature should
survive termination (including disclaimers, limitation of liability, and
governing law) will survive.

## 11. Governing law

These terms are governed by the laws of [governing jurisdiction], without regard
to conflict-of-law rules. Disputes will be handled in the courts of
[governing jurisdiction], unless applicable consumer law gives you a different
forum. Operators should replace these placeholders with their own jurisdiction.

## 12. Contact

Questions about these terms or a deployment:

- Operator: [operator name]
- Contact: [operator contact email]
- Repository: <https://github.com/chiranjevi123/PersonalPlanet>

For privacy practices, see the privacy page linked in the app
(`web/privacy.html`). For security reports, follow [SECURITY.md](SECURITY.md).
