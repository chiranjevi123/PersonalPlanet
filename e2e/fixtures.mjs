// Deterministic fixtures for third-party live feeds used in Playwright tests.

export const WEATHER_FIXTURE = {
  current: {
    temperature_2m: 22.4,
    weather_code: 1,
    relative_humidity_2m: 55,
    wind_speed_10m: 9.5,
    time: "2026-12-18T12:00",
  },
};

export const AIR_QUALITY_FIXTURE = {
  current: {
    pm2_5: 12.3,
    pm10: 24.5,
    us_aqi: 71,
    european_aqi: 42,
    time: "2026-12-18T12:00",
  },
};

export const USGS_FIXTURE = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      id: "test-quake-1",
      properties: {
        mag: 4.2,
        place: "Test Ridge",
        time: Date.UTC(2026, 11, 18, 8, 0),
        url: "https://earthquake.usgs.gov/earthquakes/eventpage/test-quake-1",
      },
      geometry: { type: "Point", coordinates: [77.2, 28.6, 10] },
    },
  ],
};

export const EONET_FIXTURE = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      id: "test-fire-1",
      properties: {
        title: "Test Wildfire",
        date: "2026-12-18T06:00:00Z",
        link: "https://eonet.gsfc.nasa.gov/api/v3/events/test-fire-1",
      },
      geometry: { type: "Point", coordinates: [78.0, 22.5] },
    },
  ],
};

export const EXTERNAL_FEED_HOSTS = [
  "api.open-meteo.com",
  "air-quality-api.open-meteo.com",
  "earthquake.usgs.gov",
  "eonet.gsfc.nasa.gov",
];

/** Intercept every known external feed so E2E never depends on the live internet. */
export async function stubExternalApis(page) {
  await page.route("https://api.open-meteo.com/**", (route) => route.fulfill({ json: WEATHER_FIXTURE }));
  await page.route("https://air-quality-api.open-meteo.com/**", async (route) => {
    const url = new URL(route.request().url());
    const count = (url.searchParams.get("latitude") || "").split(",").filter(Boolean).length || 1;
    const payload = Array.from({ length: count }, () => AIR_QUALITY_FIXTURE);
    await route.fulfill({ json: payload });
  });
  await page.route("https://earthquake.usgs.gov/**", (route) => route.fulfill({ json: USGS_FIXTURE }));
  await page.route("https://eonet.gsfc.nasa.gov/**", (route) => route.fulfill({ json: EONET_FIXTURE }));
}
