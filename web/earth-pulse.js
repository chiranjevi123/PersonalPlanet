// Earth Pulse data parsers and fetchers for Personal Planet.
//
// These mirror `earth_pulse.py`: USGS earthquakes, NASA EONET wildfires,
// and Open-Meteo/CAMS air quality at mapped cities. They are intentionally
// pure/testable; network calls live in the fetcher functions at the bottom.

export const PULSE_LAYERS = {
  earthquakes: {
    label: "Quakes",
    source: "USGS · M2.5+ past day",
    refreshSeconds: 60,
  },
  wildfires: {
    label: "Fires",
    source: "NASA EONET · open wildfire events",
    refreshSeconds: 15 * 60,
  },
  air_quality: {
    label: "Air Quality",
    source: "Open-Meteo / CAMS · model estimate",
    refreshSeconds: 30 * 60,
  },
};

function numberOrNull(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function parseEarthquakes(payload) {
  const events = [];
  for (const feature of payload?.features || []) {
    const properties = feature?.properties || {};
    const geometry = feature?.geometry || {};
    const coordinates = geometry?.coordinates || [];
    if (geometry?.type !== "Point" || coordinates.length < 2) continue;
    const longitude = numberOrNull(coordinates[0]);
    const latitude = numberOrNull(coordinates[1]);
    const magnitude = numberOrNull(properties.mag);
    if (longitude === null || latitude === null || magnitude === null) continue;

    const depth = coordinates.length > 2 ? numberOrNull(coordinates[2]) : null;
    const place = String(properties.place || "Unknown location");
    let detail = `M ${magnitude.toFixed(1)} · ${place}`;
    if (depth !== null) detail += ` · ${Number(depth.toFixed(1))} km deep`;

    let observedAt = "";
    if (properties.time != null) {
      const date = new Date(Number(properties.time));
      if (!Number.isNaN(date.getTime())) {
        observedAt = date.toISOString().slice(0, 16).replace("T", " ") + " UTC";
      }
    }

    events.push({
      id: String(feature.id || properties.code || events.length),
      layer: "earthquakes",
      title: place,
      latitude,
      longitude,
      detail,
      observedAt,
      source: "USGS",
      url: String(properties.url || ""),
      value: magnitude,
      unit: "M",
    });
  }
  return events;
}

function* coordinatePairs(value) {
  if (!Array.isArray(value)) return;
  if (value.length >= 2 && typeof value[0] === "number" && typeof value[1] === "number") {
    yield [value[0], value[1]];
    return;
  }
  for (const child of value) yield* coordinatePairs(child);
}

export function sphericalCentroid(coordinates) {
  const pairs = [...coordinatePairs(coordinates)];
  if (!pairs.length) return null;
  let x = 0;
  let y = 0;
  let z = 0;
  for (const [longitude, latitude] of pairs) {
    const lon = longitude * Math.PI / 180;
    const lat = latitude * Math.PI / 180;
    x += Math.cos(lat) * Math.cos(lon);
    y += Math.cos(lat) * Math.sin(lon);
    z += Math.sin(lat);
  }
  if (Math.hypot(x, y, z) < 1e-9) {
    const [longitude, latitude] = pairs[0];
    return { latitude, longitude };
  }
  return {
    latitude: Math.atan2(z, Math.hypot(x, y)) * 180 / Math.PI,
    longitude: Math.atan2(y, x) * 180 / Math.PI,
  };
}

export function parseWildfires(payload) {
  const events = [];
  for (const feature of payload?.features || []) {
    const properties = feature?.properties || {};
    const geometry = feature?.geometry || {};
    const center = sphericalCentroid(geometry?.coordinates);
    if (!center) continue;

    const title = String(
      properties.title
      || properties.eventTitle
      || feature.id
      || "Wildfire event",
    );
    const eventId = String(properties.id || feature.id || events.length);
    const date = String(properties.date || properties.datetime || properties.dateTime || "");
    const detail = String(properties.description || "NASA EONET curated active wildfire event");
    events.push({
      id: eventId,
      layer: "wildfires",
      title,
      latitude: center.latitude,
      longitude: center.longitude,
      detail,
      observedAt: date,
      source: "NASA EONET",
      url: String(properties.link || `https://eonet.gsfc.nasa.gov/api/v3/events/${eventId}`),
      value: null,
      unit: "",
    });
  }
  return events;
}

export function parseAirQuality(payload, cities = []) {
  const locations = Array.isArray(payload) ? payload : [payload];
  const events = [];
  locations.forEach((location, index) => {
    const city = cities[index];
    if (!city || !location) return;
    const current = location.current || {};
    const pm25 = numberOrNull(current.pm2_5);
    const pm10 = numberOrNull(current.pm10);
    const euAqi = numberOrNull(current.european_aqi);
    const usAqi = numberOrNull(current.us_aqi);
    const value = euAqi ?? usAqi;
    if (pm25 === null && pm10 === null && value === null) return;

    const pieces = [];
    if (value !== null) pieces.push(`${euAqi !== null ? "EU" : "US"} AQI ${Math.round(value)}`);
    if (pm25 !== null) pieces.push(`PM2.5 ${pm25.toFixed(1)} µg/m³`);
    if (pm10 !== null) pieces.push(`PM10 ${pm10.toFixed(1)} µg/m³`);

    events.push({
      id: `air:${city.name}`,
      layer: "air_quality",
      title: city.name,
      latitude: Number(city.latitude),
      longitude: Number(city.longitude),
      detail: pieces.join(" · "),
      observedAt: String(current.time || "model time unavailable"),
      source: "Open-Meteo / CAMS model",
      url: "https://open-meteo.com/en/docs/air-quality-api",
      value,
      unit: value !== null ? "AQI" : "µg/m³",
    });
  });
  return events;
}

const USGS_URL = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson";
const EONET_URL = "https://eonet.gsfc.nasa.gov/api/v3/events/geojson?category=wildfires&status=open&days=14&limit=300";
const AIR_QUALITY_URL = "https://air-quality-api.open-meteo.com/v1/air-quality";

async function getJson(url) {
  const response = await fetch(url, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  return response.json();
}

export async function fetchEarthquakes() {
  return parseEarthquakes(await getJson(USGS_URL));
}

export async function fetchWildfires() {
  return parseWildfires(await getJson(EONET_URL));
}

export async function fetchAirQuality(cities = []) {
  const params = new URLSearchParams({
    latitude: cities.map((city) => Number(city.latitude).toFixed(4)).join(","),
    longitude: cities.map((city) => Number(city.longitude).toFixed(4)).join(","),
    current: "pm2_5,pm10,us_aqi,european_aqi",
    timezone: "auto",
    forecast_days: "1",
  });
  return parseAirQuality(await getJson(`${AIR_QUALITY_URL}?${params}`), cities);
}

export const PULSE_FETCHERS = {
  earthquakes: fetchEarthquakes,
  wildfires: fetchWildfires,
  air_quality: fetchAirQuality,
};

export function haversineKm(a, b) {
  const toRad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * toRad;
  const dLon = (b.longitude - a.longitude) * toRad;
  const lat1 = a.latitude * toRad;
  const lat2 = b.latitude * toRad;
  const value = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

export function nearestEvent(events, city, maxKm = 2500) {
  if (!city || !events?.length) return null;
  let nearest = null;
  let nearestDistance = Infinity;
  for (const event of events) {
    const distance = haversineKm(city, event);
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearest = event;
    }
  }
  return nearest && nearestDistance <= maxKm ? { event: nearest, distanceKm: nearestDistance } : null;
}
