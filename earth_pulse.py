"""Optional public-data clients for the Earth Pulse globe overlays."""

from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import datetime, timezone
import json
import math
from urllib.request import Request, urlopen

from geography import CITIES


USGS_URL = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson"
EONET_URL = "https://eonet.gsfc.nasa.gov/api/v3/events/geojson?category=wildfires&status=open&days=14&limit=300"
OPEN_METEO_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"
REFRESH_SECONDS = {"earthquakes": 60, "wildfires": 15 * 60, "air_quality": 30 * 60}
LAYER_LABELS = {
    "earthquakes": "QUAKES",
    "wildfires": "FIRES",
    "air_quality": "AIR QUALITY",
}
LAYER_SOURCES = {
    "earthquakes": "USGS · M2.5+ past day",
    "wildfires": "NASA EONET · open wildfire events",
    "air_quality": "Open-Meteo / CAMS · model estimate",
}


@dataclass(frozen=True)
class PulseEvent:
    """One geographic record ready for map projection and a detail card."""

    id: str
    layer: str
    title: str
    latitude: float
    longitude: float
    detail: str
    observed_at: str = ""
    source: str = ""
    url: str = ""
    value: float | None = None
    unit: str = ""


def _number(value):
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def parse_earthquakes(payload):
    """Parse USGS's past-day M2.5+ GeoJSON summary into globe events."""
    events = []
    for feature in payload.get("features", []):
        properties = feature.get("properties") or {}
        geometry = feature.get("geometry") or {}
        coordinates = geometry.get("coordinates") or []
        if geometry.get("type") != "Point" or len(coordinates) < 2:
            continue
        longitude, latitude = _number(coordinates[0]), _number(coordinates[1])
        magnitude = _number(properties.get("mag"))
        if longitude is None or latitude is None or magnitude is None:
            continue
        depth = _number(coordinates[2]) if len(coordinates) > 2 else None
        place = str(properties.get("place") or "Unknown location")
        detail = f"M {magnitude:.1f} · {place}"
        if depth is not None:
            detail += f" · {depth:g} km deep"
        timestamp = properties.get("time")
        if timestamp is not None:
            observed = datetime.fromtimestamp(float(timestamp) / 1000, timezone.utc)
            observed_at = observed.strftime("%Y-%m-%d %H:%M UTC")
        else:
            observed_at = ""
        events.append(PulseEvent(
            id=str(feature.get("id") or properties.get("code") or len(events)),
            layer="earthquakes", title=place, latitude=latitude,
            longitude=longitude, detail=detail, observed_at=observed_at,
            source="USGS", url=str(properties.get("url") or ""),
            value=magnitude, unit="M",
        ))
    return events


def _coordinate_pairs(value):
    """Yield coordinate pairs from any GeoJSON geometry nesting depth."""
    if not isinstance(value, (list, tuple)):
        return
    if len(value) >= 2 and all(isinstance(item, (int, float)) for item in value[:2]):
        yield float(value[0]), float(value[1])
        return
    for child in value:
        yield from _coordinate_pairs(child)


def _spherical_centroid(coordinates):
    pairs = list(_coordinate_pairs(coordinates))
    if not pairs:
        return None
    vectors = []
    for longitude, latitude in pairs:
        lon, lat = math.radians(longitude), math.radians(latitude)
        vectors.append((math.cos(lat) * math.cos(lon),
                        math.cos(lat) * math.sin(lon), math.sin(lat)))
    x = sum(point[0] for point in vectors)
    y = sum(point[1] for point in vectors)
    z = sum(point[2] for point in vectors)
    if math.sqrt(x * x + y * y + z * z) < 1e-9:
        longitude, latitude = pairs[0]
        return latitude, longitude
    return math.degrees(math.atan2(z, math.hypot(x, y))), math.degrees(math.atan2(y, x))


def parse_wildfires(payload):
    """Parse NASA EONET open wildfire GeoJSON as curated event markers."""
    events = []
    for feature in payload.get("features", []):
        properties = feature.get("properties") or {}
        geometry = feature.get("geometry") or {}
        center = _spherical_centroid(geometry.get("coordinates"))
        if center is None:
            continue
        latitude, longitude = center
        title = str(properties.get("title") or properties.get("eventTitle")
                     or feature.get("id") or "Wildfire event")
        date = str(properties.get("date") or properties.get("datetime") or "")
        event_id = str(properties.get("id") or feature.get("id") or len(events))
        detail = "NASA EONET curated active wildfire event"
        if properties.get("description"):
            detail = str(properties["description"])
        events.append(PulseEvent(
            id=event_id, layer="wildfires", title=title,
            latitude=latitude, longitude=longitude, detail=detail,
            observed_at=date, source="NASA EONET",
            url=str(properties.get("link") or
                    f"https://eonet.gsfc.nasa.gov/api/v3/events/{event_id}"),
        ))
    return events


def parse_air_quality(payload, cities=CITIES):
    """Parse Open-Meteo/CAMS model values at the project's mapped cities."""
    locations = payload if isinstance(payload, list) else [payload]
    events = []
    for city, location in zip(cities, locations):
        current = location.get("current") or {}
        pm25 = _number(current.get("pm2_5"))
        pm10 = _number(current.get("pm10"))
        eu_aqi = _number(current.get("european_aqi"))
        us_aqi = _number(current.get("us_aqi"))
        value = eu_aqi if eu_aqi is not None else us_aqi
        if pm25 is None and pm10 is None and value is None:
            continue
        pieces = []
        if value is not None:
            pieces.append(f"{'EU' if eu_aqi is not None else 'US'} AQI {value:.0f}")
        if pm25 is not None:
            pieces.append(f"PM2.5 {pm25:.1f} µg/m³")
        if pm10 is not None:
            pieces.append(f"PM10 {pm10:.1f} µg/m³")
        events.append(PulseEvent(
            id=f"air:{city.name}", layer="air_quality", title=city.name,
            latitude=float(city.latitude), longitude=float(city.longitude),
            detail=" · ".join(pieces),
            observed_at=str(current.get("time") or "model time unavailable"),
            source="Open-Meteo / CAMS model", value=value,
            unit="AQI" if value is not None else "µg/m³",
            url="https://open-meteo.com/en/docs/air-quality-api",
        ))
    return events


def _get_json(url, timeout=10):
    request = Request(url, headers={"User-Agent": "HandOrbit-EarthPulse/1.0"})
    with urlopen(request, timeout=timeout) as response:
        return json.loads(response.read().decode("utf-8"))


def fetch_earthquakes():
    return parse_earthquakes(_get_json(USGS_URL))


def fetch_wildfires():
    return parse_wildfires(_get_json(EONET_URL))


def fetch_air_quality(cities=CITIES):
    from urllib.parse import urlencode

    query = urlencode({
        "latitude": ",".join(f"{city.latitude:.4f}" for city in cities),
        "longitude": ",".join(f"{city.longitude:.4f}" for city in cities),
        "current": "pm2_5,pm10,us_aqi,european_aqi",
        "timezone": "auto",
        "forecast_days": 1,
    })
    return parse_air_quality(_get_json(f"{OPEN_METEO_URL}?{query}"), cities)


FETCHERS = {
    "earthquakes": fetch_earthquakes,
    "wildfires": fetch_wildfires,
    "air_quality": fetch_air_quality,
}


class EarthPulseClient:
    """Refresh the active layer off-thread and retain its last good snapshot."""

    def __init__(self, layer="earthquakes"):
        self.layer = layer if layer in FETCHERS else "earthquakes"
        self._executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="earth-pulse")
        self._future = None
        self._future_layer = None
        self._last_request = {}
        self.events_by_layer = {name: [] for name in FETCHERS}
        self.updated_at = {}
        self.status_by_layer = {
            name: f"{LAYER_LABELS[name].title()} not loaded (press I)" for name in FETCHERS
        }
        self.selected_event_id = None

    @property
    def events(self):
        return self.events_by_layer[self.layer]

    @property
    def selected_event(self):
        return next((event for event in self.events
                     if event.id == self.selected_event_id), None)

    @property
    def status(self):
        return self.status_by_layer[self.layer]

    @property
    def updated_label(self):
        updated = self.updated_at.get(self.layer)
        return updated.strftime("%H:%M UTC") if updated else "not yet updated"

    def set_layer(self, layer):
        if layer not in FETCHERS:
            raise ValueError(f"Unknown Earth Pulse layer: {layer}")
        self.layer = layer
        self.selected_event_id = None

    def refresh_if_due(self, now, force=False):
        """Poll completed requests and start due work without blocking the UI."""
        if self._future is not None and self._future.done():
            finished_layer = self._future_layer
            try:
                self.events_by_layer[finished_layer] = self._future.result()
                self.updated_at[finished_layer] = datetime.now(timezone.utc)
                self.status_by_layer[finished_layer] = (
                    f"{len(self.events_by_layer[finished_layer])} records loaded"
                )
                self.selected_event_id = None
            except Exception as exc:
                self.status_by_layer[finished_layer] = f"Unavailable · {type(exc).__name__}"
            self._future = None
            self._future_layer = None

        if self._future is not None:
            return
        interval = REFRESH_SECONDS[self.layer]
        last_request = self._last_request.get(self.layer, float("-inf"))
        if not force and now - last_request < interval:
            return
        self._last_request[self.layer] = now
        self.status_by_layer[self.layer] = "Fetching public data…"
        self._future_layer = self.layer
        self._future = self._executor.submit(FETCHERS[self.layer])

    def select_at(self, x, y, renderer, threshold=18.0):
        """Select the nearest visible Pulse marker at a mouse position."""
        view = getattr(renderer, "_last_view", None)
        if view is None:
            return None
        rotation, cx, cy, radius = view
        nearest, nearest_distance = None, float(threshold)
        for event in self.events:
            vector = renderer._geo_vector(event.latitude, event.longitude)
            point = renderer._geo_to_camera(vector, rotation)
            if point[2] <= 0:
                continue
            sx, sy = cx + point[0] * radius, cy - point[1] * radius
            distance = math.hypot(sx - x, sy - y)
            if distance < nearest_distance:
                nearest, nearest_distance = event, distance
        if nearest is not None:
            self.selected_event_id = nearest.id
        return nearest

    def close(self):
        self._executor.shutdown(wait=False, cancel_futures=True)
