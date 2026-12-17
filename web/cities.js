// City-level place data for Personal Planet.
// Places are deliberately city/region level: this project is not a live GPS tracker.

export const CITIES = [
  { name: "New Delhi", country: "India", latitude: 28.6139, longitude: 77.209, timezone: "Asia/Kolkata", photo: "new-delhi/red-fort-delhi.jpg", aliases: ["Delhi", "New Delhi"] },
  { name: "Mumbai", country: "India", latitude: 19.076, longitude: 72.8777, timezone: "Asia/Kolkata", photo: "mumbai/gateway-of-india-mumbai.jpg", aliases: ["Bombay", "Mumbai"] },
  { name: "Hyderabad", country: "India", latitude: 17.385, longitude: 78.4867, timezone: "Asia/Kolkata", photo: "hyderabad/charminar-hyderabad.jpg", aliases: ["Hyderabad"] },
  { name: "Bengaluru", country: "India", latitude: 12.9716, longitude: 77.5946, timezone: "Asia/Kolkata", aliases: ["Bangalore", "Bengaluru"] },
  { name: "Chennai", country: "India", latitude: 13.0827, longitude: 80.2707, timezone: "Asia/Kolkata", aliases: ["Madras", "Chennai"] },
  { name: "Kolkata", country: "India", latitude: 22.5726, longitude: 88.3639, timezone: "Asia/Kolkata", aliases: ["Calcutta", "Kolkata"] },
  { name: "Dubai", country: "United Arab Emirates", latitude: 25.2048, longitude: 55.2708, timezone: "Asia/Dubai", aliases: ["Dubai"] },
  { name: "Singapore", country: "Singapore", latitude: 1.3521, longitude: 103.8198, timezone: "Asia/Singapore", photo: "singapore/marina-bay-sands-singapore.jpg", aliases: ["Singapore"] },
  { name: "Bangkok", country: "Thailand", latitude: 13.7563, longitude: 100.5018, timezone: "Asia/Bangkok", aliases: ["Bangkok"] },
  { name: "Jakarta", country: "Indonesia", latitude: -6.2088, longitude: 106.8456, timezone: "Asia/Jakarta", aliases: ["Jakarta"] },
  { name: "Kuala Lumpur", country: "Malaysia", latitude: 3.139, longitude: 101.6869, timezone: "Asia/Kuala_Lumpur", aliases: ["KL", "Kuala Lumpur"] },
  { name: "Tokyo", country: "Japan", latitude: 35.6762, longitude: 139.6503, timezone: "Asia/Tokyo", photo: "tokyo/tokyo-tower.jpg", aliases: ["Tokyo"] },
  { name: "Seoul", country: "South Korea", latitude: 37.5665, longitude: 126.978, timezone: "Asia/Seoul", aliases: ["Seoul"] },
  { name: "Beijing", country: "China", latitude: 39.9042, longitude: 116.4074, timezone: "Asia/Shanghai", aliases: ["Beijing"] },
  { name: "Shanghai", country: "China", latitude: 31.2304, longitude: 121.4737, timezone: "Asia/Shanghai", aliases: ["Shanghai"] },
  { name: "Hong Kong", country: "Hong Kong", latitude: 22.3193, longitude: 114.1694, timezone: "Asia/Hong_Kong", aliases: ["Hong Kong", "HK"] },
  { name: "Taipei", country: "Taiwan", latitude: 25.033, longitude: 121.5654, timezone: "Asia/Taipei", aliases: ["Taipei"] },
  { name: "Sydney", country: "Australia", latitude: -33.8688, longitude: 151.2093, timezone: "Australia/Sydney", photo: "sydney/sydney-opera-house.jpg", aliases: ["Sydney"] },
  { name: "Melbourne", country: "Australia", latitude: -37.8136, longitude: 144.9631, timezone: "Australia/Melbourne", aliases: ["Melbourne"] },
  { name: "Auckland", country: "New Zealand", latitude: -36.8485, longitude: 174.7633, timezone: "Pacific/Auckland", aliases: ["Auckland"] },
  { name: "Johannesburg", country: "South Africa", latitude: -26.2041, longitude: 28.0473, timezone: "Africa/Johannesburg", aliases: ["Joburg", "Johannesburg"] },
  { name: "Cape Town", country: "South Africa", latitude: -33.9249, longitude: 18.4241, timezone: "Africa/Johannesburg", aliases: ["Cape Town"] },
  { name: "Cairo", country: "Egypt", latitude: 30.0444, longitude: 31.2357, timezone: "Africa/Cairo", photo: "cairo/cairo-tower.jpg", aliases: ["Cairo"] },
  { name: "Nairobi", country: "Kenya", latitude: -1.2921, longitude: 36.8219, timezone: "Africa/Nairobi", photo: "nairobi/nairobi-national-museum.jpg", aliases: ["Nairobi"] },
  { name: "Lagos", country: "Nigeria", latitude: 6.5244, longitude: 3.3792, timezone: "Africa/Lagos", aliases: ["Lagos"] },
  { name: "London", country: "United Kingdom", latitude: 51.5072, longitude: -0.1276, timezone: "Europe/London", photo: "london/tower-bridge-london.jpg", aliases: ["London"] },
  { name: "Paris", country: "France", latitude: 48.8566, longitude: 2.3522, timezone: "Europe/Paris", photo: "paris/eiffel-tower-paris.jpg", aliases: ["Paris"] },
  { name: "Berlin", country: "Germany", latitude: 52.52, longitude: 13.405, timezone: "Europe/Berlin", aliases: ["Berlin"] },
  { name: "Madrid", country: "Spain", latitude: 40.4168, longitude: -3.7038, timezone: "Europe/Madrid", aliases: ["Madrid"] },
  { name: "Rome", country: "Italy", latitude: 41.9028, longitude: 12.4964, timezone: "Europe/Rome", aliases: ["Rome"] },
  { name: "Amsterdam", country: "Netherlands", latitude: 52.3676, longitude: 4.9041, timezone: "Europe/Amsterdam", aliases: ["Amsterdam"] },
  { name: "Stockholm", country: "Sweden", latitude: 59.3293, longitude: 18.0686, timezone: "Europe/Stockholm", aliases: ["Stockholm"] },
  { name: "Moscow", country: "Russia", latitude: 55.7558, longitude: 37.6173, timezone: "Europe/Moscow", aliases: ["Moscow"] },
  { name: "Istanbul", country: "Türkiye", latitude: 41.0082, longitude: 28.9784, timezone: "Europe/Istanbul", aliases: ["Istanbul", "Constantinople"] },
  { name: "New York", country: "United States", latitude: 40.7128, longitude: -74.006, timezone: "America/New_York", photo: "new-york/times-square-new-york-city.jpg", aliases: ["NYC", "New York City", "New York"] },
  { name: "Los Angeles", country: "United States", latitude: 34.0522, longitude: -118.2437, timezone: "America/Los_Angeles", aliases: ["LA", "Los Angeles"] },
  { name: "Chicago", country: "United States", latitude: 41.8781, longitude: -87.6298, timezone: "America/Chicago", aliases: ["Chicago"] },
  { name: "Toronto", country: "Canada", latitude: 43.6532, longitude: -79.3832, timezone: "America/Toronto", aliases: ["Toronto"] },
  { name: "Vancouver", country: "Canada", latitude: 49.2827, longitude: -123.1207, timezone: "America/Vancouver", aliases: ["Vancouver"] },
  { name: "Mexico City", country: "Mexico", latitude: 19.4326, longitude: -99.1332, timezone: "America/Mexico_City", aliases: ["Mexico City", "CDMX"] },
  { name: "São Paulo", country: "Brazil", latitude: -23.5505, longitude: -46.6333, timezone: "America/Sao_Paulo", photo: "sao-paulo/ibirapuera-park-sao-paulo.jpg", aliases: ["Sao Paulo", "São Paulo"] },
  { name: "Buenos Aires", country: "Argentina", latitude: -34.6037, longitude: -58.3816, timezone: "America/Argentina/Buenos_Aires", aliases: ["Buenos Aires"] },
  { name: "Santiago", country: "Chile", latitude: -33.4489, longitude: -70.6693, timezone: "America/Santiago", aliases: ["Santiago"] },
  { name: "Lima", country: "Peru", latitude: -12.0464, longitude: -77.0428, timezone: "America/Lima", aliases: ["Lima"] },
];

export function cityKey(city) {
  return `${city.name}|${city.country}`;
}

export function findCity(nameOrAlias) {
  const query = String(nameOrAlias || "").trim().toLocaleLowerCase();
  if (!query) return null;
  return CITIES.find((city) =>
    city.name.toLocaleLowerCase() === query ||
    city.aliases?.some((alias) => alias.toLocaleLowerCase() === query)
  ) || null;
}

export function searchCities(query, limit = 8) {
  const q = String(query || "").trim().toLocaleLowerCase();
  if (!q) return CITIES.slice(0, limit);
  const starts = [];
  const includes = [];
  for (const city of CITIES) {
    const fields = [city.name, city.country, ...(city.aliases || [])].map((value) => value.toLocaleLowerCase());
    if (fields.some((field) => field.startsWith(q))) starts.push(city);
    else if (fields.some((field) => field.includes(q))) includes.push(city);
  }
  return [...starts, ...includes].slice(0, limit);
}

export function nearestCity(latitude, longitude, maxDegrees = 14) {
  let best = null;
  let bestDistance = Infinity;
  for (const city of CITIES) {
    const distance = Math.hypot(latitude - city.latitude, longitude - city.longitude);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = city;
    }
  }
  return bestDistance <= maxDegrees ? best : null;
}

export function cityByKey(key) {
  return CITIES.find((city) => cityKey(city) === key) || null;
}

export function photoUrl(city) {
  return city?.photo ? `../assets/city_galleries/${city.photo}` : null;
}
