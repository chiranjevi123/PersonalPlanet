import assert from "node:assert/strict";
import test from "node:test";
import {
  haversineKm,
  nearestEvent,
  parseAirQuality,
  parseEarthquakes,
  parseWildfires,
  sphericalCentroid,
} from "./earth-pulse.js";

test("parseEarthquakes extracts magnitude, place, depth and time", () => {
  const events = parseEarthquakes({
    features: [{
      id: "us1",
      properties: { mag: 4.26, place: "10 km south of X", time: Date.UTC(2024, 0, 2, 3, 4) / 1, url: "https://example.test/q" },
      geometry: { type: "Point", coordinates: [77.2, 28.6, 12.5] },
    }, {
      id: "bad",
      properties: { mag: null },
      geometry: { type: "Point", coordinates: [0, 0] },
    }],
  });
  // The timestamp above is milliseconds since the epoch for the test fixture's
  // chosen instant; the parser only requires a finite, readable UTC label.
  assert.equal(events.length, 1);
  assert.equal(events[0].layer, "earthquakes");
  assert.equal(events[0].value, 4.26);
  assert.equal(events[0].latitude, 28.6);
  assert.equal(events[0].longitude, 77.2);
  assert.match(events[0].detail, /12\.5 km deep/);
  assert.match(events[0].observedAt, /UTC$/);
});

test("parseWildfires uses a spherical centroid for polygon-like geometry", () => {
  const events = parseWildfires({
    features: [{
      id: "fire-1",
      properties: { title: "Test Fire", date: "2024-07-01", description: "Active fire" },
      geometry: { type: "Polygon", coordinates: [[[0, 0], [2, 0], [2, 2], [0, 2]]] },
    }],
  });
  assert.equal(events.length, 1);
  assert.equal(events[0].layer, "wildfires");
  assert.ok(Math.abs(events[0].latitude - 1) < 0.15);
  assert.ok(Math.abs(events[0].longitude - 1) < 0.15);
  assert.deepEqual(sphericalCentroid([[10, 20]]), { latitude: 20, longitude: 10 });
});

test("parseAirQuality prefers EU AQI and includes particles", () => {
  const events = parseAirQuality(
    [{ current: { pm2_5: 12.34, pm10: 20, european_aqi: 42, us_aqi: 55, time: "2024-07-01T12:00" } }],
    [{ name: "New Delhi", latitude: 28.6, longitude: 77.2 }],
  );
  assert.equal(events.length, 1);
  assert.equal(events[0].value, 42);
  assert.match(events[0].detail, /EU AQI 42/);
  assert.match(events[0].detail, /PM2\.5 12\.3/);
});

test("nearestEvent uses haversine distance and respects the radius", () => {
  const city = { latitude: 28.6, longitude: 77.2 };
  const near = { latitude: 29.6, longitude: 77.2 };
  const far = { latitude: 0, longitude: 0 };
  assert.ok(haversineKm(city, near) > 100 && haversineKm(city, near) < 120);
  assert.equal(nearestEvent([far, near], city, 2500).event, near);
  assert.equal(nearestEvent([far], city, 2500), null);
});
