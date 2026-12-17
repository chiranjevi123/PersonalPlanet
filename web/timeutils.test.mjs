import test from "node:test";
import assert from "node:assert/strict";

import {
  callGuide,
  formatDuration,
  nextLightTransition,
  relativeDayShort,
  sunTimes,
} from "./timeutils.js";

const DELHI = { name: "New Delhi", country: "India", latitude: 28.6139, longitude: 77.209, timezone: "Asia/Kolkata" };
const LONDON = { name: "London", country: "United Kingdom", latitude: 51.5072, longitude: -0.1276, timezone: "Europe/London" };
const NEW_YORK = { name: "New York", country: "United States", latitude: 40.7128, longitude: -74.006, timezone: "America/New_York" };
const LOS_ANGELES = { name: "Los Angeles", country: "United States", latitude: 34.0522, longitude: -118.2437, timezone: "America/Los_Angeles" };
const AUCKLAND = { name: "Auckland", country: "New Zealand", latitude: -36.8485, longitude: 174.7633, timezone: "Pacific/Auckland" };
const TROMSO = { name: "Tromso", country: "Norway", latitude: 69.6492, longitude: 18.9553, timezone: "Europe/Oslo" };

function minutesOfDay(date, timezone) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  const map = Object.fromEntries(parts.filter((p) => p.type !== "literal").map((p) => [p.type, Number(p.value)]));
  return map.hour * 60 + map.minute;
}

function assertCloseToMinutes(actual, expectedMinutes, tolerance = 12) {
  const diff = Math.abs(actual - expectedMinutes);
  const wrapped = Math.min(diff, 1440 - diff);
  assert.ok(wrapped <= tolerance, `expected ~${expectedMinutes} min, got ${actual} min (diff ${wrapped})`);
}

test("formatDuration and relativeDayShort read naturally", () => {
  assert.equal(formatDuration(0), "0m");
  assert.equal(formatDuration(45), "45m");
  assert.equal(formatDuration(60), "1h");
  assert.equal(formatDuration(130), "2h 10m");
  assert.equal(formatDuration(-5), "0m");

  // 20:00 UTC = 13:00 in Los Angeles (same day) but 08:00 next day in Auckland.
  const moment = new Date("2026-06-21T20:00:00Z");
  assert.equal(relativeDayShort(AUCKLAND.timezone, "America/Los_Angeles", moment), "Tomorrow there");
  assert.equal(relativeDayShort("America/Los_Angeles", AUCKLAND.timezone, moment), "Yesterday there");
  assert.equal(relativeDayShort(LONDON.timezone, "Europe/London", moment), "Same day");
});

test("sunTimes matches known New Delhi solstice sunrise and sunset", () => {
  const moment = new Date("2026-06-21T06:00:00Z");
  const times = sunTimes(DELHI, moment);
  assert.equal(times.polarDay, false);
  assert.equal(times.polarNight, false);
  assert.ok(times.sunrise && times.sunset);
  // New Delhi on 21 June: sunrise ~05:24 IST, sunset ~19:22 IST.
  assertCloseToMinutes(minutesOfDay(times.sunrise, DELHI.timezone), 5 * 60 + 24);
  assertCloseToMinutes(minutesOfDay(times.sunset, DELHI.timezone), 19 * 60 + 22);
});

test("sunTimes handles polar day and polar night", () => {
  const summer = sunTimes(TROMSO, new Date("2026-06-21T12:00:00Z"));
  assert.equal(summer.polarDay, true);
  assert.equal(summer.sunrise, null);
  const winter = sunTimes(TROMSO, new Date("2026-12-21T12:00:00Z"));
  assert.equal(winter.polarNight, true);
  assert.equal(winter.sunset, null);
});

test("nextLightTransition predicts sunset today and sunrise after dark", () => {
  const beforeSunset = nextLightTransition(DELHI, new Date("2026-06-21T06:00:00Z"));
  assert.equal(beforeSunset.kind, "sunset");
  assert.match(beforeSunset.label, /^Sunset in \d+h/);

  const afterSunset = nextLightTransition(DELHI, new Date("2026-06-21T15:00:00Z"));
  assert.equal(afterSunset.kind, "sunrise");
  assert.ok(afterSunset.minutesUntil > 0 && afterSunset.minutesUntil < 12 * 60);

  const polar = nextLightTransition(TROMSO, new Date("2026-06-21T12:00:00Z"));
  assert.equal(polar.kind, "polar-day");
  assert.equal(polar.at, null);
});

test("callGuide says call now when both places are awake", () => {
  // 12:00 UTC = 13:00 London, 08:00 New York.
  const moment = new Date("2026-06-21T12:00:00Z");
  const guide = callGuide(LONDON, NEW_YORK.timezone, moment);
  assert.equal(guide.status, "now");
  assert.equal(guide.title, "Good time to call now");
  assert.equal(guide.short, "Good to call now");
  assert.equal(guide.tone, "good");
  assert.ok(guide.light.kind === "sunset" || guide.light.kind === "sunrise");
});

test("callGuide suggests the next overlapping window while one side sleeps", () => {
  // 02:00 UTC = 03:00 London, 22:00 previous day in New York.
  const moment = new Date("2026-06-21T02:00:00Z");
  const guide = callGuide(LONDON, NEW_YORK.timezone, moment);
  assert.ok(guide.status === "later" || guide.status === "soon");
  assert.ok(guide.overlap, "expected an upcoming overlap window");
  assert.equal(guide.overlap.start.toISOString(), "2026-06-21T12:00:00.000Z");
  assert.match(guide.short, /^Call /);
});

test("callGuide surfaces date-line clarity when it is already tomorrow for them", () => {
  // 20:00 UTC = 08:00 next day in Auckland, 13:00 same day in Los Angeles.
  const moment = new Date("2026-06-21T20:00:00Z");
  const guide = callGuide(AUCKLAND, LOS_ANGELES.timezone, moment);
  // Auckland is awake (08:00) but Los Angeles is 13:00, so both awake on different dates.
  assert.equal(guide.status, "now");
  assert.equal(guide.dayLabel, "Tomorrow for them");
  assert.match(guide.detail, /tomorrow there/i);
});
