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

  // India
  { name: "Pune", country: "India", latitude: 18.5204, longitude: 73.8567, timezone: "Asia/Kolkata", aliases: ["Pune", "Poona"] },
  { name: "Ahmedabad", country: "India", latitude: 23.0225, longitude: 72.5714, timezone: "Asia/Kolkata", aliases: ["Ahmedabad", "Amdavad"] },
  { name: "Jaipur", country: "India", latitude: 26.9124, longitude: 75.7873, timezone: "Asia/Kolkata", aliases: ["Jaipur", "Pink City"] },
  { name: "Kochi", country: "India", latitude: 9.9312, longitude: 76.2673, timezone: "Asia/Kolkata", aliases: ["Kochi", "Cochin"] },
  { name: "Lucknow", country: "India", latitude: 26.8467, longitude: 80.9462, timezone: "Asia/Kolkata", aliases: ["Lucknow"] },

  // United States
  { name: "Boston", country: "United States", latitude: 42.3601, longitude: -71.0589, timezone: "America/New_York", aliases: ["Boston", "BOS"] },
  { name: "Seattle", country: "United States", latitude: 47.6062, longitude: -122.3321, timezone: "America/Los_Angeles", aliases: ["Seattle", "SEA"] },
  { name: "Austin", country: "United States", latitude: 30.2672, longitude: -97.7431, timezone: "America/Chicago", aliases: ["Austin", "ATX"] },
  { name: "Miami", country: "United States", latitude: 25.7617, longitude: -80.1918, timezone: "America/New_York", aliases: ["Miami", "MIA"] },
  { name: "Denver", country: "United States", latitude: 39.7392, longitude: -104.9903, timezone: "America/Denver", aliases: ["Denver", "DEN"] },
  { name: "Washington", country: "United States", latitude: 38.9072, longitude: -77.0369, timezone: "America/New_York", aliases: ["Washington", "Washington DC", "Washington D.C.", "DC"] },

  // Canada
  { name: "Montreal", country: "Canada", latitude: 45.5019, longitude: -73.5674, timezone: "America/Toronto", aliases: ["Montreal", "Montréal", "YUL"] },
  { name: "Calgary", country: "Canada", latitude: 51.0447, longitude: -114.0719, timezone: "America/Edmonton", aliases: ["Calgary", "YYC"] },

  // United Kingdom
  { name: "Manchester", country: "United Kingdom", latitude: 53.4808, longitude: -2.2426, timezone: "Europe/London", aliases: ["Manchester", "MAN"] },
  { name: "Edinburgh", country: "United Kingdom", latitude: 55.9533, longitude: -3.1883, timezone: "Europe/London", aliases: ["Edinburgh", "EDI"] },
  { name: "Glasgow", country: "United Kingdom", latitude: 55.8642, longitude: -4.2518, timezone: "Europe/London", aliases: ["Glasgow", "GLA"] },

  // France
  { name: "Lyon", country: "France", latitude: 45.764, longitude: 4.8357, timezone: "Europe/Paris", aliases: ["Lyon", "Lyons"] },
  { name: "Marseille", country: "France", latitude: 43.2965, longitude: 5.3698, timezone: "Europe/Paris", aliases: ["Marseille", "Marseilles"] },

  // Germany
  { name: "Munich", country: "Germany", latitude: 48.1351, longitude: 11.582, timezone: "Europe/Berlin", aliases: ["Munich", "München", "Muenchen"] },
  { name: "Hamburg", country: "Germany", latitude: 53.5511, longitude: 9.9937, timezone: "Europe/Berlin", aliases: ["Hamburg"] },
  { name: "Frankfurt", country: "Germany", latitude: 50.1109, longitude: 8.6821, timezone: "Europe/Berlin", aliases: ["Frankfurt", "Frankfurt am Main"] },

  // Spain
  { name: "Barcelona", country: "Spain", latitude: 41.3874, longitude: 2.1686, timezone: "Europe/Madrid", aliases: ["Barcelona", "BCN"] },
  { name: "Valencia", country: "Spain", latitude: 39.4699, longitude: -0.3763, timezone: "Europe/Madrid", aliases: ["Valencia"] },

  // Italy
  { name: "Milan", country: "Italy", latitude: 45.4642, longitude: 9.19, timezone: "Europe/Rome", aliases: ["Milan", "Milano"] },
  { name: "Naples", country: "Italy", latitude: 40.8518, longitude: 14.2681, timezone: "Europe/Rome", aliases: ["Naples", "Napoli"] },

  // Netherlands
  { name: "Rotterdam", country: "Netherlands", latitude: 51.9244, longitude: 4.4777, timezone: "Europe/Amsterdam", aliases: ["Rotterdam"] },

  // Sweden
  { name: "Gothenburg", country: "Sweden", latitude: 57.7089, longitude: 11.9746, timezone: "Europe/Stockholm", aliases: ["Gothenburg", "Göteborg", "Goteborg"] },

  // Russia
  { name: "Saint Petersburg", country: "Russia", latitude: 59.9311, longitude: 30.3609, timezone: "Europe/Moscow", aliases: ["Saint Petersburg", "St Petersburg", "St. Petersburg"] },
  { name: "Novosibirsk", country: "Russia", latitude: 55.0084, longitude: 82.9357, timezone: "Asia/Novosibirsk", aliases: ["Novosibirsk"] },

  // Türkiye
  { name: "Izmir", country: "Türkiye", latitude: 38.4237, longitude: 27.1428, timezone: "Europe/Istanbul", aliases: ["Izmir", "İzmir", "Smyrna"] },
  { name: "Ankara", country: "Türkiye", latitude: 39.9334, longitude: 32.8597, timezone: "Europe/Istanbul", aliases: ["Ankara"] },

  // Indonesia
  { name: "Surabaya", country: "Indonesia", latitude: -7.2575, longitude: 112.7521, timezone: "Asia/Jakarta", aliases: ["Surabaya"] },
  { name: "Bandung", country: "Indonesia", latitude: -6.9175, longitude: 107.6191, timezone: "Asia/Jakarta", aliases: ["Bandung"] },

  // Malaysia
  { name: "George Town", country: "Malaysia", latitude: 5.4141, longitude: 100.3288, timezone: "Asia/Kuala_Lumpur", aliases: ["George Town", "Penang", "Georgetown"] },

  // Japan
  { name: "Osaka", country: "Japan", latitude: 34.6937, longitude: 135.5023, timezone: "Asia/Tokyo", aliases: ["Osaka"] },
  { name: "Kyoto", country: "Japan", latitude: 35.0116, longitude: 135.7681, timezone: "Asia/Tokyo", aliases: ["Kyoto"] },
  { name: "Sapporo", country: "Japan", latitude: 43.0618, longitude: 141.3545, timezone: "Asia/Tokyo", aliases: ["Sapporo"] },

  // South Korea
  { name: "Busan", country: "South Korea", latitude: 35.1796, longitude: 129.0756, timezone: "Asia/Seoul", aliases: ["Busan", "Pusan"] },

  // China
  { name: "Guangzhou", country: "China", latitude: 23.1291, longitude: 113.2644, timezone: "Asia/Shanghai", aliases: ["Guangzhou", "Canton"] },
  { name: "Shenzhen", country: "China", latitude: 22.5431, longitude: 114.0579, timezone: "Asia/Shanghai", aliases: ["Shenzhen"] },
  { name: "Chengdu", country: "China", latitude: 30.5728, longitude: 104.0668, timezone: "Asia/Shanghai", aliases: ["Chengdu"] },

  // Taiwan
  { name: "Kaohsiung", country: "Taiwan", latitude: 22.6273, longitude: 120.3014, timezone: "Asia/Taipei", aliases: ["Kaohsiung", "Gaoxiong"] },

  // Australia
  { name: "Perth", country: "Australia", latitude: -31.9505, longitude: 115.8605, timezone: "Australia/Perth", aliases: ["Perth"] },
  { name: "Brisbane", country: "Australia", latitude: -27.4698, longitude: 153.0251, timezone: "Australia/Brisbane", aliases: ["Brisbane", "BNE"] },

  // New Zealand
  { name: "Wellington", country: "New Zealand", latitude: -41.2866, longitude: 174.7756, timezone: "Pacific/Auckland", aliases: ["Wellington"] },

  // South Africa
  { name: "Durban", country: "South Africa", latitude: -29.8587, longitude: 31.0218, timezone: "Africa/Johannesburg", aliases: ["Durban"] },

  // Egypt
  { name: "Alexandria", country: "Egypt", latitude: 31.2001, longitude: 29.9187, timezone: "Africa/Cairo", aliases: ["Alexandria"] },

  // Kenya
  { name: "Mombasa", country: "Kenya", latitude: -4.0435, longitude: 39.6682, timezone: "Africa/Nairobi", aliases: ["Mombasa"] },

  // Nigeria
  { name: "Abuja", country: "Nigeria", latitude: 9.0765, longitude: 7.3986, timezone: "Africa/Lagos", aliases: ["Abuja"] },

  // United Arab Emirates
  { name: "Abu Dhabi", country: "United Arab Emirates", latitude: 24.4539, longitude: 54.3773, timezone: "Asia/Dubai", aliases: ["Abu Dhabi"] },

  // Thailand
  { name: "Chiang Mai", country: "Thailand", latitude: 18.7883, longitude: 98.9853, timezone: "Asia/Bangkok", aliases: ["Chiang Mai", "Chiangmai"] },
  { name: "Phuket", country: "Thailand", latitude: 7.8804, longitude: 98.3923, timezone: "Asia/Bangkok", aliases: ["Phuket"] },

  // Mexico
  { name: "Guadalajara", country: "Mexico", latitude: 20.6597, longitude: -103.3496, timezone: "America/Mexico_City", aliases: ["Guadalajara", "GDL"] },

  // Brazil
  { name: "Rio de Janeiro", country: "Brazil", latitude: -22.9068, longitude: -43.1729, timezone: "America/Sao_Paulo", aliases: ["Rio de Janeiro", "Rio"] },

  // Argentina
  { name: "Córdoba", country: "Argentina", latitude: -31.4201, longitude: -64.1888, timezone: "America/Argentina/Cordoba", aliases: ["Córdoba", "Cordoba"] },

  // Chile
  { name: "Valparaíso", country: "Chile", latitude: -33.0472, longitude: -71.6127, timezone: "America/Santiago", aliases: ["Valparaíso", "Valparaiso"] },

  // Peru
  { name: "Cusco", country: "Peru", latitude: -13.5319, longitude: -71.9675, timezone: "America/Lima", aliases: ["Cusco", "Cuzco"] },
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
