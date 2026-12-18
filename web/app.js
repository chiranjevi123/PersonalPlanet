// @ts-nocheck - DOM-heavy UI module; verified by ESLint and Playwright E2E.
import * as THREE from "./vendor/three.module.js";
import { CITIES, cityByKey, cityKey, findCity, nearestCity, photoUrl, searchCities } from "./cities.js";
import {
  callGuide,
  daypartForCity,
  formatDateLine,
  formatOffsetDifference,
  formatTimeInTimezone,
  localHour,
  relativeDayLabel,
  relativeDayShort,
  solarSubpoint,
  sunTimes,
  timezoneAbbreviation,
} from "./timeutils.js";
import { loadCountryBoundaries } from "./borders.js";
import { AIRPORTS, MISSIONS, ROUTES } from "./world-data.js";
import { PULSE_FETCHERS, PULSE_LAYERS, nearestEvent } from "./earth-pulse.js";
import {
  ACTIVE_SHARED_KEY,
  buildSharedInviteUrl,
  loadSharedRegistry,
  parseSharedInvite,
  parseSharedInviteFromHash,
  removeSharedEntry,
  saveSharedRegistry,
  sharedApi,
  sharedMemberCityLabel,
  formatRelativeTime,
  upsertSharedEntry,
} from "./shared-globes.js";
import { HandController } from "./hand.js";
import {
  coastPitchSpeed,
  coastYawSpeed,
  nextOneHandSummon,
  nextTwoHandSummon,
  swipeVelocity,
} from "./gesture-engine.js";

// DOM ids are looked up dynamically across the UI; callers use the matching element type.
/** @type {(id: string) => any} */
const $ = (id) => document.getElementById(id);
const PEOPLE_STORAGE_KEY = "personal-planet-people-v2";
const HAND_TUTORIAL_STORAGE_KEY = "personal-planet-hand-tutorial-v1";
const LEARNED_STORAGE_KEY = "personal-planet-learned-gestures-v1";
const HOME_CONFIRMED_KEY = "personal-planet-home-confirmed-v1";
const PRESENTATION_STORAGE_KEY = "personal-planet-presentation-v1";
const LAYERS_STORAGE_KEY = "personal-planet-layers-v1";

const userTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const HOME_CITY = CITIES.find((city) => city.timezone === userTimezone) || null;
const DEMO_CITY = cityByKey(cityKey(findCity("New Delhi")));
const DEMO_PERSON = {
  id: "demo-mom",
  name: "Mom",
  relationship: "Family",
  cityKey: cityKey(DEMO_CITY),
  traveling: false,
  travelCityKey: null,
  hidden: false,
  archived: false,
  linked: false,
  demo: true,
};

let people = loadPeople();
let presentationMode = localStorage.getItem(PRESENTATION_STORAGE_KEY) === "1";
let layers = loadLayers();
let selected = { type: people.length ? "person" : "demo", personId: people.find((p) => !p.archived && !p.hidden)?.id || DEMO_PERSON.id, cityKeyValue: null };
let circleFilter = "All";
let weatherCache = new Map();
let toastTimer = 0;

function loadPeople() {
  try {
    const raw = JSON.parse(localStorage.getItem(PEOPLE_STORAGE_KEY) || "[]");
    if (!Array.isArray(raw)) return [];
    return raw.filter((person) => person && cityByKey(person.cityKey));
  } catch {
    return [];
  }
}

function savePeople() {
  localStorage.setItem(PEOPLE_STORAGE_KEY, JSON.stringify(people));
}

function loadLayers() {
  const defaults = { borders: true, cities: true, routes: true, clouds: true, stars: true, pulse: false };
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(LAYERS_STORAGE_KEY) || "{}") };
  } catch {
    return defaults;
  }
}

function saveLayers() {
  localStorage.setItem(LAYERS_STORAGE_KEY, JSON.stringify(layers));
}

function toast(message, duration = 3200) {
  const el = $("toast");
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, duration);
}

function uid() {
  return globalThis.crypto?.randomUUID?.() || `person-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function personById(id) {
  if (id === DEMO_PERSON.id) return DEMO_PERSON;
  return people.find((person) => person.id === id) || null;
}

function effectiveCity(person) {
  if (!person) return null;
  if (person.traveling && person.travelCityKey) return cityByKey(person.travelCityKey);
  return cityByKey(person.cityKey);
}

function homeCity(person) {
  return cityByKey(person?.cityKey);
}

function selectedPerson() {
  return selected.type === "city" ? null : personById(selected.personId);
}

function selectedCity() {
  if (selected.type === "city") return cityByKey(selected.cityKeyValue);
  return effectiveCity(selectedPerson());
}

function initialsFor(name) {
  const clean = String(name || "?").trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

function displayName(person) {
  if (!person) return "City";
  return presentationMode && !person.demo ? initialsFor(person.name) : person.name;
}

function openSelectionSheet() {
  $("selectionSheet").hidden = false;
  $("selectionLauncher").setAttribute("aria-expanded", "true");
}

function closeSelectionSheet() {
  $("selectionSheet").hidden = true;
  $("selectionLauncher").setAttribute("aria-expanded", "false");
}

function toggleSelectionSheet() {
  if ($("selectionSheet").hidden) openSelectionSheet();
  else closeSelectionSheet();
}

function setSelectedPerson(person) {
  selected = { type: person.demo ? "demo" : "person", personId: person.id, cityKeyValue: null };
  renderSelection();
  rebuildMarkers();
  openSelectionSheet();
}

function setSelectedCity(city) {
  selected = { type: "city", personId: null, cityKeyValue: cityKey(city) };
  renderSelection();
  rebuildMarkers();
  openSelectionSheet();
}

// ---------- Weather (optional context; the globe remains useful offline) ----------
function weatherDescription(code) {
  if (code == null) return "Conditions unavailable";
  if (code === 0) return "Clear";
  if (code <= 2) return "Mostly clear";
  if (code === 3) return "Overcast";
  if (code === 45 || code === 48) return "Fog";
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return "Rain";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "Snow";
  if (code >= 95) return "Thunderstorm";
  return "Cloudy";
}

async function fetchWeather(city) {
  const key = cityKey(city);
  const cached = weatherCache.get(key);
  if (cached && Date.now() - cached.time < 15 * 60 * 1000) return cached.value;
  const params = new URLSearchParams({
    latitude: String(city.latitude),
    longitude: String(city.longitude),
    current: "temperature_2m,weather_code,relative_humidity_2m,wind_speed_10m",
    timezone: "auto",
    forecast_days: "1",
  });
  const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`);
  if (!response.ok) throw new Error("Weather unavailable");
  const payload = await response.json();
  const current = payload.current || {};
  const value = {
    temperature: current.temperature_2m,
    code: current.weather_code,
    humidity: current.relative_humidity_2m,
    wind: current.wind_speed_10m,
  };
  weatherCache.set(key, { time: Date.now(), value });
  return value;
}

async function updateWeatherForSelection(city) {
  const meta = $("selectionMeta");
  if (!city || meta.dataset.cityKey === cityKey(city)) return;
  meta.dataset.cityKey = cityKey(city);
  meta.textContent = `${daypartForCity(city)} · checking weather…`;
  try {
    const weather = await fetchWeather(city);
    if (selectedCity() !== city) return;
    const temp = typeof weather.temperature === "number" ? `${Math.round(weather.temperature)}°C` : "--°C";
    const humidity = weather.humidity != null ? ` · humidity ${weather.humidity}%` : "";
    meta.textContent = `${daypartForCity(city)} · ${temp} · ${weatherDescription(weather.code)}${humidity}`;
  } catch {
    if (selectedCity() === city) meta.textContent = `${daypartForCity(city)} · weather offline right now`;
  }
}

// ---------- Three.js globe ----------
const container = $("globeContainer");
const stage = $("stage");
const scene = new THREE.Scene();
// Orthographic projection matches the clean, non-distorted look of the
// original Python renderer and avoids the stretched edges of a close
// perspective camera when the globe fills the screen.
let globeViewSize = 2.46;
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 20);
camera.position.set(0, 0, 5);
camera.lookAt(0, 0, 0);

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
container.append(renderer.domElement);

const earthGroup = new THREE.Group();
scene.add(earthGroup);

const textureLoader = new THREE.TextureLoader();
const earthTexture = textureLoader.load("./assets/earth_4096.jpg");
earthTexture.colorSpace = THREE.SRGBColorSpace;
earthTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();
earthTexture.minFilter = THREE.LinearMipmapLinearFilter;
earthTexture.generateMipmaps = true;

const cloudTexture = textureLoader.load("./assets/earth_clouds_2048.png");
cloudTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();
cloudTexture.minFilter = THREE.LinearMipmapLinearFilter;
cloudTexture.generateMipmaps = true;
cloudTexture.wrapS = THREE.RepeatWrapping;

const earthMaterial = new THREE.ShaderMaterial({
  uniforms: {
    uEarth: { value: earthTexture },
    uClouds: { value: cloudTexture },
    uSunLocal: { value: new THREE.Vector3(1, 0, 0) },
    uCloudOffset: { value: 0 },
    uCloudOpacity: { value: 1 },
  },
  vertexShader: `
    varying vec2 vUv;
    varying vec3 vLocalNormal;
    varying vec3 vViewNormal;
    void main() {
      vUv = uv;
      vLocalNormal = normalize(normal);
      vViewNormal = normalize(normalMatrix * normal);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D uEarth;
    uniform sampler2D uClouds;
    uniform vec3 uSunLocal;
    uniform float uCloudOffset;
    uniform float uCloudOpacity;
    varying vec2 vUv;
    varying vec3 vLocalNormal;
    varying vec3 vViewNormal;
    void main() {
      vec3 base = texture2D(uEarth, vUv).rgb;
      float daylight = clamp(dot(normalize(vLocalNormal), normalize(uSunLocal)), 0.0, 1.0);
      float shade = 0.19 + 0.90 * pow(daylight, 0.82);
      vec3 color = base * shade;

      float cloud = texture2D(uClouds, vec2(fract(vUv.x + uCloudOffset), vUv.y)).r;
      color *= 1.0 - cloud * 0.10 * daylight;
      float cloudOpacity = cloud * uCloudOpacity * 0.40 * (0.16 + 0.84 * daylight);
      vec3 cloudColor = vec3(0.94, 0.97, 1.0) * (0.22 + 0.88 * daylight);
      color = mix(color, cloudColor, clamp(cloudOpacity, 0.0, 1.0));

      float rim = pow(1.0 - clamp(normalize(vViewNormal).z, 0.0, 1.0), 3.0);
      color += vec3(0.16, 0.42, 0.72) * rim * 0.16 * (0.35 + 0.65 * daylight);

      gl_FragColor = vec4(color, 1.0);
      #include <colorspace_fragment>
    }
  `,
});
const earthMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 80), earthMaterial);
earthGroup.add(earthMesh);

const bordersGroup = new THREE.Group();
const curatedGroup = new THREE.Group();
const routesGroup = new THREE.Group();
const pulseGroup = new THREE.Group();
const sharedGroup = new THREE.Group();
earthGroup.add(bordersGroup, curatedGroup, routesGroup, pulseGroup, sharedGroup);
let sharedMeshes = [];
const pulseRing = new THREE.Mesh(
  new THREE.TorusGeometry(0.045, 0.004, 10, 40),
  new THREE.MeshBasicMaterial({ color: 0xfbbf24 })
);
pulseRing.visible = false;
earthGroup.add(pulseRing);
let curatedMeshes = [];
let routePaths = [];
let selectionRing = null;

const atmosphere = new THREE.Mesh(
  new THREE.SphereGeometry(1.075, 64, 48),
  new THREE.ShaderMaterial({
    vertexShader: `
      varying vec3 vNormal;
      void main() {
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vNormal;
      void main() {
        float intensity = pow(clamp(0.72 - dot(vNormal, vec3(0.0, 0.0, 1.0)), 0.0, 1.0), 4.0);
        gl_FragColor = vec4(0.24, 0.54, 1.0, 1.0) * intensity * 0.65;
      }
    `,
    blending: THREE.AdditiveBlending,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
  })
);
scene.add(atmosphere);

function makeStars() {
  // Background plane behind the globe (camera is an orthographic camera at
  // z=5 with far plane 20). The previous spherical shell sat at radius
  // 24-44, i.e. entirely beyond the far plane, and its world-space point
  // size was sub-pixel — so the Stars layer could never become visible.
  const count = 1900;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);
  const palette = [
    new THREE.Color(0xffffff),
    new THREE.Color(0xbfe3ff),
    new THREE.Color(0xdbeafe),
    new THREE.Color(0xffe9c4),
  ];

  for (let i = 0; i < count; i += 1) {
    positions[i * 3] = (Math.random() * 2 - 1) * 7.5;
    positions[i * 3 + 1] = (Math.random() * 2 - 1) * 4.8;
    positions[i * 3 + 2] = -6 - Math.random() * 3;

    const color = palette[Math.floor(Math.random() * palette.length)];
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;

    // Mostly small stars, a few brighter/larger ones.
    const roll = Math.random();
    sizes[i] = roll > 0.96 ? 4.2 + Math.random() * 2.0 : 1.8 + Math.random() * 1.8;
    phases[i] = Math.random() * Math.PI * 2;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: renderer.getPixelRatio() },
    },
    vertexShader: `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aPhase;
      uniform float uPixelRatio;
      varying vec3 vColor;
      varying float vPhase;
      void main() {
        vColor = aColor;
        vPhase = aPhase;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uPixelRatio;
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec3 vColor;
      varying float vPhase;
      void main() {
        vec2 centered = gl_PointCoord - vec2(0.5);
        float distanceToCenter = length(centered);
        float disc = smoothstep(0.5, 0.12, distanceToCenter);
        float twinkle = 0.82 + 0.18 * sin(uTime * 1.6 + vPhase);
        gl_FragColor = vec4(vColor, disc * twinkle);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
  });

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  return points;
}
const stars = makeStars();
scene.add(stars);

function updateGlobeFrustum() {
  const rect = container.getBoundingClientRect();
  const width = Math.max(320, rect.width);
  const height = Math.max(320, rect.height);
  const aspect = width / height;
  // On portrait screens, height alone would crop the sphere horizontally.
  // Expand the vertical frustum just enough that the full globe fits width too.
  const halfHeight = Math.max(globeViewSize / 2, 1.24 / aspect);
  const halfWidth = halfHeight * aspect;
  camera.left = -halfWidth;
  camera.right = halfWidth;
  camera.top = halfHeight;
  camera.bottom = -halfHeight;
  camera.updateProjectionMatrix();
}

function setGlobeViewSize(value) {
  globeViewSize = THREE.MathUtils.clamp(value, 2.14, 5.4);
  updateGlobeFrustum();
}

function zoomGlobeBy(factor) {
  if (!Number.isFinite(factor) || factor <= 0) return;
  setGlobeViewSize(globeViewSize / factor);
}

function resizeGlobe() {
  const rect = container.getBoundingClientRect();
  const width = Math.max(320, rect.width);
  const height = Math.max(320, rect.height);
  renderer.setSize(width, height, false);
  updateGlobeFrustum();
}
new ResizeObserver(resizeGlobe).observe(container);
resizeGlobe();

function geoVector(city, radius = 1) {
  const lat = THREE.MathUtils.degToRad(city.latitude);
  const lon = THREE.MathUtils.degToRad(city.longitude);
  return new THREE.Vector3(
    radius * Math.cos(lat) * Math.cos(lon),
    radius * Math.sin(lat),
    -radius * Math.cos(lat) * Math.sin(lon)
  );
}

function vectorToLatLon(vector) {
  const normalized = vector.clone().normalize();
  return {
    latitude: THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(normalized.y, -1, 1))),
    longitude: THREE.MathUtils.radToDeg(Math.atan2(-normalized.z, normalized.x)),
  };
}

async function buildBorders() {
  try {
    const rings = await loadCountryBoundaries();
    const positions = [];
    for (const ring of rings) {
      for (let i = 0; i < ring.length - 1; i += 1) {
        const [lat0, lon0] = ring[i];
        const [lat1, lon1] = ring[i + 1];
        if (Math.abs(lon1 - lon0) > 180) continue;
        const a = geoVector({ latitude: lat0, longitude: lon0 }, 1.006);
        const b = geoVector({ latitude: lat1, longitude: lon1 }, 1.006);
        positions.push(a.x, a.y, a.z, b.x, b.y, b.z);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    const lines = new THREE.LineSegments(
      geometry,
      new THREE.LineBasicMaterial({ color: 0xa8c6dd, transparent: true, opacity: 0.42 })
    );
    bordersGroup.add(lines);
    applyLayers();
  } catch (error) {
    console.warn("Country borders unavailable", error);
  }
}

function buildCuratedMarkers() {
  curatedMeshes = [];
  for (const city of CITIES.filter((candidate) => candidate.photo)) {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.009, 14, 10),
      new THREE.MeshBasicMaterial({ color: 0xd8ecff, transparent: true, opacity: 0.9 })
    );
    mesh.position.copy(geoVector(city, 1.008));
    mesh.userData = { kind: "city", cityKeyValue: cityKey(city) };
    curatedGroup.add(mesh);
    curatedMeshes.push(mesh);
  }

  selectionRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.04, 0.0035, 10, 40),
    new THREE.MeshBasicMaterial({ color: 0xfbbf24 })
  );
  selectionRing.visible = false;
  earthGroup.add(selectionRing);
}

function greatCirclePoints(origin, destination, count = 72) {
  const start = geoVector(origin, 1).normalize();
  const end = geoVector(destination, 1).normalize();
  const angle = Math.acos(THREE.MathUtils.clamp(start.dot(end), -1, 1));
  const points = [];
  for (let i = 0; i < count; i += 1) {
    const t = i / (count - 1);
    let point;
    if (angle < 1e-5) {
      point = start.clone().lerp(end, t);
    } else {
      const a = Math.sin((1 - t) * angle) / Math.sin(angle);
      const b = Math.sin(t * angle) / Math.sin(angle);
      point = start.clone().multiplyScalar(a).add(end.clone().multiplyScalar(b));
    }
    point.normalize().multiplyScalar(1 + 0.035 * Math.sin(Math.PI * t));
    points.push(point);
  }
  return points;
}

function buildRoutes() {
  routePaths = [];
  ROUTES.forEach((route, index) => {
    const origin = AIRPORTS[route.origin];
    const destination = AIRPORTS[route.destination];
    if (!origin || !destination) return;
    const points = greatCirclePoints(origin, destination);
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    const line = new THREE.Line(
      geometry,
      new THREE.LineBasicMaterial({ color: 0xf2b84b, transparent: true, opacity: 0.78 })
    );
    routesGroup.add(line);

    const marker = new THREE.Mesh(
      new THREE.SphereGeometry(0.016, 14, 10),
      new THREE.MeshBasicMaterial({ color: 0xffe29a })
    );
    marker.position.copy(points[0]);
    routesGroup.add(marker);
    routePaths.push({ points, marker, line, routeKey: `${route.origin}-${route.destination}`, offset: index / Math.max(1, ROUTES.length) });
  });
}

function applyLayers() {
  bordersGroup.visible = Boolean(layers.borders);
  curatedGroup.visible = Boolean(layers.cities);
  routesGroup.visible = Boolean(layers.routes);
  stars.visible = Boolean(layers.stars);
  earthMaterial.uniforms.uCloudOpacity.value = layers.clouds ? 1 : 0;
  pulseGroup.visible = Boolean(layers.pulse);
  if (!layers.pulse) {
    closePulseEvent();
    setPulseStatus("Earth Pulse is off. Turn it on to load live public data.");
  }
  const ids = {
    borders: "layerBorders",
    cities: "layerCities",
    routes: "layerRoutes",
    clouds: "layerClouds",
    stars: "layerStars",
    pulse: "layerPulse",
  };
  for (const [key, id] of Object.entries(ids)) {
    const input = $(id);
    if (input) input.checked = Boolean(layers[key]);
  }
  saveLayers();
}

// ---------- Earth Pulse ----------
let pulseLayer = "earthquakes";
let pulseEvents = [];
let pulseEventsByLayer = {};
let pulseUpdatedAt = {};
let pulseLoadingLayer = null;
let selectedPulseEvent = null;
let pulseMesh = null;
const pulseMarkerGeometry = new THREE.SphereGeometry(1, 12, 8);
const pulseMarkerMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.95 });

function setPulseStatus(message) {
  const el = $("pulseStatus");
  if (el) el.textContent = message;
}

function updatePulseTabs() {
  const buttons = [...document.querySelectorAll("[data-pulse-layer]")];
  buttons.forEach((button) => {
    const active = button.dataset.pulseLayer === pulseLayer;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", String(active));
    button.tabIndex = active ? 0 : -1;
  });
}

function pulseEventColor(event) {
  if (event.layer === "earthquakes") {
    const mag = event.value || 0;
    return new THREE.Color(mag >= 5 ? 0xff5a4e : mag >= 4 ? 0xff8a3d : 0xffb84d);
  }
  if (event.layer === "wildfires") return new THREE.Color(0xff4d2e);
  const value = event.value;
  if (value === null || value === undefined) return new THREE.Color(0x9ca3af);
  if (value <= 50) return new THREE.Color(0x4ade80);
  if (value <= 100) return new THREE.Color(0xfacc15);
  if (value <= 150) return new THREE.Color(0xfb923c);
  return new THREE.Color(0xef4444);
}

function pulseMarkerRadius(event) {
  if (event.layer === "earthquakes") {
    return THREE.MathUtils.clamp(0.011 + (event.value || 0) * 0.0028, 0.014, 0.03);
  }
  return event.layer === "wildfires" ? 0.018 : 0.016;
}

function rebuildPulseMarkers() {
  if (pulseMesh) {
    pulseGroup.remove(pulseMesh);
    pulseMesh.dispose();
    pulseMesh = null;
  }
  if (!pulseEvents.length) {
    updatePulseRing();
    return;
  }

  pulseMesh = new THREE.InstancedMesh(pulseMarkerGeometry, pulseMarkerMaterial, pulseEvents.length);
  const dummy = new THREE.Object3D();
  pulseEvents.forEach((event, index) => {
    const direction = geoVector(event, 1.02).normalize();
    dummy.position.copy(direction.clone().multiplyScalar(1.02));
    dummy.quaternion.identity();
    dummy.scale.setScalar(pulseMarkerRadius(event));
    dummy.updateMatrix();
    pulseMesh.setMatrixAt(index, dummy.matrix);
    pulseMesh.setColorAt(index, pulseEventColor(event));
  });
  pulseMesh.instanceMatrix.needsUpdate = true;
  if (pulseMesh.instanceColor) pulseMesh.instanceColor.needsUpdate = true;
  pulseMesh.userData.kind = "pulse";
  pulseGroup.add(pulseMesh);
  updatePulseRing();
}

function updatePulseRing() {
  if (!selectedPulseEvent) {
    pulseRing.visible = false;
    return;
  }
  const direction = geoVector(selectedPulseEvent, 1).normalize();
  pulseRing.visible = true;
  pulseRing.position.copy(direction.clone().multiplyScalar(1.025));
  pulseRing.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), direction);
}

async function loadPulseLayer(layer = pulseLayer, force = false) {
  if (!PULSE_LAYERS[layer]) layer = "earthquakes";
  pulseLayer = layer;
  updatePulseTabs();
  if (!layers.pulse) return;

  const cached = pulseEventsByLayer[layer];
  const updatedAt = pulseUpdatedAt[layer] || 0;
  const refreshMs = PULSE_LAYERS[layer].refreshSeconds * 1000;
  if (!force && cached && Date.now() - updatedAt < refreshMs) {
    pulseEvents = cached;
    selectedPulseEvent = null;
    rebuildPulseMarkers();
    setPulseStatus(`${cached.length} records · updated ${new Date(updatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · ${PULSE_LAYERS[layer].source}`);
    updatePulseContext(selectedCity());
    return;
  }
  if (pulseLoadingLayer === layer) return;

  pulseLoadingLayer = layer;
  setPulseStatus(`Fetching ${PULSE_LAYERS[layer].label.toLowerCase()}…`);
  try {
    const events = await PULSE_FETCHERS[layer](CITIES);
    pulseEventsByLayer[layer] = events;
    pulseUpdatedAt[layer] = Date.now();
    if (pulseLayer === layer) {
      pulseEvents = events;
      selectedPulseEvent = null;
      closePulseEvent(false);
      rebuildPulseMarkers();
      setPulseStatus(`${events.length} records · updated ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · ${PULSE_LAYERS[layer].source}`);
      updatePulseContext(selectedCity());
    }
  } catch {
    const previous = pulseEventsByLayer[layer] || [];
    if (pulseLayer === layer) {
      pulseEvents = previous;
      rebuildPulseMarkers();
      setPulseStatus(previous.length
        ? `${PULSE_LAYERS[layer].label} refresh failed — showing ${previous.length} previous records · ${PULSE_LAYERS[layer].source}`
        : `${PULSE_LAYERS[layer].label} unavailable right now · ${PULSE_LAYERS[layer].source}`);
      updatePulseContext(selectedCity());
    }
  } finally {
    if (pulseLoadingLayer === layer) pulseLoadingLayer = null;
  }
}

function updatePulseContext(city) {
  const el = $("pulseContext");
  if (!el) return;
  if (!layers.pulse || !city || !pulseEvents.length) {
    el.hidden = true;
    el.textContent = "";
    return;
  }
  const nearest = nearestEvent(pulseEvents, city, 2500);
  if (!nearest) {
    el.hidden = true;
    el.textContent = "";
    return;
  }
  const label = PULSE_LAYERS[pulseLayer].label;
  const singular = label === "Quakes" ? "Nearest quake" : label === "Fires" ? "Nearest fire" : "Air quality nearby";
  el.textContent = `${singular}: ${nearest.event.title} · ${Math.round(nearest.distanceKm)} km away`;
  el.hidden = false;
}

function openPulseEvent(event) {
  selectedPulseEvent = event;
  updatePulseRing();
  $("pulseEyebrow").textContent = `${event.source} · ${PULSE_LAYERS[event.layer].source}`;
  $("pulseTitle").textContent = event.title;
  $("pulseDetail").textContent = event.detail;
  $("pulseMeta").textContent = [event.observedAt, event.value !== null && event.value !== undefined ? `${event.value} ${event.unit}` : ""].filter(Boolean).join(" · ");
  const link = $("pulseLink");
  if (event.url) {
    link.href = event.url;
    link.style.display = "";
  } else {
    link.style.display = "none";
  }
  $("pulseCard").hidden = false;
  closeSelectionSheet();
}

function closePulseEvent(clearSelection = true) {
  $("pulseCard").hidden = true;
  if (clearSelection) selectedPulseEvent = null;
  updatePulseRing();
}

// ---------- Guided missions ----------
let missionIndex = 0;
let missionStopIndex = 0;
let missionActive = false;
let missionCompleted = false;
let missionStopped = false;
let missionMinimized = false;

function currentMission() {
  return MISSIONS[missionIndex];
}

function currentMissionStop() {
  return currentMission()?.stops[missionStopIndex] || null;
}

function applyMissionHighlight() {
  const stop = missionActive ? currentMissionStop() : null;
  const activeKey = stop?.route ? stop.route.join("-") : null;
  for (const path of routePaths) {
    const highlighted = activeKey && path.routeKey === activeKey;
    path.line.material.color.set(highlighted ? 0x7dd3fc : 0xf2b84b);
    path.line.material.opacity = highlighted ? 1 : 0.78;
    path.marker.material.color.set(highlighted ? 0xbae6fd : 0xffe29a);
  }
}

function renderMissionCard() {
  const card = $("missionCard");
  const restore = $("missionRestoreBtn");
  const showable = (missionActive || missionCompleted) && !missionStopped;
  if (!showable || missionMinimized) {
    card.hidden = true;
    if (restore) {
      restore.hidden = !(showable && missionMinimized);
      if (showable && missionMinimized) {
        restore.textContent = missionCompleted
          ? "Tour complete · Reopen"
          : `Resume mission · ${currentMission().title}`;
      }
    }
    return;
  }
  card.hidden = false;
  if (restore) restore.hidden = true;
  const mission = currentMission();
  const stop = currentMissionStop();
  $("missionEyebrow").textContent = missionCompleted
    ? "Mission complete"
    : `Mission ${missionIndex + 1}/${MISSIONS.length} · Stop ${missionStopIndex + 1}/${mission.stops.length}`;
  $("missionTitle").textContent = mission.title;
  $("missionText").textContent = missionCompleted
    ? "Tour complete. Press Explore for the next tour, or choose a mission again later."
    : `${stop.city}: ${stop.narration}`;
  $("missionDots").innerHTML = mission.stops.map((_, index) => `
    <span class="${missionCompleted || index < missionStopIndex ? "done" : index === missionStopIndex && missionActive ? "current" : ""}"></span>
  `).join("");
  $("missionPrevBtn").disabled = !missionActive || missionStopIndex === 0;
  $("missionNextBtn").textContent = missionActive
    ? (missionStopIndex + 1 >= mission.stops.length ? "Finish" : "Next stop")
    : "Start next tour";
  const endButton = $("missionEndBtn");
  endButton.style.visibility = "visible";
  endButton.textContent = missionCompleted ? "Close" : "End";
}

function visitMissionStop() {
  const stop = currentMissionStop();
  const city = stop ? findCity(stop.city) : null;
  if (!city) return;
  missionMinimized = false;
  setSelectedCity(city);
  flyToCity(city);
  applyMissionHighlight();
  renderMissionCard();
}

function startMission(index) {
  if (!MISSIONS[index]) return;
  missionIndex = index;
  missionStopIndex = 0;
  missionActive = true;
  missionCompleted = false;
  missionStopped = false;
  missionMinimized = false;
  visitMissionStop();
}

function nextMissionStop() {
  if (!missionActive) return false;
  if (missionStopIndex + 1 >= currentMission().stops.length) {
    missionActive = false;
    missionCompleted = true;
    missionMinimized = false;
    applyMissionHighlight();
    renderMissionCard();
    return false;
  }
  missionStopIndex += 1;
  visitMissionStop();
  return true;
}

function activateMission() {
  if (missionMinimized) {
    restoreMission();
    return true;
  }
  if (missionActive) return nextMissionStop();
  const nextIndex = (missionCompleted || missionStopped || missionActive)
    ? (missionIndex + 1) % MISSIONS.length
    : missionIndex;
  startMission(nextIndex);
  return true;
}

function stopMission() {
  // End / Close always fully dismisses the mission card, including the
  // completed state (which previously left the card stuck on screen).
  if (!missionActive && !missionCompleted) {
    missionMinimized = false;
    renderMissionCard();
    return;
  }
  missionActive = false;
  missionCompleted = false;
  missionStopped = true;
  missionMinimized = false;
  applyMissionHighlight();
  renderMissionCard();
}

function minimizeMission() {
  if (!missionActive && !missionCompleted) return;
  missionMinimized = true;
  renderMissionCard();
}

function restoreMission() {
  missionMinimized = false;
  renderMissionCard();
}

// ---------- Backend-backed shared globes ----------
let sharedRegistry = loadSharedRegistry();
let activeSharedGlobeId = localStorage.getItem(ACTIVE_SHARED_KEY) || null;
let sharedGlobeData = null;
let sharedMembers = [];
let pendingSharedInvite = parseSharedInviteFromHash(window.location.hash);
let highlightedSharedMemberId = null;
let sharedSnapshot = new Map();
let recentlyChangedMembers = new Map();
let sharedActivityMessages = [];
const SHARED_POLL_MS = 15000;

function sharedEntry(globeId) {
  return sharedRegistry.find((entry) => entry.globeId === globeId) || null;
}

function persistSharedRegistry() {
  saveSharedRegistry(sharedRegistry);
}

function setSharedStatus(message) {
  $("sharedStatus").textContent = message;
}

function rebuildSharedMarkers() {
  sharedGroup.traverse((child) => {
    child.geometry?.dispose?.();
    if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose?.());
    else child.material?.dispose?.();
  });
  sharedGroup.clear();
  sharedMeshes = [];
  if (!activeSharedGlobeId) return;

  const entry = sharedEntry(activeSharedGlobeId);
  for (const member of sharedMembers) {
    if (member.latitude === null || member.latitude === undefined) continue;
    const isOwn = entry?.memberId && member.id === entry.memberId;
    const changedAt = recentlyChangedMembers.get(member.id) || 0;
    const isRecent = changedAt && Date.now() - changedAt < 20000;
    const baseColor = isOwn ? 0xfbbf24 : 0xa78bfa;
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(isRecent ? 0.026 : 0.02, 18, 12),
      new THREE.MeshBasicMaterial({ color: isRecent ? 0x86efac : baseColor })
    );
    mesh.position.copy(geoVector(member, 1.024));
    mesh.userData = { kind: "shared", memberId: member.id };
    sharedGroup.add(mesh);
    sharedMeshes.push(mesh);

    const halo = new THREE.Mesh(
      new THREE.SphereGeometry(0.034, 18, 12),
      new THREE.MeshBasicMaterial({ color: isOwn ? 0xfbbf24 : 0xa78bfa, transparent: true, opacity: 0.2 })
    );
    halo.position.copy(mesh.position);
    sharedGroup.add(halo);
  }
}

function renderSharedLists() {
  const list = $("sharedGlobeList");
  if (!sharedRegistry.length) {
    list.innerHTML = `<div class="empty-people">No shared globes yet. Create one above or join with an invite link.</div>`;
  } else {
    list.innerHTML = sharedRegistry.map((entry) => `
      <div class="shared-row ${entry.globeId === activeSharedGlobeId ? "highlighted" : ""}">
        <div class="shared-row-main">
          <strong>${escapeHtml(entry.name || "Shared globe")}</strong>
          <small>${entry.role === "owner" ? "Owner" : "Member"}${entry.globeId === activeSharedGlobeId && sharedGlobeData ? ` · ${sharedGlobeData.members.length} members on globe` : ""}</small>
        </div>
        <div class="shared-row-actions">
          <button type="button" class="secondary-btn" data-shared-action="open" data-globe-id="${entry.globeId}">Open</button>
          ${entry.ownerToken ? `<button type="button" class="ghost-btn" data-shared-action="invite" data-globe-id="${entry.globeId}">Invite</button>` : ""}
          ${entry.ownerToken ? `<button type="button" class="ghost-btn" data-shared-action="recovery" data-globe-id="${entry.globeId}">Recovery key</button>` : ""}
          ${entry.ownerToken ? `<button type="button" class="ghost-btn" data-shared-action="rotate" data-globe-id="${entry.globeId}">New link</button>` : ""}
          ${entry.token ? `<button type="button" class="ghost-btn" data-shared-action="export" data-globe-id="${entry.globeId}">Export my data</button>` : ""}
          ${entry.token && entry.memberId ? `<button type="button" class="ghost-btn" data-shared-action="rotate-token" data-globe-id="${entry.globeId}">New device token</button>` : ""}
          <button type="button" class="ghost-btn" data-shared-action="leave" data-globe-id="${entry.globeId}">Leave</button>
          ${entry.ownerToken ? `<button type="button" class="danger-btn" data-shared-action="delete" data-globe-id="${entry.globeId}">Delete globe</button>` : ""}
        </div>
      </div>`).join("");
  }

  const membersTitle = $("sharedMembersTitle");
  const membersList = $("sharedMembersList");
  const hasActive = Boolean(activeSharedGlobeId && sharedGlobeData);
  membersTitle.hidden = !hasActive;
  if (!hasActive) {
    membersList.innerHTML = "";
    $("sharedOwnPanel").hidden = true;
    return;
  }

  if (highlightedSharedMemberId && !sharedMembers.some((member) => member.id === highlightedSharedMemberId)) {
    highlightedSharedMemberId = null;
  }

  const now = Date.now();
  membersList.innerHTML = sharedMembers.map((member) => `
    <button type="button" class="shared-row ${member.id === highlightedSharedMemberId ? "highlighted" : ""} ${recentlyChangedMembers.has(member.id) && now - recentlyChangedMembers.get(member.id) < 20000 ? "recently-changed" : ""}" data-shared-member="${member.id}">
      <span class="shared-row-main">
        <strong>${escapeHtml(member.name)}</strong>
        <small>${escapeHtml(sharedMemberCityLabel(member))} · Updated ${escapeHtml(formatRelativeTime(member.updatedAt, now))}</small>
      </span>
      <span class="status-badge ${member.mode === "paused" ? "paused" : ""}">${escapeHtml(member.mode)}</span>
    </button>`).join("");

  const entry = sharedEntry(activeSharedGlobeId);
  const own = entry?.memberId ? sharedMembers.find((member) => member.id === entry.memberId) : null;
  const removeBtn = $("sharedRemoveMemberBtn");
  const selectedMember = highlightedSharedMemberId
    ? sharedMembers.find((member) => member.id === highlightedSharedMemberId)
    : null;
  const canRemove = Boolean(
    entry?.role === "owner" && entry.ownerToken && selectedMember && selectedMember.id !== entry.memberId,
  );
  if (removeBtn) {
    removeBtn.hidden = !canRemove;
    removeBtn.textContent = canRemove ? `Remove ${selectedMember.name}` : "Remove selected";
  }
  $("sharedOwnPanel").hidden = !own;
  if (own) {
    $("sharedActiveName").textContent = sharedGlobeData.name;
    // Live polling must not clobber a field the user is actively typing in.
    const focused = document.activeElement;
    if (focused !== $("sharedMyName")) $("sharedMyName").value = own.name;
    if (focused !== $("sharedMyCity")) $("sharedMyCity").value = entry.cityKey || own.cityKey || "";
    if (focused !== $("sharedMyMode")) $("sharedMyMode").value = own.mode;
  }
}

function memberSignature(member) {
  return `${member.name}|${member.cityKey || ""}|${member.mode}|${member.updatedAt || 0}`;
}

function renderSharedActivity() {
  const el = $("sharedActivity");
  if (!el) return;
  el.innerHTML = sharedActivityMessages.length
    ? sharedActivityMessages.slice(0, 4).map((message) => `<div>${escapeHtml(message)}</div>`).join("")
    : "";
}

async function refreshSharedGlobe(globeId, { silent = false } = {}) {
  const entry = sharedEntry(globeId);
  if (!entry) return null;
  const token = entry.ownerToken || entry.token;
  const data = await sharedApi(`/api/globes/${encodeURIComponent(globeId)}`, { token });
  sharedGlobeData = data;
  sharedMembers = data.members || [];
  activeSharedGlobeId = globeId;
  localStorage.setItem(ACTIVE_SHARED_KEY, globeId);
  if (data.inviteCode) {
    entry.inviteCode = data.inviteCode;
    sharedRegistry = upsertSharedEntry(sharedRegistry, entry);
    persistSharedRegistry();
  }

  const nextSnapshot = new Map();
  const events = [];
  const isFirstLoad = sharedSnapshot.size === 0;
  for (const member of sharedMembers) {
    const signature = memberSignature(member);
    nextSnapshot.set(member.id, signature);
    const previous = sharedSnapshot.get(member.id);
    if (previous === undefined) {
      if (!isFirstLoad) events.push(`${member.name} joined`);
    } else if (previous !== signature) {
      events.push(`${member.name} updated their pin`);
      recentlyChangedMembers.set(member.id, Date.now());
    }
  }
  for (const [memberId, signature] of sharedSnapshot) {
    if (!nextSnapshot.has(memberId)) {
      const name = String(signature).split("|")[0];
      events.push(`${name} left`);
      recentlyChangedMembers.delete(memberId);
    }
  }
  sharedSnapshot = nextSnapshot;

  if (events.length) {
    sharedActivityMessages = [...events, ...sharedActivityMessages].slice(0, 4);
    if (!silent) toast(events[0]);
  }
  renderSharedActivity();
  rebuildSharedMarkers();
  renderSharedLists();
  return data;
}

function startSharedPolling() {
  setInterval(() => {
    if (!activeSharedGlobeId || document.hidden || !sharedEntry(activeSharedGlobeId)) return;
    refreshSharedGlobe(activeSharedGlobeId, { silent: true }).catch(() => undefined);
  }, SHARED_POLL_MS);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && activeSharedGlobeId) {
      refreshSharedGlobe(activeSharedGlobeId, { silent: true }).catch(() => undefined);
    }
  });
}

async function createSharedGlobe(event) {
  event.preventDefault();
  const name = $("sharedGlobeName").value.trim();
  const ownerName = $("sharedOwnName").value.trim();
  const cityKeyValue = $("sharedOwnCity").value.trim();
  const mode = $("sharedOwnMode").value;
  if (!name || !ownerName || !cityByKey(cityKeyValue)) {
    setSharedStatus("Create needs a globe name, your display name, and a city picked from the list.");
    return;
  }
  setSharedStatus("Creating shared globe…");
  try {
    const result = await sharedApi("/api/globes", {
      method: "POST",
      body: { name, ownerName, ownerCityKey: cityKeyValue, ownerMode: mode },
    });
    const entry = {
      globeId: result.id,
      name: result.name,
      memberId: result.ownerMember?.id || null,
      token: result.ownerMember?.token || null,
      ownerToken: result.ownerToken,
      inviteCode: result.inviteCode,
      role: "owner",
      cityKey: cityKeyValue,
      mode,
    };
    sharedRegistry = upsertSharedEntry(sharedRegistry, entry);
    persistSharedRegistry();
    await refreshSharedGlobe(result.id);
    setSharedStatus(`“${result.name}” created. Use Invite whenever you want to add someone — each person chooses their own pin.`);
    toast("Shared globe created");
  } catch (error) {
    setSharedStatus(`Could not create: ${error.message}`);
  }
}

function clearSharedInviteFromAddress() {
  if (window.location.hash.startsWith("#shared=")) {
    window.history.replaceState({}, document.title, `${window.location.pathname}${window.location.search}`);
  }
}

async function previewSharedInvite() {
  const parsed = parseSharedInvite($("sharedInviteInput").value) || pendingSharedInvite;
  if (!parsed) {
    setSharedStatus("Paste a full shared-globe invite link first.");
    $("sharedPreviewText").textContent = "";
    return null;
  }
  pendingSharedInvite = parsed;
  try {
    const preview = await sharedApi(
      `/api/globes/${encodeURIComponent(parsed.globeId)}/preview?code=${encodeURIComponent(parsed.inviteCode)}`,
    );
    $("sharedPreviewText").textContent = `${preview.name} · ${preview.memberCount} ${preview.memberCount === 1 ? "member" : "members"} so far`;
    setSharedStatus("Invite found. Choose your display name and city-level pin below.");
    clearSharedInviteFromAddress();
    return preview;
  } catch (error) {
    setSharedStatus(`Invite preview failed: ${error.message}`);
    $("sharedPreviewText").textContent = "";
    return null;
  }
}

async function joinSharedGlobe() {
  const parsed = parseSharedInvite($("sharedInviteInput").value) || pendingSharedInvite;
  const name = $("sharedJoinName").value.trim();
  const cityKeyValue = $("sharedJoinCity").value.trim();
  const mode = $("sharedJoinMode").value;
  if (!parsed || !name || !cityByKey(cityKeyValue)) {
    setSharedStatus("Join needs a valid invite, your display name, and a city picked from the list.");
    return;
  }
  setSharedStatus("Joining globe…");
  try {
    const result = await sharedApi(`/api/globes/${encodeURIComponent(parsed.globeId)}/join`, {
      method: "POST",
      body: { inviteCode: parsed.inviteCode, name, cityKey: cityKeyValue, mode },
    });
    const entry = {
      globeId: parsed.globeId,
      name: result.globe?.name || "Shared globe",
      memberId: result.memberId,
      token: result.memberToken,
      role: "member",
      cityKey: cityKeyValue,
      mode,
    };
    sharedRegistry = upsertSharedEntry(sharedRegistry, entry);
    persistSharedRegistry();
    sharedGlobeData = result.globe;
    sharedMembers = result.globe.members || [];
    activeSharedGlobeId = parsed.globeId;
    localStorage.setItem(ACTIVE_SHARED_KEY, parsed.globeId);
    rebuildSharedMarkers();
    renderSharedLists();
    pendingSharedInvite = null;
    clearSharedInviteFromAddress();
    setSharedStatus(`You joined “${entry.name}”. Your pin is now on the shared globe.`);
    toast(`Joined ${entry.name}`);
  } catch (error) {
    setSharedStatus(`Could not join: ${error.message}`);
  }
}

async function saveMySharedPin() {
  const entry = sharedEntry(activeSharedGlobeId);
  if (!entry?.token || !entry.memberId) return;
  const name = $("sharedMyName").value.trim();
  const cityKeyValue = $("sharedMyCity").value.trim();
  const mode = $("sharedMyMode").value;
  if (!name || !cityByKey(cityKeyValue)) {
    setSharedStatus("My pin needs a display name and a city picked from the list.");
    return;
  }
  try {
    const data = await sharedApi(
      `/api/globes/${encodeURIComponent(entry.globeId)}/members/${encodeURIComponent(entry.memberId)}`,
      { method: "PATCH", token: entry.token, body: { name, cityKey: cityKeyValue, mode } },
    );
    entry.name = name;
    entry.cityKey = cityKeyValue;
    entry.mode = mode;
    sharedRegistry = upsertSharedEntry(sharedRegistry, entry);
    persistSharedRegistry();
    sharedGlobeData = data;
    sharedMembers = data.members || [];
    rebuildSharedMarkers();
    renderSharedLists();
    setSharedStatus("My pin updated.");
    toast("Your shared pin was updated");
  } catch (error) {
    setSharedStatus(`Could not update my pin: ${error.message}`);
  }
}

async function copySharedInvite(globeId) {
  const entry = sharedEntry(globeId);
  if (!entry) return;
  try {
    if (entry.ownerToken) await refreshSharedGlobe(globeId);
    const latest = sharedEntry(globeId);
    if (!latest?.inviteCode) throw new Error("Invite link is only available to the globe owner.");
    const url = buildSharedInviteUrl(window.location.origin, window.location.pathname, globeId, latest.inviteCode);
    if (navigator.share) {
      await navigator.share({ title: `Join ${latest.name || "my shared globe"}`, text: "Add your city pin to my shared globe. No GPS or live tracking — you choose city, region, or paused.", url });
    } else {
      await navigator.clipboard.writeText(url);
      toast("Invite link copied");
    }
    setSharedStatus("Invite link ready. Anyone with it can choose their own city-level pin before joining.");
  } catch (error) {
    if (error?.name !== "AbortError") setSharedStatus(`Invite failed: ${error.message}`);
  }
}

async function handleSharedListAction(action, globeId) {
  const entry = sharedEntry(globeId);
  if (!entry) return;
  try {
    if (action === "open") {
      await refreshSharedGlobe(globeId);
      $("sharedModal").hidden = true;
      toast(`Opened ${sharedGlobeData.name}`);
      const ownCityKey = entry.cityKey;
      const ownCity = ownCityKey ? cityByKey(ownCityKey) : null;
      if (ownCity) flyToCity(ownCity);
    } else if (action === "invite") {
      await copySharedInvite(globeId);
    } else if (action === "recovery") {
      if (!entry.ownerToken) throw new Error("Recovery keys are only available to the globe owner.");
      try {
        await navigator.clipboard.writeText(entry.ownerToken);
        setSharedStatus("Recovery key copied. Keep it private — anyone with it can manage this globe, and it is only stored on this device.");
      } catch {
        window.prompt("Copy your owner recovery key and store it somewhere safe:", entry.ownerToken);
      }
    } else if (action === "remove-member") {
      const member = sharedMembers.find((candidate) => candidate.id === highlightedSharedMemberId);
      if (!member) return;
      if (!window.confirm(`Remove “${member.name}” from this shared globe?`)) return;
      await sharedApi(
        `/api/globes/${encodeURIComponent(globeId)}/members/${encodeURIComponent(member.id)}`,
        { method: "DELETE", token: entry.ownerToken },
      );
      highlightedSharedMemberId = null;
      await refreshSharedGlobe(globeId, { silent: true });
      setSharedStatus(`Removed ${member.name} from the shared globe.`);
      toast("Member removed");
    } else if (action === "rotate") {
      const result = await sharedApi(`/api/globes/${encodeURIComponent(globeId)}/rotate-invite`, {
        method: "POST",
        token: entry.ownerToken,
        body: {},
      });
      entry.inviteCode = result.inviteCode;
      sharedRegistry = upsertSharedEntry(sharedRegistry, entry);
      persistSharedRegistry();
      renderSharedLists();
      setSharedStatus("Invite link rotated. The old link no longer works.");
      await copySharedInvite(globeId);
    } else if (action === "export") {
      const data = await sharedApi(
        `/api/globes/${encodeURIComponent(globeId)}/members/${encodeURIComponent(entry.memberId)}/export`,
        { token: entry.token },
      );
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `personal-planet-my-data-${globeId}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setSharedStatus("Your own shared-globe data was exported as JSON.");
    } else if (action === "rotate-token") {
      if (!entry.memberId) return;
      const result = await sharedApi(
        `/api/globes/${encodeURIComponent(globeId)}/members/${encodeURIComponent(entry.memberId)}/rotate-token`,
        { method: "POST", token: entry.token, body: {} },
      );
      entry.token = result.memberToken;
      sharedRegistry = upsertSharedEntry(sharedRegistry, entry);
      persistSharedRegistry();
      setSharedStatus("A new device token was issued. Other devices using the old token can no longer edit your pin.");
      toast("New device token issued");
    } else if (action === "delete") {
      if (!window.confirm(`Delete “${entry.name || "this shared globe"}” and all its pins? This cannot be undone.`)) return;
      await sharedApi(`/api/globes/${encodeURIComponent(globeId)}`, {
        method: "DELETE",
        token: entry.ownerToken,
      });
      sharedRegistry = removeSharedEntry(sharedRegistry, globeId);
      persistSharedRegistry();
      if (activeSharedGlobeId === globeId) {
        activeSharedGlobeId = null;
        localStorage.removeItem(ACTIVE_SHARED_KEY);
        sharedGlobeData = null;
        sharedMembers = [];
        sharedSnapshot = new Map();
        rebuildSharedMarkers();
      }
      renderSharedLists();
      setSharedStatus("Shared globe deleted. Member pins were removed with it.");
      toast("Shared globe deleted");
    } else if (action === "leave") {
      if (!window.confirm(`Leave “${entry.name || "this shared globe"}”? Your pin will be removed from it.`)) return;
      await sharedApi(
        `/api/globes/${encodeURIComponent(globeId)}/members/${encodeURIComponent(entry.memberId)}`,
        { method: "DELETE", token: entry.token },
      );
      sharedRegistry = removeSharedEntry(sharedRegistry, globeId);
      persistSharedRegistry();
      if (activeSharedGlobeId === globeId) {
        activeSharedGlobeId = null;
        localStorage.removeItem(ACTIVE_SHARED_KEY);
        sharedGlobeData = null;
        sharedMembers = [];
        sharedSnapshot = new Map();
        rebuildSharedMarkers();
      }
      renderSharedLists();
      setSharedStatus("You left the shared globe.");
    }
  } catch (error) {
    setSharedStatus(error.message);
  }
}

function openSharedModal() {
  renderSharedLists();
  $("sharedModal").hidden = false;
  if (activeSharedGlobeId) {
    refreshSharedGlobe(activeSharedGlobeId).catch((error) => setSharedStatus(error.message));
  }
}

function populateSharedCityList() {
  $("sharedCityList").innerHTML = CITIES.map((city) => {
    const value = `${city.name}|${city.country}`;
    return `<option value="${escapeHtml(value)}">${escapeHtml(city.name)}, ${escapeHtml(city.country)}</option>`;
  }).join("");
}

let markerGroup = new THREE.Group();
earthGroup.add(markerGroup);
let markerMeshes = [];

function markerPosition(city, duplicateIndex = 0) {
  const adjusted = { ...city, longitude: city.longitude + duplicateIndex * 0.9 };
  return geoVector(adjusted, 1.025);
}

function rebuildMarkers() {
  earthGroup.remove(markerGroup);
  markerGroup.traverse((child) => {
    child.geometry?.dispose?.();
    if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose?.());
    else child.material?.dispose?.();
  });
  markerGroup = new THREE.Group();
  earthGroup.add(markerGroup);
  markerMeshes = [];

  const visiblePeople = [];
  const realVisible = people.filter((person) => !person.archived && !person.hidden);
  if (!realVisible.length) visiblePeople.push(DEMO_PERSON);
  visiblePeople.push(...realVisible);

  const cityCounts = new Map();
  const profiles = [];
  for (const person of visiblePeople) {
    const city = effectiveCity(person);
    if (!city) continue;
    const key = cityKey(city);
    const duplicateIndex = cityCounts.get(key) || 0;
    cityCounts.set(key, duplicateIndex + 1);
    profiles.push({ person, city, duplicateIndex, kind: person.demo ? "demo" : "person" });
  }

  if (HOME_CITY && !visiblePeople.some((person) => effectiveCity(person)?.timezone === HOME_CITY.timezone)) {
    profiles.push({ person: null, city: HOME_CITY, duplicateIndex: 0, kind: "home" });
  }

  const currentSelection = selectedPerson();
  for (const profile of profiles) {
    const color = profile.kind === "demo" ? 0xfbbf24 : profile.kind === "home" ? 0xffffff : 0x38bdf8;
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(profile.kind === "home" ? 0.013 : 0.018, 20, 14),
      new THREE.MeshBasicMaterial({ color })
    );
    mesh.position.copy(markerPosition(profile.city, profile.duplicateIndex));
    mesh.userData = { kind: profile.kind, personId: profile.person?.id || null, cityKeyValue: cityKey(profile.city) };
    markerGroup.add(mesh);
    markerMeshes.push(mesh);

    const halo = new THREE.Mesh(
      new THREE.SphereGeometry(profile.kind === "home" ? 0.026 : 0.032, 20, 14),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.24 })
    );
    halo.position.copy(mesh.position);
    markerGroup.add(halo);

    if (currentSelection && profile.person?.id === currentSelection.id) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.045, 0.004, 10, 40),
        new THREE.MeshBasicMaterial({ color: 0xfbbf24 })
      );
      ring.position.copy(mesh.position).multiplyScalar(1.012);
      ring.lookAt(ring.position.clone().multiplyScalar(2));
      markerGroup.add(ring);
    }
  }

  if (selectionRing) {
    const city = selectedCity();
    if (city && selected.type === "city") {
      const direction = geoVector(city, 1).normalize();
      selectionRing.visible = true;
      selectionRing.position.copy(direction.clone().multiplyScalar(1.018));
      selectionRing.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), direction);
    } else {
      selectionRing.visible = false;
    }
  }
}

let cameraFlight = null;
function flyToCity(city, duration = 1250) {
  const targetLocal = geoVector(city, 1).normalize();
  const currentWorld = targetLocal.clone().applyQuaternion(earthGroup.quaternion);
  const delta = new THREE.Quaternion().setFromUnitVectors(currentWorld, new THREE.Vector3(0, 0, 1));
  const target = delta.multiply(earthGroup.quaternion.clone());
  cameraFlight = {
    from: earthGroup.quaternion.clone(),
    to: target,
    start: performance.now(),
    duration,
  };
  setGlobeVisible(true);
}

const pointers = new Map();
let lastPointerPosition = null;
let dragVelocity = { x: 0, y: 0 };
let pinchDistance = 0;
let movedDistance = 0;
let downTime = 0;
let pendingCityPick = false;

function rotateRadians(yaw, pitch) {
  const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  const qPitch = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), pitch);
  earthGroup.quaternion.premultiply(qYaw).premultiply(qPitch);
}

function rotateBy(dx, dy) {
  rotateRadians(dx * 0.0052, dy * 0.0052);
}

container.addEventListener("pointerdown", (event) => {
  container.setPointerCapture?.(event.pointerId);
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  cameraFlight = null;
  downTime = performance.now();
  movedDistance = 0;
  if (pointers.size === 1) {
    lastPointerPosition = { x: event.clientX, y: event.clientY };
  }
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    pinchDistance = Math.hypot(a.x - b.x, a.y - b.y);
  }
});

container.addEventListener("pointermove", (event) => {
  if (!pointers.has(event.pointerId)) return;
  const previous = pointers.get(event.pointerId);
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

  if (pointers.size === 1 && lastPointerPosition) {
    const dx = event.clientX - lastPointerPosition.x;
    const dy = event.clientY - lastPointerPosition.y;
    movedDistance += Math.abs(dx) + Math.abs(dy);
    rotateBy(dx, dy);
    dragVelocity = { x: dragVelocity.x * 0.65 + dx * 0.35, y: dragVelocity.y * 0.65 + dy * 0.35 };
    lastPointerPosition = { x: event.clientX, y: event.clientY };
    if (movedDistance > 18) $("dragHint").style.display = "none";
  } else if (pointers.size === 2 && pinchDistance) {
    const [a, b] = [...pointers.values()];
    const nextDistance = Math.hypot(a.x - b.x, a.y - b.y);
    if (nextDistance > 0) zoomGlobeBy(nextDistance / pinchDistance);
    pinchDistance = nextDistance;
    movedDistance = 999;
  }
  void previous;
});

function endPointer(event) {
  pointers.delete(event.pointerId);
  if (pointers.size === 0) {
    const wasTap = movedDistance < 8 && performance.now() - downTime < 450;
    lastPointerPosition = null;
    if (wasTap) handleGlobeTap(event);
  }
}
container.addEventListener("pointerup", endPointer);
container.addEventListener("pointercancel", endPointer);
container.addEventListener("wheel", (event) => {
  event.preventDefault();
  zoomGlobeBy(event.deltaY < 0 ? 1.09 : 0.92);
}, { passive: false });

function handleGlobeTap(event) {
  const rect = container.getBoundingClientRect();
  const pointer = new THREE.Vector2(
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    -((event.clientY - rect.top) / rect.height) * 2 + 1
  );
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(pointer, camera);
  const hitTargets = [
    ...markerMeshes,
    ...(layers.cities ? curatedMeshes : []),
    ...(layers.pulse && pulseMesh ? [pulseMesh] : []),
    ...sharedMeshes,
  ];
  const hits = raycaster.intersectObjects(hitTargets, false);
  if (hits.length) {
    const hit = hits[0].object.userData;
    if (hit.kind === "pulse") {
      const event = pulseEvents[hits[0].instanceId];
      if (event) openPulseEvent(event);
      return;
    }
    if (hit.kind === "shared") {
      const member = sharedMembers.find((candidate) => candidate.id === hit.memberId);
      highlightedSharedMemberId = hit.memberId;
      openSharedModal();
      if (member) toast(`${member.name} · ${sharedMemberCityLabel(member)}`);
      return;
    }
    if (hit.kind === "city") {
      const city = cityByKey(hit.cityKeyValue);
      if (city) setSelectedCity(city);
      return;
    }
    if (hit.kind === "home") {
      toast(`You are around ${HOME_CITY.name} time`);
      return;
    }
    const person = personById(hit.personId);
    if (person) setSelectedPerson(person);
    return;
  }

  const globeHits = raycaster.intersectObject(earthMesh, false);
  if (!globeHits.length) return;
  const localPoint = earthGroup.worldToLocal(globeHits[0].point.clone()).normalize();
  const { latitude, longitude } = vectorToLatLon(localPoint);
  const city = nearestCity(latitude, longitude, 16);
  if (!city) {
    toast("No mapped city there yet — try a nearby pin or search.");
    return;
  }
  if (pendingCityPick && modalState.mode === "add") {
    draftCity = city;
    renderCityResultsForInputs();
    updateSelectedCityText();
    pendingCityPick = false;
    $("personModal").hidden = false;
    toast(`${city.name} selected`);
    return;
  }
  setSelectedCity(city);
}

function setGlobeVisible(visible) {
  stage.classList.toggle("globe-hidden", !visible);
  $("globeHidden").hidden = visible;
}

function updateMarkerLabel() {
  const label = $("markerLabel");
  const pulseEvent = selectedPulseEvent;
  const city = pulseEvent || selectedCity();
  const person = selectedPerson();
  if (!city || (!pulseEvent && selected.type === "city")) {
    label.hidden = true;
    return;
  }
  const world = geoVector(city, 1.04).applyQuaternion(earthGroup.quaternion);
  if (world.z < 0.12) {
    label.hidden = true;
    return;
  }
  const projected = world.clone().project(camera);
  const rect = stage.getBoundingClientRect();
  label.hidden = false;
  label.textContent = pulseEvent ? pulseEvent.title : `${displayName(person)} · ${city.name}`;
  label.style.left = `${(projected.x * 0.5 + 0.5) * rect.width}px`;
  label.style.top = `${(-projected.y * 0.5 + 0.5) * rect.height}px`;
}

const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const delta = Math.min(clock.getDelta(), 0.05);

  if (cameraFlight) {
    const progress = Math.min(1, (performance.now() - cameraFlight.start) / cameraFlight.duration);
    const eased = progress * progress * (3 - 2 * progress);
    earthGroup.quaternion.slerpQuaternions(cameraFlight.from, cameraFlight.to, eased);
    if (progress >= 1) cameraFlight = null;
  } else if (!pointers.size && (Math.abs(handSpinYaw) > 0.01 || Math.abs(handSpinPitch) > 0.01)) {
    rotateRadians(coastHandSpinYaw(delta), coastHandSpinPitch(delta));
  } else if (!pointers.size && Math.hypot(dragVelocity.x, dragVelocity.y) > 0.02) {
    rotateBy(dragVelocity.x, dragVelocity.y);
    dragVelocity.x *= 0.94;
    dragVelocity.y *= 0.94;
  }
  // Deliberately no idle auto-rotation: the globe stays still unless the
  // user drags it, flies to a place, or gives it gesture/touch inertia.

  if (summonPulseStart) {
    const pulseProgress = (performance.now() - summonPulseStart) / 650;
    if (pulseProgress >= 1) {
      earthGroup.scale.setScalar(1);
      summonPulseStart = 0;
    } else {
      earthGroup.scale.setScalar(1 + 0.045 * Math.sin(Math.PI * pulseProgress));
    }
  }

  earthMaterial.uniforms.uCloudOffset.value = (earthMaterial.uniforms.uCloudOffset.value + delta * 0.0007) % 1;
  if (stars.visible) stars.material.uniforms.uTime.value = performance.now() / 1000;

  if (layers.routes) {
    const elapsed = performance.now() / 1000;
    for (const path of routePaths) {
      const phase = (elapsed * 0.045 + path.offset) % 1;
      const index = Math.min(path.points.length - 1, Math.floor(phase * path.points.length));
      path.marker.position.copy(path.points[index]);
    }
  }

  const sun = solarSubpoint();
  const sunCity = { latitude: sun.latitude, longitude: sun.longitude };
  earthMaterial.uniforms.uSunLocal.value.copy(geoVector(sunCity, 1).normalize());

  renderer.render(scene, camera);
  updateMarkerLabel();
}

// ---------- Selection rendering ----------
let galleryCatalog = {};
let galleryIndex = 0;
let galleryCityKey = null;
let lastGalleryAdvance = Date.now();

function galleryPhotosForCity(city) {
  const entries = galleryCatalog[city?.name];
  if (Array.isArray(entries) && entries.length) return entries;
  return city?.photo ? [{ image: city.photo, title: city.name, author: "", license: "" }] : [];
}

function galleryImageUrl(photo) {
  if (!photo?.image) return null;
  return photo.image.startsWith("http") ? photo.image : `../assets/city_galleries/${photo.image}`;
}

function updateGalleryImage() {
  const city = selectedCity();
  if (!city) return;
  const photos = galleryPhotosForCity(city);
  const wrap = $("selectionGalleryWrap");
  wrap.hidden = !photos.length;
  if (!photos.length) return;

  galleryIndex = ((galleryIndex % photos.length) + photos.length) % photos.length;
  const photo = photos[galleryIndex];
  const img = $("selectionPhoto");
  img.src = galleryImageUrl(photo) || photoUrl(city) || "";
  img.alt = photo?.title ? `${photo.title} — ${city.name}` : `${city.name} photo`;
  $("galleryPrevBtn").style.visibility = photos.length > 1 ? "visible" : "hidden";
  $("galleryNextBtn").style.visibility = photos.length > 1 ? "visible" : "hidden";
  $("galleryDots").innerHTML = photos.map((_, index) => `<span class="${index === galleryIndex ? "active" : ""}"></span>`).join("");
  $("galleryCredit").textContent = [photo?.title, photo?.author, photo?.license].filter(Boolean).join(" · ");
  $("galleryCredit").title = $("galleryCredit").textContent;
}

function advanceGallery(direction = 1) {
  const city = selectedCity();
  const photos = galleryPhotosForCity(city);
  if (photos.length < 2) return;
  galleryIndex = (galleryIndex + direction + photos.length) % photos.length;
  lastGalleryAdvance = Date.now();
  updateGalleryImage();
}

async function loadGalleryCatalog() {
  try {
    const response = await fetch("../assets/city_galleries/catalog.json");
    if (!response.ok) return;
    const data = await response.json();
    galleryCatalog = data.cities || {};
    renderSelection();
  } catch {
    // Curated single-photo fallbacks in cities.js still work offline.
  }
}

function renderSelection() {
  const person = selectedPerson();
  const city = selectedCity();
  if (!city) return;

  const photos = galleryPhotosForCity(city);
  if (galleryCityKey !== cityKey(city)) {
    galleryCityKey = cityKey(city);
    galleryIndex = 0;
    lastGalleryAdvance = Date.now();
  }
  const photo = photos[0] ? galleryImageUrl(photos[0]) : photoUrl(city);
  updateGalleryImage();

  const isDemo = person?.demo;
  const isCity = selected.type === "city";

  const launcherPhoto = $("launcherPhoto");
  if (photo) {
    launcherPhoto.src = photo;
    launcherPhoto.alt = `${city.name} photo`;
    launcherPhoto.hidden = false;
  } else {
    launcherPhoto.hidden = true;
    launcherPhoto.removeAttribute("src");
  }
  $("launcherEyebrow").textContent = isCity ? "City" : isDemo ? "Example person" : `${person.relationship || "Person"}${person.linked ? " · Linked" : ""}`;
  $("launcherTitle").textContent = isCity ? city.name : `${displayName(person)} · ${city.name}`;

  $("selectionEyebrow").textContent = isCity ? "City" : isDemo ? "Example person" : `${person.relationship || "Person"} · ${person.linked ? "Linked pin" : "My People pin"}`;
  $("selectionName").textContent = isCity ? city.name : displayName(person);
  $("selectionPlace").textContent = `${city.name}, ${city.country}`;

  const badge = $("selectionBadge");
  if (!isCity && person.traveling) {
    badge.hidden = false;
    badge.textContent = "Traveling";
    badge.className = "mini-badge traveling";
  } else if (!isCity && person.hidden) {
    badge.hidden = false;
    badge.textContent = "Hidden";
    badge.className = "mini-badge paused";
  } else if (!isCity && person.linked) {
    badge.hidden = false;
    badge.textContent = "Linked";
    badge.className = "mini-badge";
  } else {
    badge.hidden = true;
  }

  $("inviteBtn").style.display = isCity || isDemo || person.linked ? "none" : "";
  $("editPersonBtn").style.display = isCity ? "none" : "";
  $("editPersonBtn").textContent = isDemo ? "Make it yours" : "Edit";
  $("addPersonFromSelectionBtn").style.display = isCity ? "" : "none";

  delete $("selectionMeta").dataset.cityKey;
  updateSelectionTimes();
  updateWeatherForSelection(city);
  updatePulseContext(city);
}

function renderRelationshipGuide(city, now) {
  const card = $("selectionCall");
  if (!card) return;
  const guide = callGuide(city, userTimezone, now);
  card.dataset.tone = guide.tone;
  $("selectionCallTitle").textContent = guide.title;
  const detailBits = [guide.detail];
  if (guide.dayLabel !== "Today for both of you") {
    detailBits.push(relativeDayShort(city.timezone, userTimezone, now));
  }
  $("selectionCallDetail").textContent = detailBits.join(" · ");

  const sun = sunTimes(city, now);
  if (sun.polarDay) $("selectionSun").textContent = "Midnight sun";
  else if (sun.polarNight) $("selectionSun").textContent = "Polar night";
  else {
    $("selectionSun").textContent = `Sunrise ${formatTimeInTimezone(city.timezone, sun.sunrise)} · Sunset ${formatTimeInTimezone(city.timezone, sun.sunset)}`;
  }
  $("selectionLight").textContent = guide.light.label;
}

function updateSelectionTimes() {
  const city = selectedCity();
  if (!city) return;
  const now = new Date();
  $("selectionTime").textContent = formatTimeInTimezone(city.timezone, now);
  $("selectionYourTime").textContent = formatTimeInTimezone(userTimezone, now);
  const dayLabel = relativeDayLabel(city.timezone, userTimezone, now);
  $("selectionDate").textContent = dayLabel;
  $("selectionDate").classList.toggle("different-day", dayLabel !== "Today for both of you");
  $("selectionDiff").textContent = formatOffsetDifference(city.timezone, userTimezone, now);
  renderRelationshipGuide(city, now);
}

setInterval(() => {
  updateSelectionTimes();
  if (!$("peopleDrawer").hidden) renderPeople();
}, 30000);
setInterval(() => {
  updateSelectionTimes();
  const city = selectedCity();
  if (!$("selectionSheet").hidden && city && galleryPhotosForCity(city).length > 1 && Date.now() - lastGalleryAdvance >= 7000) {
    advanceGallery(1);
  }
}, 1000);

// ---------- People list ----------
function sortedPeopleForList() {
  const query = $("peopleSearch").value.trim().toLocaleLowerCase();
  const list = people.filter((person) => !person.archived);
  const filteredBySearch = !query ? list : list.filter((person) => {
    const city = effectiveCity(person);
    return person.name.toLocaleLowerCase().includes(query) || city?.name.toLocaleLowerCase().includes(query) || city?.country.toLocaleLowerCase().includes(query);
  });
  const filtered = circleFilter === "All" ? filteredBySearch : filteredBySearch.filter((person) => person.relationship === circleFilter);
  const morning = [];
  const afternoon = [];
  const evening = [];
  const night = [];
  for (const person of filtered) {
    const city = effectiveCity(person);
    const hour = localHour(city.timezone);
    if (hour >= 5 && hour < 12) morning.push(person);
    else if (hour >= 12 && hour < 17) afternoon.push(person);
    else if (hour >= 17 && hour < 21) evening.push(person);
    else night.push(person);
  }
  return [
    ["Morning for them", morning],
    ["Afternoon for them", afternoon],
    ["Evening for them", evening],
    ["Night for them", night],
  ].filter(([, items]) => items.length);
}

function badgesFor(person) {
  const badges = [];
  if (person.linked) badges.push('<span class="status-badge">Linked</span>');
  else if (person.invitePending) badges.push('<span class="status-badge">Invite pending</span>');
  if (person.traveling) badges.push('<span class="status-badge traveling">Traveling</span>');
  if (person.hidden) badges.push('<span class="status-badge paused">Hidden</span>');
  return badges.length ? `<span class="badge-row">${badges.join("")}</span>` : "";
}

function renderCircleFilters() {
  const relationships = ["All", ...new Set(people.filter((p) => !p.archived).map((p) => p.relationship || "Other"))];
  if (!relationships.includes(circleFilter)) circleFilter = "All";
  $("circleFilters").innerHTML = relationships.map((label) => `
    <button type="button" class="filter-chip ${label === circleFilter ? "active" : ""}" data-filter="${label}">${label}</button>
  `).join("");
  document.querySelectorAll("[data-filter]").forEach((button) => {
    button.addEventListener("click", () => {
      circleFilter = button.dataset.filter;
      renderPeople();
    });
  });
}

function renderPeople() {
  const count = people.filter((person) => !person.archived).length;
  $("peopleCount").hidden = count === 0;
  $("peopleCount").textContent = count;
  $("peopleSummary").textContent = count
    ? `${count} ${count === 1 ? "person" : "people"} · ${new Set(people.filter((p) => !p.archived).map((p) => effectiveCity(p)?.country).filter(Boolean)).size} countries`
    : "No people yet — your demo pin is showing on the globe";
  renderCircleFilters();

  const groups = sortedPeopleForList();
  if (!groups.length) {
    $("peopleList").innerHTML = `
      <div class="empty-people">
        <strong>No people found.</strong><br />
        Add someone whose time and world you want to keep close.
      </div>`;
    return;
  }

  const now = new Date();
  $("peopleList").innerHTML = groups.map(([title, items]) => `
    <div class="people-section-title">${title}</div>
    ${items.map((person) => {
      const city = effectiveCity(person);
      const guide = callGuide(city, userTimezone, now);
      const dayShort = relativeDayShort(city.timezone, userTimezone, now);
      return `
        <button type="button" class="person-row" data-person-id="${person.id}">
          <span class="avatar" aria-hidden="true">${initialsFor(person.name)}</span>
          <span class="person-row-main">
            <strong>${escapeHtml(displayName(person))}</strong>
            <small>${escapeHtml(city.name)}, ${escapeHtml(city.country)} · ${escapeHtml(formatOffsetDifference(city.timezone, userTimezone, now))}${dayShort === "Same day" ? "" : ` · ${escapeHtml(dayShort)}`}</small>
            ${badgesFor(person)}
          </span>
          <span class="person-time">
            <strong>${formatTimeInTimezone(city.timezone, now)}</strong>
            <small>${formatDateLine(city.timezone, now)}</small>
            ${!presentationMode ? `<small class="call-hint ${guide.tone}">${escapeHtml(guide.short)}</small>` : ""}
          </span>
        </button>`;
    }).join("")}
  `).join("");

  document.querySelectorAll("[data-person-id]").forEach((button) => {
    button.addEventListener("click", () => {
      const person = people.find((candidate) => candidate.id === button.dataset.personId);
      if (!person) return;
      setSelectedPerson(person);
      flyToCity(effectiveCity(person));
      if (window.innerWidth < 760) $("peopleDrawer").hidden = true;
    });
  });
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[char]));
}

// ---------- Person modal ----------
const modalState = { mode: "add", editingId: null, invitePayload: null };
let draftCity = null;
let draftTravelCity = null;
let draftRelationship = "Family";
const RELATIONSHIPS = ["Family", "Friends", "Work", "Travel", "Other"];
const NICKNAMES = ["Mom", "Dad", "Partner", "Bestie", "Brother", "Sister", "Work friend"];

function renderNicknameChips() {
  $("nicknameChips").innerHTML = NICKNAMES.map((label) => `<button type="button" class="chip" data-nickname="${label}">${label}</button>`).join("");
  document.querySelectorAll("[data-nickname]").forEach((button) => {
    button.addEventListener("click", () => { $("personName").value = button.dataset.nickname; });
  });
}

function renderRelationshipChips() {
  $("relationshipChips").innerHTML = RELATIONSHIPS.map((label) => `
    <button type="button" class="chip ${label === draftRelationship ? "active" : ""}" aria-pressed="${label === draftRelationship}" data-relationship="${label}">${label}</button>
  `).join("");
  document.querySelectorAll("[data-relationship]").forEach((button) => {
    button.addEventListener("click", () => {
      draftRelationship = button.dataset.relationship;
      renderRelationshipChips();
    });
  });
}

function resultButton(city, selectedCityValue, attr) {
  const selected = Boolean(selectedCityValue && cityKey(city) === cityKey(selectedCityValue));
  return `<button type="button" class="city-result ${selected ? "selected" : ""}" role="option" aria-selected="${selected}" ${attr}="${cityKey(city)}"><span>${escapeHtml(city.name)}</span><small>${escapeHtml(city.country)} · ${escapeHtml(city.timezone)}</small></button>`;
}

function renderCityResultsForInputs() {
  const query = $("citySearch").value;
  const results = draftCity && !query ? [draftCity] : searchCities(query, 6);
  $("cityResults").innerHTML = results.map((city) => resultButton(city, draftCity, "data-city-key")).join("");
  document.querySelectorAll("[data-city-key]").forEach((button) => {
    button.addEventListener("click", () => {
      draftCity = cityByKey(button.dataset.cityKey);
      $("citySearch").value = draftCity.name;
      renderCityResultsForInputs();
      updateSelectedCityText();
    });
  });

  const travelQuery = $("travelCitySearch").value;
  const travelResults = draftTravelCity && !travelQuery ? [draftTravelCity] : searchCities(travelQuery, 5);
  $("travelCityResults").innerHTML = travelResults.map((city) => resultButton(city, draftTravelCity, "data-travel-city-key")).join("");
  document.querySelectorAll("[data-travel-city-key]").forEach((button) => {
    button.addEventListener("click", () => {
      draftTravelCity = cityByKey(button.dataset.travelCityKey);
      $("travelCitySearch").value = draftTravelCity.name;
      renderCityResultsForInputs();
      updateSelectedCityText();
    });
  });
}

function updateSelectedCityText() {
  $("selectedCityText").textContent = draftCity
    ? `${draftCity.name}, ${draftCity.country} · ${draftCity.timezone}`
    : "No city selected yet. Spin the globe or search.";
  $("selectedTravelCityText").textContent = draftTravelCity
    ? `Currently in ${draftTravelCity.name}, ${draftTravelCity.country}`
    : "Home city stays underneath the travel pin.";
}

function openPersonModal({ mode = "add", person = null, preselectCity = null, invitePayload = null } = {}) {
  modalState.mode = mode;
  modalState.editingId = person?.id || null;
  modalState.invitePayload = invitePayload;
  draftRelationship = person?.relationship || (mode === "invite" ? "Friends" : "Family");
  draftCity = person ? homeCity(person) : preselectCity || null;
  draftTravelCity = person?.travelCityKey ? cityByKey(person.travelCityKey) : null;

  $("personModalTitle").textContent = mode === "edit" ? "Edit person" : mode === "invite" ? "Add your pin" : "Add a person";
  $("personModalSubtitle").textContent = mode === "invite"
    ? "Choose a city-level pin and display name. No exact address or live tracking."
    : "Choose a city-level pin. We never ask for an exact address.";
  $("personName").value = person?.name || invitePayload?.forName || "";
  $("citySearch").value = draftCity?.name || "";
  $("travelCitySearch").value = draftTravelCity?.name || "";
  $("travelToggle").checked = Boolean(person?.traveling);
  $("travelFields").hidden = mode !== "edit";
  $("personDangerActions").hidden = mode !== "edit";
  $("personSaveBtn").textContent = mode === "edit" ? "Save changes" : mode === "invite" ? "Confirm my pin" : "Add pin";

  renderNicknameChips();
  renderRelationshipChips();
  renderCityResultsForInputs();
  updateSelectedCityText();
  $("personModal").hidden = false;
  setTimeout(() => $("personName").focus(), 50);
}

function closePersonModal() {
  $("personModal").hidden = true;
  modalState.mode = "add";
  modalState.editingId = null;
  modalState.invitePayload = null;
}

function savePerson(event) {
  event.preventDefault();
  if (!draftCity) {
    toast("Choose a city first — search or pick it on the globe.");
    $("citySearch").focus();
    return;
  }
  const name = $("personName").value.trim() || draftCity.name;
  const traveling = modalState.mode === "edit" && $("travelToggle").checked;
  const travelCity = traveling ? (draftTravelCity || draftCity) : null;

  if (modalState.mode === "edit" && modalState.editingId) {
    const person = people.find((candidate) => candidate.id === modalState.editingId);
    if (!person) return;
    Object.assign(person, {
      name,
      relationship: draftRelationship,
      cityKey: cityKey(draftCity),
      traveling: Boolean(travelCity),
      travelCityKey: travelCity ? cityKey(travelCity) : null,
    });
    savePeople();
    setSelectedPerson(person);
    flyToCity(effectiveCity(person));
    toast(`${person.name} updated`);
  } else {
    const person = {
      id: uid(),
      name,
      relationship: draftRelationship,
      cityKey: cityKey(draftCity),
      traveling: false,
      travelCityKey: null,
      hidden: false,
      archived: false,
      linked: modalState.mode === "invite",
      invitePending: false,
      createdAt: Date.now(),
    };
    people.push(person);
    savePeople();
    setSelectedPerson(person);
    flyToCity(effectiveCity(person));
    toast(modalState.mode === "invite" ? `${person.name} linked — welcome to the globe` : `${person.name} added in ${draftCity.name}`);
  }
  closePersonModal();
  renderPeople();
}

// ---------- Invite links ----------
function encodeInvite(payload) {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let binary = "";
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeInvite(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(base64);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

function currentInvitePayload() {
  const match = window.location.hash.match(/#invite=([^&]+)/);
  if (!match) return null;
  try { return decodeInvite(match[1]); } catch { return null; }
}

function inviteHomeCityKey(person) {
  if (HOME_CITY) return cityKey(HOME_CITY);
  const city = effectiveCity(person) || selectedCity() || CITIES[0];
  return cityKey(city);
}

function legacyInviteForPerson(person) {
  const payload = {
    v: 1,
    label: `${person.name}'s globe`,
    forName: person.name,
    createdAt: Date.now(),
  };
  const url = `${window.location.origin}${window.location.pathname}#invite=${encodeInvite(payload)}`;
  navigator.clipboard?.writeText(url).catch(() => undefined);
  window.history.replaceState({}, document.title, url);
  return url;
}

async function createInviteForPerson(person) {
  const ownerCityKeyValue = inviteHomeCityKey(person);
  person.invitePending = true;
  savePeople();
  renderPeople();

  try {
    // A person invite is now a real two-person backend shared globe. The
    // recipient opens the #shared=... link and chooses their own city pin.
    const result = await sharedApi("/api/globes", {
      method: "POST",
      body: {
        name: `${person.name} & me`,
        ownerName: "You",
        ownerCityKey: ownerCityKeyValue,
        ownerMode: "city",
      },
    });
    const entry = {
      globeId: result.id,
      name: result.name,
      memberId: result.ownerMember?.id || null,
      token: result.ownerMember?.token || null,
      ownerToken: result.ownerToken,
      inviteCode: result.inviteCode,
      role: "owner",
      cityKey: ownerCityKeyValue,
      mode: "city",
      createdForPerson: person.id,
    };
    sharedRegistry = upsertSharedEntry(sharedRegistry, entry);
    persistSharedRegistry();
    person.sharedGlobeId = result.id;
    savePeople();

    const url = buildSharedInviteUrl(window.location.origin, window.location.pathname, result.id, result.inviteCode);
    if (navigator.share) {
      await navigator.share({
        title: `Join ${result.name} on Personal Planet`,
        text: `${person.name}, add your own city pin. No GPS or live tracking — you choose city, region, or paused.`,
        url,
      });
    } else {
      await navigator.clipboard.writeText(url);
    }
    setSharedStatus(`“${result.name}” is ready. When ${person.name} joins, their pin appears on this shared globe.`);
    toast("Invite ready — they choose their own pin");
  } catch (error) {
    // Backend unavailable: keep the old local invite working offline.
    legacyInviteForPerson(person);
    toast("Backend offline — copied a local invite link");
  }
}

// ---------- Share postcard ----------
function loadImage(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function roundRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + width, y, x + width, y + height, radius);
  ctx.arcTo(x + width, y + height, x, y + height, radius);
  ctx.arcTo(x, y + height, x, y, radius);
  ctx.arcTo(x, y, x + width, y, radius);
  ctx.closePath();
}

async function makePostcardBlob(caption) {
  renderer.render(scene, camera);
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext("2d");
  const gradient = ctx.createLinearGradient(0, 0, 0, canvas.height);
  gradient.addColorStop(0, "#0b2c4f");
  gradient.addColorStop(0.55, "#07111f");
  gradient.addColorStop(1, "#020617");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const city = selectedCity();
  const person = selectedPerson();
  const photo = $("sharePhotoToggle").checked ? await loadImage(photoUrl(city)) : null;
  if (photo) {
    ctx.save();
    ctx.globalAlpha = 0.32;
    const scale = Math.max(canvas.width / photo.width, canvas.height / photo.height);
    ctx.drawImage(photo, (canvas.width - photo.width * scale) / 2, (canvas.height - photo.height * scale) / 2, photo.width * scale, photo.height * scale);
    ctx.restore();
  }

  const source = renderer.domElement;
  const globeSize = 820;
  ctx.save();
  ctx.beginPath();
  ctx.arc(canvas.width / 2, 390, globeSize / 2, 0, Math.PI * 2);
  ctx.clip();
  const crop = Math.min(source.width, source.height);
  ctx.drawImage(source, (source.width - crop) / 2, (source.height - crop) / 2, crop, crop, canvas.width / 2 - globeSize / 2, 390 - globeSize / 2, globeSize, globeSize);
  ctx.restore();

  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.font = "800 58px system-ui, sans-serif";
  ctx.fillText(person && !person.demo ? displayName(person) : city.name, canvas.width / 2, 895);
  ctx.font = "500 34px system-ui, sans-serif";
  ctx.fillStyle = "#bae6fd";
  ctx.fillText(`${city.name}, ${city.country}`, canvas.width / 2, 945);
  ctx.fillStyle = "#e2e8f0";
  ctx.font = "600 31px system-ui, sans-serif";
  const now = new Date();
  ctx.fillText(`${formatTimeInTimezone(city.timezone, now)} there · ${formatTimeInTimezone(userTimezone, now)} for you`, canvas.width / 2, 1002);
  ctx.fillStyle = "#fbbf24";
  ctx.font = "700 29px system-ui, sans-serif";
  wrapText(ctx, caption || defaultShareCaption(), canvas.width / 2, 1062, 880, 38);
  ctx.fillStyle = "#94a3b8";
  ctx.font = "600 24px system-ui, sans-serif";
  const linkText = $("shareLinkToggle").checked ? "Open this moment on your globe" : "Personal Planet";
  ctx.fillText(linkText, canvas.width / 2, 1265);
  ctx.fillStyle = "#38bdf8";
  ctx.fillText("Your people. Their time.", canvas.width / 2, 1302);

  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

function wrapText(ctx, text, x, y, maxWidth, lineHeight) {
  const words = String(text).split(/\s+/).filter(Boolean);
  let line = "";
  let currentY = y;
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, currentY);
      line = word;
      currentY += lineHeight;
    } else {
      line = test;
    }
  }
  if (line) ctx.fillText(line, x, currentY);
}

function defaultShareCaption() {
  const city = selectedCity();
  const person = selectedPerson();
  if (person && !person.demo) return `${person.name} is in ${city.name} right now`;
  return `A living globe moment in ${city.name}`;
}

let shareFormat = "postcard";
let recordedVideoBlob = null;
let shareRecorder = null;
let recordingShare = false;
let shareRecordFrame = 0;

function setShareVideoStatus(message) {
  $("shareVideoStatus").textContent = message;
}

function drawCover(ctx, source, x, y, width, height) {
  if (!source?.width || !source?.height) return;
  const sourceAspect = source.width / source.height;
  const targetAspect = width / height;
  let sx = 0;
  let sy = 0;
  let sw = source.width;
  let sh = source.height;
  if (sourceAspect > targetAspect) {
    sw = source.height * targetAspect;
    sx = (source.width - sw) / 2;
  } else {
    sh = source.width / targetAspect;
    sy = (source.height - sh) / 2;
  }
  ctx.drawImage(source, sx, sy, sw, sh, x, y, width, height);
}

function drawCompositeFrame() {
  const canvas = $("shareCompositeCanvas");
  const ctx = canvas.getContext("2d");
  renderer.render(scene, camera);

  const background = ctx.createLinearGradient(0, 0, 0, canvas.height);
  background.addColorStop(0, "#0b2c4f");
  background.addColorStop(0.55, "#07111f");
  background.addColorStop(1, "#020617");
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  drawCover(ctx, renderer.domElement, 0, 24, canvas.width, 896);

  // Skeleton-only PiP. The raw <video> element is deliberately never drawn.
  if (currentMode === "hand" && handController.isRunning) {
    const handCanvas = $("handCanvas");
    ctx.save();
    roundRect(ctx, 30, 676, 306, 230, 26);
    ctx.clip();
    ctx.fillStyle = "rgba(2, 6, 23, 0.58)";
    ctx.fillRect(30, 676, 306, 230);
    drawCover(ctx, handCanvas, 30, 676, 306, 230);
    ctx.restore();
    ctx.strokeStyle = "rgba(125, 211, 252, 0.75)";
    ctx.lineWidth = 3;
    roundRect(ctx, 30, 676, 306, 230, 26);
    ctx.stroke();
  }

  const captionGradient = ctx.createLinearGradient(0, 900, 0, canvas.height);
  captionGradient.addColorStop(0, "rgba(3, 10, 20, 0)");
  captionGradient.addColorStop(0.35, "rgba(3, 10, 20, 0.92)");
  captionGradient.addColorStop(1, "#020617");
  ctx.fillStyle = captionGradient;
  ctx.fillRect(0, 900, canvas.width, canvas.height - 900);

  const city = selectedCity();
  const person = selectedPerson();
  if (!city) return;
  const now = new Date();
  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.font = "800 52px system-ui, sans-serif";
  ctx.fillText(person && !person.demo ? displayName(person) : city.name, canvas.width / 2, 1012);
  ctx.font = "500 31px system-ui, sans-serif";
  ctx.fillStyle = "#bae6fd";
  ctx.fillText(`${city.name}, ${city.country}`, canvas.width / 2, 1056);
  ctx.fillStyle = "#e2e8f0";
  ctx.font = "600 28px system-ui, sans-serif";
  ctx.fillText(`${formatTimeInTimezone(city.timezone, now)} there · ${formatTimeInTimezone(userTimezone, now)} for you`, canvas.width / 2, 1098);
  ctx.fillStyle = "#fbbf24";
  ctx.font = "700 27px system-ui, sans-serif";
  wrapText(ctx, $("shareCaption").value || defaultShareCaption(), canvas.width / 2, 1148, 620, 34);
  ctx.fillStyle = "#94a3b8";
  ctx.font = "600 22px system-ui, sans-serif";
  ctx.fillText($("shareLinkToggle").checked ? "Open this moment on your globe" : "Personal Planet", canvas.width / 2, 1238);
  ctx.fillStyle = "#38bdf8";
  ctx.fillText("Your people. Their time.", canvas.width / 2, 1268);
}

function setShareFormat(format) {
  shareFormat = format === "video" ? "video" : "postcard";
  const isVideo = shareFormat === "video";
  document.querySelectorAll("[data-share-format]").forEach((button) => {
    const active = button.dataset.shareFormat === shareFormat;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", String(active));
    button.tabIndex = active ? 0 : -1;
  });
  $("sharePreview").hidden = isVideo;
  $("shareCompositeCanvas").hidden = !isVideo || Boolean(recordedVideoBlob);
  $("shareVideo").hidden = !isVideo || !recordedVideoBlob;
  $("shareVideoStatus").hidden = !isVideo;
  $("recordShareBtn").hidden = !isVideo;
  $("downloadShareBtn").textContent = isVideo ? (recordedVideoBlob ? "Download video" : "Record first") : "Download postcard";
  $("downloadShareBtn").disabled = isVideo && !recordedVideoBlob && !recordingShare;
  if (isVideo && !recordedVideoBlob && !recordingShare) {
    drawCompositeFrame();
    setShareVideoStatus("Tap Record 6s video, then perform your gesture. The dialog collapses while recording so the globe stays interactive.");
  }
}

function stopShareRecording() {
  if (shareRecorder && shareRecorder.state !== "inactive") shareRecorder.stop();
}

function recordShareVideo() {
  if (recordingShare) {
    stopShareRecording();
    return;
  }
  const canvas = $("shareCompositeCanvas");
  if (typeof MediaRecorder === "undefined" || typeof canvas.captureStream !== "function") {
    setShareVideoStatus("Video recording is not supported in this browser. Use the postcard format instead.");
    return;
  }
  const mimeCandidates = [
    "video/mp4;codecs=avc1",
    "video/mp4",
    "video/webm;codecs=vp9",
    "video/webm",
  ];
  const mimeType = mimeCandidates.find((candidate) => MediaRecorder.isTypeSupported(candidate));
  if (!mimeType) {
    setShareVideoStatus("No supported video format was found in this browser. Use the postcard format instead.");
    return;
  }

  recordedVideoBlob = null;
  const video = $("shareVideo");
  video.removeAttribute("src");
  video.load?.();
  setShareFormat("video");

  const stream = canvas.captureStream(30);
  const chunks = [];
  shareRecorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 5_000_000 });
  shareRecorder.ondataavailable = (event) => {
    if (event.data?.size) chunks.push(event.data);
  };
  shareRecorder.onstop = () => {
    recordingShare = false;
    cancelAnimationFrame(shareRecordFrame);
    $("recordingPill").hidden = true;
    const recordButton = $("recordShareBtn");
    recordButton.classList.remove("recording");
    recordButton.textContent = "Record 6s video";
    recordedVideoBlob = chunks.length ? new Blob(chunks, { type: mimeType }) : null;
    $("shareModal").hidden = false;
    if (recordedVideoBlob) {
      const url = URL.createObjectURL(recordedVideoBlob);
      if (video.dataset.url) URL.revokeObjectURL(video.dataset.url);
      video.dataset.url = url;
      video.src = url;
      setShareVideoStatus("Video ready. Download it or use Share… to send it to another app.");
    } else {
      setShareVideoStatus("Recording finished without frames. Try again or use the postcard format.");
    }
    setShareFormat("video");
  };

  recordingShare = true;
  $("recordShareBtn").classList.add("recording");
  $("recordShareBtn").textContent = "Recording… tap to stop";
  $("shareModal").hidden = true;
  $("recordingPill").hidden = false;
  closeSelectionSheet();
  drawCompositeFrame();
  shareRecorder.start(200);

  const startedAt = performance.now();
  const tick = (now) => {
    if (!recordingShare) return;
    drawCompositeFrame();
    const elapsed = now - startedAt;
    const remaining = Math.max(0, Math.ceil((6000 - elapsed) / 1000));
    $("recordingText").textContent = `Recording… ${remaining}s`;
    if (elapsed >= 6000) {
      stopShareRecording();
      return;
    }
    shareRecordFrame = requestAnimationFrame(tick);
  };
  shareRecordFrame = requestAnimationFrame(tick);
}

function videoExtensionForBlob(blob) {
  return blob?.type?.includes("mp4") ? "mp4" : "webm";
}

function downloadRecordedVideo() {
  if (!recordedVideoBlob) {
    toast("Record the 6-second video first.");
    return;
  }
  const city = selectedCity();
  const url = URL.createObjectURL(recordedVideoBlob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `personal-planet-${city.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.${videoExtensionForBlob(recordedVideoBlob)}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast("Video downloaded");
}

async function openShareModal() {
  const city = selectedCity();
  if (!city) return;
  recordedVideoBlob = null;
  $("shareVideo").removeAttribute("src");
  $("shareVideo").load?.();
  $("shareCaption").value = defaultShareCaption();
  $("shareModal").hidden = false;
  setShareFormat("postcard");
  await refreshSharePreview();
}

async function refreshSharePreview() {
  const blob = await makePostcardBlob($("shareCaption").value);
  if (!blob) return;
  const url = URL.createObjectURL(blob);
  const img = $("sharePreview");
  if (img.dataset.url) URL.revokeObjectURL(img.dataset.url);
  img.dataset.url = url;
  img.src = url;
  img._blob = blob;
}

async function downloadPostcard() {
  const blob = $("sharePreview")._blob || await makePostcardBlob($("shareCaption").value);
  if (!blob) return;
  const city = selectedCity();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `personal-planet-${city.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast("Postcard downloaded");
}

async function nativeShareMoment() {
  if (shareFormat === "video") {
    if (!recordedVideoBlob) {
      toast("Record the 6-second video first.");
      return;
    }
    const file = new File(
      [recordedVideoBlob],
      `personal-planet-moment.${videoExtensionForBlob(recordedVideoBlob)}`,
      { type: recordedVideoBlob.type || "video/webm" },
    );
    const text = `${$("shareCaption").value}\nYour people. Their time.`;
    try {
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: "Personal Planet moment", text });
      } else if (navigator.share) {
        await navigator.share({ title: "Personal Planet moment", text, url: window.location.href });
      } else {
        downloadRecordedVideo();
      }
    } catch {
      // User cancellation is not an error worth surfacing.
    }
    return;
  }
  await nativeSharePostcard();
}

async function nativeSharePostcard() {
  const blob = $("sharePreview")._blob || await makePostcardBlob($("shareCaption").value);
  if (!blob) return;
  const file = new File([blob], "personal-planet-moment.png", { type: "image/png" });
  const text = `${$("shareCaption").value}\nYour people. Their time.`;
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: "Personal Planet moment", text });
    } else if (navigator.share) {
      await navigator.share({ title: "Personal Planet moment", text, url: window.location.href });
    } else {
      await downloadPostcard();
    }
  } catch {
    // User cancellation is not an error worth surfacing.
  }
}

// ---------- Hand mode and tutorial ----------
const handController = new HandController({
  video: $("handVideo"),
  canvas: $("handCanvas"),
  onPose: (pose) => handleHandPose(pose),
  onStatus: (message) => { $("handStatus").textContent = message; },
});

let currentMode = "touch";
let preferredHandStyle = window.matchMedia?.("(pointer: coarse)")?.matches ? "one" : "two";
let tutorialActive = false;
let tutorialStepIndex = 0;
let tutorialStepStartedAt = 0;
let tutorialBaseline = null;
let previousPinchPoint = null;
let previousPinchSpan = 0;
let openSince = 0;
let fistSince = 0;
let learnedGestures = new Set(JSON.parse(localStorage.getItem(LEARNED_STORAGE_KEY) || "[]"));

function saveLearned() {
  localStorage.setItem(LEARNED_STORAGE_KEY, JSON.stringify([...learnedGestures]));
}

// Spin physics ported from controls.py: swipe velocity sets speed, holding
// the two-finger pose sustains it, and releasing lets it coast with friction.
let handSpinYaw = 0;
let handSpinPitch = 0;
let swipeAnchor = null;
let previousPinchLabel = null;
let handSummoned = false;
let summonArmed = false;
let summonBaselineSpan = 0;
let lastSpinPoseTime = -Infinity;
let summonPulseStart = 0;
let lastDebugUpdate = 0;

function coastHandSpinYaw(dt) {
  const result = coastYawSpeed(handSpinYaw, dt);
  handSpinYaw = result.speed;
  return result.displacement;
}

function coastHandSpinPitch(dt) {
  const result = coastPitchSpeed(handSpinPitch, dt);
  handSpinPitch = result.speed;
  return result.displacement;
}

function updateHandSpin(pointerHand, poseTime) {
  const pointer = pointerHand.indexCenter;
  lastSpinPoseTime = poseTime;
  if (!swipeAnchor || swipeAnchor.label !== pointerHand.label) {
    swipeAnchor = { label: pointerHand.label, x: pointer.x, y: pointer.y, time: poseTime };
    if (Math.abs(handSpinYaw) < 0.08) handSpinYaw = -1.2; // controls.py DEFAULT_SPIN_SPEED
    return;
  }

  // Exact acceptance window from controls.py _update_spin(): only accept a
  // horizontal swipe measured over 0 < dt <= 0.15s. Vertical speed uses the
  // same window. No smoothed-velocity fallback: that was a web invention
  // and made spin feel unpredictable.
  const dt = (poseTime - swipeAnchor.time) / 1000;
  const result = swipeVelocity(swipeAnchor, pointer, dt);
  let applied = false;
  if (result.spinYaw !== null) {
    handSpinYaw = result.spinYaw;
    applied = true;
  }
  if (result.spinPitch !== null) {
    handSpinPitch = result.spinPitch;
  }

  if (!applied && Math.abs(handSpinYaw) < 0.08 && Math.abs(handSpinPitch) < 0.08) {
    handSpinYaw = -1.2;
  }

  swipeAnchor = { label: pointerHand.label, x: pointer.x, y: pointer.y, time: poseTime };
}

function resetHandSpin() {
  handSpinYaw = 0;
  handSpinPitch = 0;
  swipeAnchor = null;
  previousPinchLabel = null;
  previousPinchPoint = null;
  previousPinchSpan = 0;
  lastSpinPoseTime = -Infinity;
}

function completeSummon() {
  if (handSummoned) return;
  handSummoned = true;
  summonArmed = false;
  summonBaselineSpan = 0;
  learnedGestures.add("summon");
  saveLearned();
  setGlobeVisible(true);
  summonPulseStart = performance.now();
}

function resetSummonState() {
  handSummoned = false;
  summonArmed = false;
  summonBaselineSpan = 0;
  lastSpinPoseTime = -Infinity;
}

function updateSummonState(pose) {
  if (handSummoned) return true;

  if (preferredHandStyle === "two") {
    const next = nextTwoHandSummon(
      { armed: summonArmed },
      pose.separation,
      Boolean(pose.twoPinch && pose.midpoint),
    );
    summonArmed = next.armed;
    if (next.summoned) completeSummon();
    return handSummoned;
  }

  const hand = pose.primary;
  const next = nextOneHandSummon(
    { armed: summonArmed, baselineSpan: summonBaselineSpan },
    hand?.span || 0,
    Boolean(hand?.pinch),
  );
  summonArmed = next.armed;
  summonBaselineSpan = next.baselineSpan;
  if (next.summoned) completeSummon();
  return handSummoned;
}

function resetHandDebug() {
  $("debugPose").textContent = "Camera off";
  $("debugPinch").textContent = "—";
  $("debugVelocity").textContent = "0.00, 0.00";
  $("debugSpin").textContent = "0.00, 0.00 rad/s";
  $("debugSummon").textContent = "Not summoned";
}

function updateHandDebug(pose) {
  const now = performance.now();
  if (now - lastDebugUpdate < 100) return;
  lastDebugUpdate = now;

  const hands = pose.hands || [];
  if (!hands.length) {
    $("debugPose").textContent = pose.stale ? "Stale bridge (<120ms)" : "No hand";
    $("debugPinch").textContent = "—";
    $("debugVelocity").textContent = "0.00, 0.00";
  } else {
    const poseFor = (hand) => hand.pinch ? "pinch" : hand.twoFingersUp ? "2-finger" : hand.open ? "open" : hand.fist ? "fist" : "hand";
    $("debugPose").textContent = hands.map((hand) => `${hand.label} ${poseFor(hand)}`).join(" · ");
    $("debugPinch").textContent = hands.map((hand) => `${hand.label} ${hand.pinchGap.toFixed(2)}`).join(" · ");
    const pointerHand = preferredHandStyle === "two"
      ? hands.find((hand) => hand.twoFingersUp && !hand.pinch)
      : hands.find((hand) => hand.twoFingersUp && !hand.pinch);
    const velocity = pointerHand?.pointerVelocity || hands[0]?.pointerVelocity || { x: 0, y: 0 };
    $("debugVelocity").textContent = `${velocity.x.toFixed(2)}, ${velocity.y.toFixed(2)}`;
  }
  $("debugSpin").textContent = `${handSpinYaw.toFixed(2)}, ${handSpinPitch.toFixed(2)} rad/s`;
  $("debugSummon").textContent = handSummoned
    ? "Summoned"
    : summonArmed
      ? (preferredHandStyle === "two" ? "Armed — pull apart" : "Armed — pull toward camera")
      : (preferredHandStyle === "two" ? "Waiting — pinches together (<0.18)" : "Waiting — pinch first");
}

function handSteps(style) {
  if (style === "two") {
    return [
      { id: "show", gesture: "show", title: "Show both hands", text: "Bring both hands inside the camera guide.", pose: "open" },
      { id: "pinch", gesture: "pinch", title: "Pinch with both hands", text: "Touch thumb and index finger on each hand.", pose: "pinch" },
      { id: "summon", gesture: "summon", title: "Pull apart to summon", text: "Pinches together… now pull your hands apart.", pose: "pinch" },
      { id: "move", gesture: "move", title: "Move and resize", text: "Keep both pinches and move hands apart or together.", pose: "pinch" },
      { id: "rotate", gesture: "rotate", title: "Pinch + two fingers up", text: "One hand pinches. Raise index and middle fingers on the other hand and swipe.", pose: "point" },
    ];
  }
  return [
    { id: "show", gesture: "show", title: "Show one hand", text: "Prop your phone up and place one hand inside the guide.", pose: "open" },
    { id: "pinch", gesture: "pinch", title: "Pinch", text: "Touch your thumb and index finger together.", pose: "pinch" },
    { id: "summon", gesture: "summon", title: "Pull toward you", text: "Keep the pinch and pull your hand toward the camera.", pose: "pinch" },
    { id: "move", gesture: "move", title: "Drag to move", text: "Keep pinching and drag your hand across the frame.", pose: "pinch" },
    { id: "rotate", gesture: "rotate", title: "Two fingers up — swipe", text: "Raise your index and middle fingers, then swipe left/right to spin or up/down to pitch.", pose: "point" },
  ];
}

function currentSteps() {
  return handSteps(preferredHandStyle);
}

function updateTutorialUI() {
  const steps = currentSteps();
  const step = steps[tutorialStepIndex];
  if (!step) return;
  $("tutorialStepLabel").textContent = `Step ${tutorialStepIndex + 1} of ${steps.length}`;
  $("tutorialTitle").textContent = step.title;
  $("tutorialText").textContent = step.text;
  $("ghostHand").dataset.pose = step.pose;
  $("ghostArrow").style.opacity = step.id === "summon" || step.id === "rotate" ? "1" : "0.25";
  $("tutorialDots").innerHTML = steps.map((_, index) => `
    <span class="${index < tutorialStepIndex ? "done" : index === tutorialStepIndex ? "current" : ""}"></span>
  `).join("");
  $("tutorialBadge").hidden = false;
}

function resetTutorialBaseline() {
  tutorialBaseline = null;
  tutorialStepStartedAt = performance.now();
}

function startTutorial(stepId = null) {
  tutorialActive = true;
  const steps = currentSteps();
  tutorialStepIndex = stepId ? Math.max(0, steps.findIndex((step) => step.id === stepId)) : 0;
  const resolvedStep = steps[tutorialStepIndex];
  if (resolvedStep?.id === "move" || resolvedStep?.id === "rotate") {
    completeSummon();
  } else if (resolvedStep?.id === "summon") {
    resetSummonState();
    setGlobeVisible(false);
  }
  resetTutorialBaseline();
  $("tutorialCard").hidden = false;
  updateTutorialUI();
  $("handStatus").textContent = "Follow the ghost hand. The step advances when your gesture is detected.";
}

function finishTutorial() {
  tutorialActive = false;
  completeSummon();
  localStorage.setItem(HAND_TUTORIAL_STORAGE_KEY, "1");
  $("tutorialBadge").hidden = true;
  $("tutorialTitle").textContent = "You control it now";
  $("tutorialText").textContent = "Pinch to move, push or pull to zoom, raise two fingers and swipe to spin. Open palm brings the globe back; a fist hides it.";
  $("tutorialStepLabel").textContent = "Tutorial complete";
  $("ghostHand").dataset.pose = "open";
  $("ghostHand").classList.add("success");
  setTimeout(() => $("ghostHand").classList.remove("success"), 1200);
  $("handStatus").textContent = "Camera stays on this device. skeleton sharing never includes your face by default.";
  toast("Hand mode ready — your globe is listening");
}

function setMode(mode) {
  currentMode = mode;
  $("touchModeBtn").classList.toggle("active", mode === "touch");
  $("handModeBtn").classList.toggle("active", mode === "hand");
  $("touchModeBtn").setAttribute("aria-selected", String(mode === "touch"));
  $("handModeBtn").setAttribute("aria-selected", String(mode === "hand"));
  $("touchModeBtn").tabIndex = mode === "touch" ? 0 : -1;
  $("handModeBtn").tabIndex = mode === "hand" ? 0 : -1;
  $("handPanel").hidden = mode !== "hand";

  if (mode === "touch") {
    $("handModeBtn").classList.remove("pulse");
    resetHandSpin();
    setGlobeVisible(true);
    if ($("cameraAutoOffToggle")?.checked) stopHandCamera(false);
  } else {
    $("handPanelTitle").textContent = preferredHandStyle === "one" ? "One-hand mode" : "Two-hand mode";
    $("handPanelText").textContent = preferredHandStyle === "one"
      ? "Prop your phone up, then show one hand. This mode is designed for phones."
      : "Sit back from your webcam so both hands fit in frame.";
    if (!handController.isRunning) {
      $("handStatus").textContent = "Tap Enable camera when you are ready. Nothing starts before that.";
    }
  }
}

async function enableHandCamera() {
  try {
    $("enableCameraBtn").disabled = true;
    await handController.start();
    resetSummonState();
    resetHandSpin();
    setGlobeVisible(false);
    const done = localStorage.getItem(HAND_TUTORIAL_STORAGE_KEY) === "1";
    if (!done) {
      startTutorial();
    } else {
      tutorialActive = false;
      $("tutorialCard").hidden = true;
      $("tutorialBadge").hidden = true;
      $("handStatus").textContent = preferredHandStyle === "two"
        ? "Camera on. Pinch both hands together, then pull apart to summon."
        : "Camera on. Pinch and pull toward the camera to summon.";
    }
  } catch (error) {
    $("handStatus").textContent = error?.name === "NotAllowedError"
      ? "Camera permission was denied. Touch mode still works perfectly."
      : error?.message || "Camera could not start. Touch mode still works perfectly.";
  } finally {
    $("enableCameraBtn").disabled = false;
  }
}

function stopHandCamera(showStatus = true) {
  handController.stop();
  if (showStatus) $("handStatus").textContent = "Camera is off.";
  previousPinchPoint = null;
  openSince = 0;
  fistSince = 0;
  resetHandSpin();
  resetSummonState();
  setGlobeVisible(true);
  resetHandDebug();
}

function moveGlobeCenter(dx, dy) {
  const rect = stage.getBoundingClientRect();
  const state = container._handOffset || { x: 0, y: 0 };
  state.x = THREE.MathUtils.clamp(state.x + dx * rect.width * 0.75, -170, 170);
  state.y = THREE.MathUtils.clamp(state.y + dy * rect.height * 0.75, -130, 130);
  container._handOffset = state;
  container.style.transform = `translate(${state.x}px, ${state.y}px)`;
}

function conditionForStep(step, pose) {
  if (!step || !pose) return false;
  const hands = pose.hands || [];

  if (preferredHandStyle === "two") {
    if (step.id === "show") return pose.count === 2;
    if (step.id === "pinch") return pose.twoPinch;
    if (step.id === "summon") {
      if (!pose.twoPinch) {
        tutorialBaseline = { armed: false };
        return false;
      }
      if (!tutorialBaseline) tutorialBaseline = { armed: false };
      if (pose.separation < 0.18) tutorialBaseline.armed = true;
      return tutorialBaseline.armed && pose.separation > 0.25;
    }
    if (step.id === "move") {
      if (!pose.twoPinch) return false;
      if (!tutorialBaseline) {
        tutorialBaseline = { separation: pose.separation, midpoint: { ...pose.midpoint }, at: performance.now() };
        return false;
      }
      const travelled = Math.hypot(pose.midpoint.x - tutorialBaseline.midpoint.x, pose.midpoint.y - tutorialBaseline.midpoint.y);
      return travelled > 0.10 || Math.abs(pose.separation - tutorialBaseline.separation) > 0.10;
    }
    if (step.id === "rotate") {
      const pointerHand = hands.find((hand) => hand.twoFingersUp && !hand.pinch);
      const pinchHand = hands.find((hand) => hand.pinch && hand.label !== pointerHand?.label);
      return Boolean(pointerHand && pinchHand && (Math.abs(pointerHand.pointerVelocity?.x || 0) > 0.08 || Math.abs(pointerHand.pointerVelocity?.y || 0) > 0.08));
    }
  } else {
    const hand = pose.primary;
    if (!hand) return false;
    if (step.id === "show") return pose.count >= 1;
    if (step.id === "pinch") return hand.pinch;
    if (step.id === "summon") {
      if (!hand.pinch) return false;
      if (!tutorialBaseline) {
        tutorialBaseline = { span: hand.span, pinchPoint: { ...hand.pinchPoint } };
        return false;
      }
      return hand.span > tutorialBaseline.span * 1.18;
    }
    if (step.id === "move") {
      if (!hand.pinch) return false;
      if (!tutorialBaseline) {
        tutorialBaseline = { pinchPoint: { ...hand.pinchPoint } };
        return false;
      }
      return Math.hypot(hand.pinchPoint.x - tutorialBaseline.pinchPoint.x, hand.pinchPoint.y - tutorialBaseline.pinchPoint.y) > 0.11;
    }
    if (step.id === "rotate") return hand.twoFingersUp && !hand.pinch && (Math.abs(hand.pointerVelocity?.x || 0) > 0.08 || Math.abs(hand.pointerVelocity?.y || 0) > 0.08);
  }
  return false;
}

function checkTutorial(pose) {
  if (!tutorialActive) return;
  const steps = currentSteps();
  const step = steps[tutorialStepIndex];
  if (!step) return;

  if (conditionForStep(step, pose)) {
    learnedGestures.add(step.gesture);
    learnedGestures.add(step.id);
    saveLearned();
    $("ghostHand").classList.add("success");
    tutorialStepIndex += 1;
    resetTutorialBaseline();
    setTimeout(() => $("ghostHand").classList.remove("success"), 350);
    if (tutorialStepIndex >= steps.length) finishTutorial();
    else updateTutorialUI();
  } else if (performance.now() - tutorialStepStartedAt > 7000) {
    $("handStatus").textContent = preferredHandStyle === "one"
      ? "Try again: keep your hand inside the dashed guide and move slowly. You can skip anytime."
      : "Try again: sit back, keep both hands in frame, and move slowly. You can skip anytime.";
  }
}

function applyHandControls(pose) {
  const now = performance.now();
  const hands = pose.hands || [];

  updateSummonState(pose);
  if (!handSummoned) {
    swipeAnchor = null;
    return;
  }

  if (pose.anyFist && !pose.anyPinch) {
    if (!fistSince) fistSince = now;
    if (now - fistSince > 800) {
      setGlobeVisible(false);
      resetHandSpin();
    }
  } else {
    fistSince = 0;
  }

  if (pose.anyOpen && !pose.anyPinch) {
    if (!openSince) openSince = now;
    if (now - openSince > 800) setGlobeVisible(true);
  } else {
    openSince = 0;
  }

  if (preferredHandStyle === "two") {
    if (pose.twoPinch && pose.midpoint) {
      if (previousPinchPoint && previousPinchLabel === "two") {
        moveGlobeCenter(pose.midpoint.x - previousPinchPoint.x, pose.midpoint.y - previousPinchPoint.y);
      }
      if (!previousPinchSpan) {
        previousPinchSpan = pose.separation || 0.001;
      } else if (pose.separation) {
        const ratio = pose.separation / previousPinchSpan;
        if (ratio > 1.02 || ratio < 0.98) {
          zoomGlobeBy(THREE.MathUtils.clamp(ratio, 0.94, 1.06));
        }
        // Update the baseline every frame. The first web version never did,
        // so it repeatedly applied the same zoom ratio and felt drift-prone.
        previousPinchSpan = previousPinchSpan * 0.72 + pose.separation * 0.28;
      }
      previousPinchPoint = { ...pose.midpoint };
      previousPinchLabel = "two";
    } else if (previousPinchLabel === "two") {
      previousPinchPoint = null;
      previousPinchSpan = 0;
      previousPinchLabel = null;
    }

    const pointerHand = hands.find((hand) => hand.twoFingersUp && !hand.pinch);
    const pinchHand = hands.find((hand) => hand.pinch && hand.label !== pointerHand?.label);
    if (pointerHand && pinchHand) {
      updateHandSpin(pointerHand, pose.time);
    } else if (!(now - lastSpinPoseTime <= 200 && hands.some((hand) => hand.pinch))) {
      swipeAnchor = null;
    }
    return;
  }

  const hand = pose.primary;
  if (!hand) {
    previousPinchPoint = null;
    previousPinchSpan = 0;
    previousPinchLabel = null;
    swipeAnchor = null;
    return;
  }

  if (hand.pinch) {
    if (previousPinchPoint && previousPinchLabel === hand.label) {
      moveGlobeCenter(hand.pinchPoint.x - previousPinchPoint.x, hand.pinchPoint.y - previousPinchPoint.y);
    }
    if (!previousPinchSpan || previousPinchLabel !== hand.label) {
      previousPinchSpan = hand.span;
    } else {
      const ratio = hand.span / previousPinchSpan;
      if (ratio > 1.02 || ratio < 0.98) {
        zoomGlobeBy(THREE.MathUtils.clamp(ratio, 0.94, 1.06));
      }
      previousPinchSpan = previousPinchSpan * 0.72 + hand.span * 0.28;
    }
    previousPinchPoint = { ...hand.pinchPoint };
    previousPinchLabel = hand.label;
  } else if (previousPinchLabel === hand.label) {
    previousPinchPoint = null;
    previousPinchSpan = 0;
    previousPinchLabel = null;
  }

  if (hand.twoFingersUp && !hand.pinch) {
    updateHandSpin(hand, pose.time);
  } else if (!(now - lastSpinPoseTime <= 200 && hand.pinch)) {
    swipeAnchor = null;
  }
}

function handleHandPose(pose) {
  checkTutorial(pose);
  applyHandControls(pose);
  updateHandDebug(pose);
}

// ---------- Cheat sheet ----------
const CHEAT_CONTENT = {
  one: [
    ["show", "Show hand", "Open palm inside the guide brings the globe back."],
    ["pinch", "Pinch", "Thumb + index together grabs the globe."],
    ["summon", "Summon", "Pinch and pull toward the camera."],
    ["move", "Move", "Pinch and drag."],
    ["rotate", "Spin", "Raise index + middle fingers and swipe; flick to coast."],
    ["pause", "Pause / hide", "Hold a fist for about a second to hide the globe."],
  ],
  two: [
    ["show", "Show both hands", "Both hands in frame starts desktop hand mode."],
    ["pinch", "Pinch both", "Pinch with both hands."],
    ["summon", "Summon", "Pinches together, then pull apart."],
    ["move", "Move + resize", "Move both pinches; separate or bring together to resize."],
    ["rotate", "Spin", "One hand pinches; the other raises index + middle and swipes."],
    ["pause", "Hide globe", "Hold a fist for about a second."],
  ],
  touch: [
    ["spin", "Spin", "Drag one finger or mouse."],
    ["zoom", "Zoom", "Pinch, scroll, or use the globe pinch gesture."],
    ["fly", "Fly to a city", "Tap a pin, then choose Fly there."],
    ["people", "Your people", "Open People to jump by local time."],
    ["share", "Share", "Create a postcard from the current moment."],
    ["hand", "Hand mode", "Use the Hand toggle when your phone is propped up."],
  ],
};

let cheatStyle = preferredHandStyle;
function renderCheatSheet() {
  document.querySelectorAll(".cheat-tab").forEach((tab) => {
    const active = tab.dataset.style === cheatStyle;
    tab.classList.toggle("active", active);
    tab.setAttribute("aria-selected", String(active));
    tab.tabIndex = active ? 0 : -1;
  });
  const icons = { show: "✋", pinch: "◎", summon: "↗", move: "↔", rotate: "⟳", pause: "❚❚", spin: "↔", zoom: "＋", fly: "➤", people: "◎", share: "↗", hand: "✋" };
  $("cheatGrid").innerHTML = CHEAT_CONTENT[cheatStyle].map(([id, title, text]) => {
    const learned = learnedGestures.has(id);
    return `
      <article class="cheat-item">
        <div class="cheat-icon" aria-hidden="true">${icons[id] || "•"}</div>
        <div><strong>${title}</strong><p>${text}</p></div>
        <div>${learned ? '<span class="cheat-learned">Learned</span>' : `<button type="button" class="secondary-btn small" data-try-gesture="${id}">Try</button>`}</div>
      </article>`;
  }).join("");
  document.querySelectorAll("[data-try-gesture]").forEach((button) => {
    button.addEventListener("click", async () => {
      const gesture = button.dataset.tryGesture;
      $("cheatSheet").hidden = true;
      if (cheatStyle === "touch") {
        setMode("touch");
        toast("Touch gestures are on the globe now — drag, pinch, tap a pin.");
        return;
      }
      preferredHandStyle = cheatStyle;
      setMode("hand");
      if (!handController.isRunning) await enableHandCamera();
      startTutorial(["show", "pinch", "summon", "move", "rotate"].includes(gesture) ? gesture : "show");
    });
  });
}

// ---------- UI wiring ----------
function updateHomeChip() {
  const chip = $("homeChip");
  const confirmed = localStorage.getItem(HOME_CONFIRMED_KEY) === "1";
  if (!HOME_CITY || confirmed) {
    chip.hidden = true;
    return;
  }
  chip.hidden = false;
  chip.textContent = `You seem to be around ${HOME_CITY.name} time (${timezoneAbbreviation(userTimezone)}) — right?`;
}

const MODAL_SELECTOR = ".modal-backdrop";

function visibleModalElement() {
  return [...document.querySelectorAll(MODAL_SELECTOR)].filter((modal) => !modal.hidden).pop() || null;
}

function modalFocusable(modal) {
  return [...modal.querySelectorAll(
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
  )].filter((element) => element.offsetParent !== null);
}

function setupModalFocusManagement() {
  const triggers = new WeakMap();
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type !== "attributes" || mutation.attributeName !== "hidden") continue;
      const modal = mutation.target;
      if (!(modal instanceof HTMLElement) || !modal.matches(MODAL_SELECTOR)) continue;
      if (!modal.hidden) {
        if (!triggers.has(modal)) triggers.set(modal, document.activeElement);
        const card = modal.querySelector(".modal-card");
        if (card && !card.hasAttribute("tabindex")) card.setAttribute("tabindex", "-1");
        setTimeout(() => {
          const first = modalFocusable(modal)[0];
          (first || card)?.focus?.();
        }, 40);
      } else {
        const trigger = triggers.get(modal);
        triggers.delete(modal);
        if (trigger && trigger.isConnected && trigger.offsetParent !== null) {
          trigger.focus?.();
        } else {
          $("peopleBtn")?.focus?.();
        }
      }
    }
  });
  document.querySelectorAll(MODAL_SELECTOR).forEach((modal) => {
    observer.observe(modal, { attributes: true, attributeFilter: ["hidden"] });
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Tab") return;
    const modal = visibleModalElement();
    if (!modal) return;
    const items = modalFocusable(modal);
    if (!items.length) {
      event.preventDefault();
      modal.querySelector(".modal-card")?.focus?.();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !modal.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !modal.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  });
}

function setupTablists() {
  document.querySelectorAll('[role="tablist"]').forEach((list) => {
    list.addEventListener("keydown", (event) => {
      const tabs = [...list.querySelectorAll('[role="tab"]')].filter(
        (tab) => !tab.disabled && !tab.hidden && !tab.closest("[hidden]"),
      );
      const index = tabs.indexOf(document.activeElement);
      if (index === -1) return;
      let next = null;
      if (event.key === "ArrowRight" || event.key === "ArrowDown") next = tabs[(index + 1) % tabs.length];
      else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = tabs[(index - 1 + tabs.length) % tabs.length];
      else if (event.key === "Home") next = tabs[0];
      else if (event.key === "End") next = tabs[tabs.length - 1];
      if (!next) return;
      event.preventDefault();
      next.focus();
      next.click();
    });
  });
}

function wireUI() {
  setupModalFocusManagement();
  setupTablists();
  $("selectionLauncher").addEventListener("click", toggleSelectionSheet);
  $("closeSelectionBtn").addEventListener("click", closeSelectionSheet);
  $("touchModeBtn").addEventListener("click", () => setMode("touch"));
  $("handModeBtn").addEventListener("click", () => setMode("hand"));
  $("handCloseBtn").addEventListener("click", () => setMode("touch"));
  $("enableCameraBtn").addEventListener("click", enableHandCamera);
  $("stopCameraBtn").addEventListener("click", () => stopHandCamera(true));
  $("tutorialSkipBtn").addEventListener("click", () => {
    finishTutorial();
    $("handStatus").textContent = "Tutorial skipped. Use the Gestures button anytime.";
  });
  $("cheatSheetBtn").addEventListener("click", () => {
    cheatStyle = preferredHandStyle;
    $("cheatSheet").hidden = false;
    renderCheatSheet();
  });
  $("closeCheatSheetBtn").addEventListener("click", () => { $("cheatSheet").hidden = true; });
  document.querySelectorAll(".cheat-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      cheatStyle = tab.dataset.style;
      if (cheatStyle === "one" || cheatStyle === "two") {
        const activeStep = currentSteps()[tutorialStepIndex];
        preferredHandStyle = cheatStyle;
        if (currentMode === "hand") {
          setMode("hand");
          if (tutorialActive) startTutorial(activeStep?.id || "show");
        }
      }
      renderCheatSheet();
    });
  });

  $("layersBtn").addEventListener("click", () => {
    const panel = $("layersPanel");
    panel.hidden = !panel.hidden;
    $("layersBtn").setAttribute("aria-expanded", String(!panel.hidden));
  });
  $("closeLayersBtn").addEventListener("click", () => {
    $("layersPanel").hidden = true;
    $("layersBtn").setAttribute("aria-expanded", "false");
  });
  for (const [key, id] of Object.entries({
    borders: "layerBorders",
    cities: "layerCities",
    routes: "layerRoutes",
    clouds: "layerClouds",
    stars: "layerStars",
    pulse: "layerPulse",
  })) {
    $(id)?.addEventListener("change", (event) => {
      layers[key] = event.target.checked;
      applyLayers();
      if (key === "pulse" && event.target.checked) loadPulseLayer(pulseLayer, true);
    });
  }
  document.querySelectorAll("[data-pulse-layer]").forEach((button) => {
    button.addEventListener("click", () => {
      pulseLayer = button.dataset.pulseLayer;
      updatePulseTabs();
      closePulseEvent();
      loadPulseLayer(pulseLayer);
    });
  });
  $("pulseRefreshBtn")?.addEventListener("click", () => loadPulseLayer(pulseLayer, true));
  $("closePulseBtn")?.addEventListener("click", () => closePulseEvent());

  $("peopleBtn").addEventListener("click", () => {
    renderPeople();
    $("peopleDrawer").hidden = false;
  });
  $("closePeopleBtn").addEventListener("click", () => { $("peopleDrawer").hidden = true; });
  $("openSharedBtn")?.addEventListener("click", () => {
    $("peopleDrawer").hidden = true;
    openSharedModal();
  });
  $("closeSharedBtn")?.addEventListener("click", () => { $("sharedModal").hidden = true; });
  $("createSharedForm")?.addEventListener("submit", createSharedGlobe);
  $("sharedPreviewBtn")?.addEventListener("click", previewSharedInvite);
  $("sharedJoinBtn")?.addEventListener("click", joinSharedGlobe);
  $("sharedSavePinBtn")?.addEventListener("click", saveMySharedPin);
  $("sharedGlobeList")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-shared-action]");
    if (button) handleSharedListAction(button.dataset.sharedAction, button.dataset.globeId);
  });
  $("sharedMembersList")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-shared-member]");
    if (!button) return;
    highlightedSharedMemberId = button.dataset.sharedMember;
    const member = sharedMembers.find((candidate) => candidate.id === highlightedSharedMemberId);
    renderSharedLists();
    const activeEntry = sharedEntry(activeSharedGlobeId);
    // Owners need to keep the modal open to manage the selected member.
    if (member?.latitude !== null && member?.latitude !== undefined && activeEntry?.role !== "owner") {
      flyToCity({ latitude: member.latitude, longitude: member.longitude });
      $("sharedModal").hidden = true;
    }
  });
  $("sharedRemoveMemberBtn")?.addEventListener("click", () => {
    if (activeSharedGlobeId) handleSharedListAction("remove-member", activeSharedGlobeId);
  });
  $("peopleSearch").addEventListener("input", renderPeople);
  $("presentationToggle").checked = presentationMode;
  $("presentationToggle").addEventListener("change", (event) => {
    presentationMode = event.target.checked;
    localStorage.setItem(PRESENTATION_STORAGE_KEY, presentationMode ? "1" : "0");
    renderSelection();
    renderPeople();
    rebuildMarkers();
  });

  $("galleryPrevBtn").addEventListener("click", () => advanceGallery(-1));
  $("galleryNextBtn").addEventListener("click", () => advanceGallery(1));

  $("flyBtn").addEventListener("click", () => flyToCity(selectedCity()));
  $("missionBtn")?.addEventListener("click", () => activateMission());
  $("missionNextBtn")?.addEventListener("click", () => activateMission());
  $("missionPrevBtn")?.addEventListener("click", () => {
    if (missionActive && missionStopIndex > 0) {
      missionStopIndex -= 1;
      visitMissionStop();
    }
  });
  $("missionEndBtn")?.addEventListener("click", stopMission);
  $("missionMinimizeBtn")?.addEventListener("click", minimizeMission);
  $("missionRestoreBtn")?.addEventListener("click", restoreMission);
  $("editPersonBtn").addEventListener("click", () => {
    const person = selectedPerson();
    if (!person) return;
    if (person.demo) {
      openPersonModal({ mode: "add", preselectCity: DEMO_CITY });
      $("personName").value = "Mom";
    } else {
      openPersonModal({ mode: "edit", person });
    }
  });
  $("addPersonFromSelectionBtn").addEventListener("click", () => {
    openPersonModal({ mode: "add", preselectCity: selectedCity() });
  });
  $("addPersonBtn").addEventListener("click", () => {
    $("peopleDrawer").hidden = true;
    openPersonModal({ mode: "add" });
  });
  $("inviteBtn").addEventListener("click", async () => {
    const person = selectedPerson();
    if (person && !person.demo) await createInviteForPerson(person);
  });

  $("shareBtn").addEventListener("click", openShareModal);
  $("closeShareBtn").addEventListener("click", () => {
    stopShareRecording();
    $("shareModal").hidden = true;
  });
  document.querySelectorAll("[data-share-format]").forEach((button) => {
    button.addEventListener("click", () => {
      setShareFormat(button.dataset.shareFormat);
      if (button.dataset.shareFormat === "postcard") refreshSharePreview().catch(() => undefined);
    });
  });
  $("recordShareBtn")?.addEventListener("click", recordShareVideo);
  $("stopRecordingBtn")?.addEventListener("click", stopShareRecording);
  $("shareCaption").addEventListener("input", () => {
    if (shareFormat === "video") {
      if (!recordingShare && !recordedVideoBlob) drawCompositeFrame();
    } else {
      refreshSharePreview().catch(() => undefined);
    }
  });
  $("sharePhotoToggle").addEventListener("change", () => {
    if (shareFormat === "postcard") refreshSharePreview().catch(() => undefined);
  });
  $("shareLinkToggle")?.addEventListener("change", () => {
    if (shareFormat === "video" && !recordingShare && !recordedVideoBlob) drawCompositeFrame();
  });
  $("downloadShareBtn").addEventListener("click", () => {
    if (shareFormat === "video") downloadRecordedVideo();
    else downloadPostcard();
  });
  $("nativeShareBtn").addEventListener("click", nativeShareMoment);

  $("homeChip").addEventListener("click", () => {
    localStorage.setItem(HOME_CONFIRMED_KEY, "1");
    updateHomeChip();
    rebuildMarkers();
    toast(`Home confirmed around ${HOME_CITY.name}`);
  });

  $("personForm").addEventListener("submit", savePerson);
  $("personCancelBtn").addEventListener("click", closePersonModal);
  $("closePersonModalBtn").addEventListener("click", closePersonModal);
  $("citySearch").addEventListener("input", renderCityResultsForInputs);
  $("travelCitySearch").addEventListener("input", renderCityResultsForInputs);
  $("pickCityBtn").addEventListener("click", () => {
    pendingCityPick = true;
    $("personModal").hidden = true;
    $("peopleDrawer").hidden = true;
    toast("Tap a city on the globe to place this pin.");
  });
  $("archivePersonBtn").addEventListener("click", () => {
    const person = people.find((candidate) => candidate.id === modalState.editingId);
    if (!person) return;
    person.archived = true;
    savePeople();
    closePersonModal();
    selected = { type: "demo", personId: DEMO_PERSON.id, cityKeyValue: null };
    renderSelection();
    rebuildMarkers();
    renderPeople();
    toast(`${person.name} archived — you can restore them later from your data.`);
  });
  $("removePersonBtn").addEventListener("click", () => {
    const person = people.find((candidate) => candidate.id === modalState.editingId);
    if (!person) return;
    if (!window.confirm(`Remove ${person.name} from ${homeCity(person).name}? This cannot be undone.`)) return;
    people = people.filter((candidate) => candidate.id !== person.id);
    savePeople();
    closePersonModal();
    selected = { type: "demo", personId: DEMO_PERSON.id, cityKeyValue: null };
    renderSelection();
    rebuildMarkers();
    renderPeople();
    toast(`${person.name} removed`);
  });

  const invitePayload = currentInvitePayload();
  if (invitePayload) {
    $("inviteBanner").hidden = false;
    $("inviteTitle").textContent = invitePayload.label ? `${invitePayload.label} invited you to add your pin` : "Someone invited you to add your pin";
    $("inviteAcceptBtn").addEventListener("click", () => {
      $("inviteBanner").hidden = true;
      openPersonModal({ mode: "invite", invitePayload });
    });
    $("inviteCloseBtn").addEventListener("click", () => { $("inviteBanner").hidden = true; });
  }

  document.addEventListener("keydown", (event) => {
    if (event.target?.matches?.("input, textarea, select")) return;
    const key = event.key?.toLowerCase();
    if (key === "e") activateMission();
    else if (key === "n") nextMissionStop();
    else if (key === "x") stopMission();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closePulseEvent();
      if (missionActive || missionCompleted) stopMission();
      $("personModal").hidden = true;
      $("cheatSheet").hidden = true;
      $("shareModal").hidden = true;
      $("sharedModal").hidden = true;
      $("peopleDrawer").hidden = true;
      $("layersPanel").hidden = true;
      $("layersBtn").setAttribute("aria-expanded", "false");
      closeSelectionSheet();
    }
  });

  window.addEventListener("beforeunload", () => stopHandCamera(false));
}

// ---------- PWA: offline shell + install prompt ----------
let deferredInstallPrompt = null;

function registerServiceWorker() {
  if (!("serviceWorker" in navigator) || !window.isSecureContext) return;
  const register = () => {
    navigator.serviceWorker
      .register("./sw.js", { scope: "./", updateViaCache: "none" })
      .then((registration) => {
        registration.addEventListener("updatefound", () => {
          const installing = registration.installing;
          if (!installing) return;
          installing.addEventListener("statechange", () => {
            if (installing.state === "installed" && navigator.serviceWorker.controller) {
              toast("New version ready — reopen the app to update");
            }
          });
        });
      })
      .catch(() => undefined);
  };
  if (document.readyState === "complete") register();
  else window.addEventListener("load", register, { once: true });
}

function wirePwa() {
  registerServiceWorker();

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    const button = $("installAppBtn");
    if (button) button.hidden = false;
  });

  $("installAppBtn")?.addEventListener("click", async () => {
    if (!deferredInstallPrompt) return;
    const promptEvent = deferredInstallPrompt;
    deferredInstallPrompt = null;
    $("installAppBtn").hidden = true;
    promptEvent.prompt();
    try {
      const choice = await promptEvent.userChoice;
      if (choice?.outcome === "accepted") toast("Installing Personal Planet…");
      else toast("You can install anytime from your browser menu");
    } catch {
      // Prompt was dismissed or is no longer available.
    }
  });

  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    $("installAppBtn").hidden = true;
    toast("Personal Planet installed");
  });

  const updateOfflineState = (offline) => {
    const banner = $("connectionBanner");
    if (banner) banner.hidden = !offline;
  };
  updateOfflineState(!navigator.onLine);

  window.addEventListener("offline", () => {
    updateOfflineState(true);
    toast("You're offline — saved people and the globe still work");
  });
  window.addEventListener("online", () => {
    updateOfflineState(false);
    toast("Back online — refreshing live data");
    const city = selectedCity();
    if (city) {
      const meta = $("selectionMeta");
      if (meta) delete meta.dataset.cityKey;
      updateWeatherForSelection(city);
    }
    if (layers.pulse) loadPulseLayer(pulseLayer, true);
    if (activeSharedGlobeId && sharedEntry(activeSharedGlobeId)) {
      refreshSharedGlobe(activeSharedGlobeId, { silent: true }).catch(() => undefined);
    }
  });
}

// ---------- Initialise ----------
wireUI();
wirePwa();
populateSharedCityList();
startSharedPolling();
if (pendingSharedInvite) {
  $("sharedInviteInput").value = window.location.hash;
  openSharedModal();
  previewSharedInvite();
} else if (activeSharedGlobeId && sharedEntry(activeSharedGlobeId)) {
  refreshSharedGlobe(activeSharedGlobeId).catch(() => undefined);
}
buildCuratedMarkers();
buildRoutes();
applyLayers();
if (layers.pulse) loadPulseLayer(pulseLayer);
setInterval(() => {
  if (layers.pulse) loadPulseLayer(pulseLayer);
}, 60000);
buildBorders();
loadGalleryCatalog();
rebuildMarkers();
renderSelection();
renderPeople();
renderMissionCard();
updateHomeChip();
cheatStyle = preferredHandStyle;
earthGroup.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -1.1);
animate();

if (!localStorage.getItem(HAND_TUTORIAL_STORAGE_KEY)) {
  setTimeout(() => $("handModeBtn").classList.add("pulse"), 2500);
}
