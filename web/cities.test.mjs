import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

import {
  CITIES,
  cityByKey,
  cityKey,
  findCity,
  photoUrl,
  searchCities,
} from "./cities.js";

const CENTROIDS = JSON.parse(
  readFileSync(new URL("./country-centroids.json", import.meta.url), "utf8")
);
const GALLERY_DIR = new URL("../assets/city_galleries/", import.meta.url);

test("catalogue contains at least 95 cities", () => {
  assert.ok(CITIES.length >= 95, `expected >= 95 cities, found ${CITIES.length}`);
});

test("city keys are unique", () => {
  const seen = new Set();
  for (const city of CITIES) {
    const key = cityKey(city);
    assert.ok(!seen.has(key), `duplicate city key: ${key}`);
    seen.add(key);
  }
  assert.equal(seen.size, CITIES.length);
});

test("city names and aliases are unique across the catalogue", () => {
  const byName = new Map();
  for (const city of CITIES) {
    const name = city.name.toLocaleLowerCase();
    assert.ok(!byName.has(name), `duplicate city name: ${city.name}`);
    byName.set(name, city);
  }

  const byAlias = new Map();
  for (const city of CITIES) {
    for (const alias of city.aliases) {
      const key = alias.toLocaleLowerCase();
      const nameOwner = byName.get(key);
      if (nameOwner && nameOwner !== city) {
        assert.fail(`alias "${alias}" on ${cityKey(city)} clashes with city ${cityKey(nameOwner)}`);
      }
      const aliasOwner = byAlias.get(key);
      if (aliasOwner && aliasOwner !== city) {
        assert.fail(`alias "${alias}" on ${cityKey(city)} clashes with ${cityKey(aliasOwner)}`);
      }
      byAlias.set(key, city);
    }
  }
});

test("every city has finite coordinates and non-empty fields", () => {
  for (const city of CITIES) {
    assert.ok(typeof city.name === "string" && city.name.trim().length > 0, `missing name for ${cityKey(city)}`);
    assert.ok(
      typeof city.country === "string" && city.country.trim().length > 0,
      `missing country for ${cityKey(city)}`
    );
    assert.ok(Number.isFinite(city.latitude), `non-finite latitude for ${cityKey(city)}`);
    assert.ok(Number.isFinite(city.longitude), `non-finite longitude for ${cityKey(city)}`);
    assert.ok(city.latitude >= -90 && city.latitude <= 90, `latitude out of range for ${cityKey(city)}`);
    assert.ok(city.longitude >= -180 && city.longitude <= 180, `longitude out of range for ${cityKey(city)}`);
    assert.ok(Array.isArray(city.aliases) && city.aliases.length > 0, `missing aliases for ${cityKey(city)}`);
    for (const alias of city.aliases) {
      assert.ok(typeof alias === "string" && alias.trim().length > 0, `empty alias for ${cityKey(city)}`);
    }
  }
});

test("every timezone is a valid IANA zone", () => {
  for (const city of CITIES) {
    assert.ok(typeof city.timezone === "string" && city.timezone.length > 0, `missing timezone for ${cityKey(city)}`);
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: city.timezone });
    } catch (error) {
      assert.fail(`invalid timezone "${city.timezone}" for ${cityKey(city)}: ${error.message}`);
    }
  }
});

test("every country has a valid centroid", () => {
  for (const city of CITIES) {
    const centroid = CENTROIDS[city.country];
    assert.ok(centroid, `missing country centroid for "${city.country}" (${cityKey(city)})`);
    assert.ok(Number.isFinite(centroid.latitude), `invalid centroid latitude for ${city.country}`);
    assert.ok(Number.isFinite(centroid.longitude), `invalid centroid longitude for ${city.country}`);
    assert.ok(centroid.latitude >= -90 && centroid.latitude <= 90, `centroid latitude out of range for ${city.country}`);
    assert.ok(
      centroid.longitude >= -180 && centroid.longitude <= 180,
      `centroid longitude out of range for ${city.country}`
    );
  }
});

test("declared photos exist on disk", () => {
  for (const city of CITIES) {
    if (!city.photo) continue;
    assert.ok(
      existsSync(new URL(city.photo, GALLERY_DIR)),
      `missing photo "${city.photo}" for ${cityKey(city)}`
    );
  }
});

test("findCity resolves names and aliases", () => {
  assert.equal(findCity("Bombay")?.name, "Mumbai");
  assert.equal(findCity("Poona")?.name, "Pune");
  assert.equal(findCity("  pune ")?.name, "Pune");
  assert.equal(findCity("Penang")?.name, "George Town");
  assert.equal(findCity("not-a-real-city"), null);
});

test("searchCities ranks prefix matches and respects the limit", () => {
  const results = searchCities("pun");
  assert.ok(results.length > 0);
  assert.equal(results[0].name, "Pune");

  const limited = searchCities("a", 3);
  assert.ok(limited.length <= 3);
  assert.equal(searchCities("", 2).length, 2);
});

test("cityByKey round-trips a newly added city", () => {
  const pune = findCity("Pune");
  assert.ok(pune);
  assert.equal(cityByKey(cityKey(pune)), pune);
  assert.equal(cityByKey("Pune|India"), pune);
  assert.equal(cityByKey("Nowhere|Narnia"), null);
});

test("photoUrl only returns paths for cities with photos", () => {
  assert.equal(photoUrl({ name: "Pune", country: "India" }), null);
  assert.equal(photoUrl(findCity("Paris")), "../assets/city_galleries/paris/eiffel-tower-paris.jpg");
});
