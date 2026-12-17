// Airport and route data mirrored from geography.py.

export const AIRPORTS = {
  BOM: { code: "BOM", city: "Mumbai", latitude: 19.0896, longitude: 72.8656 },
  LHR: { code: "LHR", city: "London", latitude: 51.47, longitude: -0.4543 },
  JFK: { code: "JFK", city: "New York", latitude: 40.6413, longitude: -73.7781 },
  HND: { code: "HND", city: "Tokyo", latitude: 35.5494, longitude: 139.7798 },
  CDG: { code: "CDG", city: "Paris", latitude: 49.0097, longitude: 2.5479 },
  SYD: { code: "SYD", city: "Sydney", latitude: -33.9399, longitude: 151.1753 },
  DEL: { code: "DEL", city: "New Delhi", latitude: 28.5562, longitude: 77.1 },
  HYD: { code: "HYD", city: "Hyderabad", latitude: 17.2403, longitude: 78.4294 },
};

export const MISSIONS = [
  {
    title: "Chase the daylight",
    description: "Watch local time change as the day/night line crosses the globe.",
    stops: [
      { city: "New Delhi", narration: "Start in India as the Sun lights South Asia." },
      { city: "London", narration: "Cross toward Europe and compare its local clock." },
      { city: "New York", narration: "Cross the Atlantic into the western hemisphere." },
      { city: "Tokyo", narration: "Finish in the Pacific as the terminator curves away." },
    ],
  },
  {
    title: "Across the Atlantic",
    description: "Follow two real great-circle links from South Asia to North America.",
    stops: [
      { city: "Mumbai", narration: "Begin at the western gateway of India." },
      { city: "London", narration: "Follow the Mumbai to London route over Eurasia.", route: ["BOM", "LHR"] },
      { city: "New York", narration: "Continue across the Atlantic from London.", route: ["LHR", "JFK"] },
    ],
  },
  {
    title: "Pacific rim",
    description: "Explore the connected cities around the western Pacific.",
    stops: [
      { city: "Tokyo", narration: "Start on Japan's Pacific coast." },
      { city: "Singapore", narration: "Travel south to the equatorial trade hub." },
      { city: "Sydney", narration: "Finish in the Southern Hemisphere." },
    ],
  },
];

export const ROUTES = [
  { origin: "BOM", destination: "LHR", label: "Mumbai → London" },
  { origin: "JFK", destination: "HND", label: "New York → Tokyo" },
  { origin: "HYD", destination: "DEL", label: "Hyderabad → Delhi" },
  { origin: "CDG", destination: "SYD", label: "Paris → Sydney" },
  { origin: "LHR", destination: "JFK", label: "London → New York" },
];
