// Time and solar helpers for Personal Planet.
// The solar approximation mirrors solar.py's NOAA fractional-year model.

export function isLeapYear(year) {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

export function solarSubpoint(moment = new Date()) {
  const utc = new Date(moment.getTime());
  const daysInYear = isLeapYear(utc.getUTCFullYear()) ? 366 : 365;
  const start = Date.UTC(utc.getUTCFullYear(), 0, 0);
  const dayOfYear = Math.floor((utc.getTime() - start) / 86400000);
  const hour = utc.getUTCHours() + utc.getUTCMinutes() / 60 + utc.getUTCSeconds() / 3600;
  const gamma = (2 * Math.PI / daysInYear) * (dayOfYear - 1 + (hour - 12) / 24);
  const equationOfTime = 229.18 * (
    0.000075 + 0.001868 * Math.cos(gamma) - 0.032077 * Math.sin(gamma)
    - 0.014615 * Math.cos(2 * gamma) - 0.040849 * Math.sin(2 * gamma)
  );
  const declination = (
    0.006918 - 0.399912 * Math.cos(gamma) + 0.070257 * Math.sin(gamma)
    - 0.006758 * Math.cos(2 * gamma) + 0.000907 * Math.sin(2 * gamma)
    - 0.002697 * Math.cos(3 * gamma) + 0.00148 * Math.sin(3 * gamma)
  );
  let longitude = (720 - hour * 60 - equationOfTime) / 4;
  longitude = ((longitude + 180) % 360 + 360) % 360 - 180;
  return { latitude: declination * 180 / Math.PI, longitude };
}

export function solarAltitudeDegrees(city, moment = new Date()) {
  const sun = solarSubpoint(moment);
  const toRad = Math.PI / 180;
  const lat1 = city.latitude * toRad;
  const lat2 = sun.latitude * toRad;
  const dLon = (city.longitude - sun.longitude) * toRad;
  const value = Math.sin(lat1) * Math.sin(lat2)
    + Math.cos(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return Math.asin(Math.max(-1, Math.min(1, value))) / toRad;
}

function partsInTimezone(timezone, moment) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(moment);
  return Object.fromEntries(parts.filter((p) => p.type !== "literal").map((p) => [p.type, Number(p.value)]));
}

export function timezoneOffsetMinutes(timezone, moment = new Date()) {
  const p = partsInTimezone(timezone, moment);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - Math.floor(moment.getTime() / 1000) * 1000) / 60000);
}

export function formatTimeInTimezone(timezone, moment = new Date()) {
  return new Intl.DateTimeFormat(undefined, {
    timeZone: timezone,
    hour: "numeric", minute: "2-digit",
  }).format(moment);
}

export function formatDateLine(timezone, moment = new Date()) {
  return new Intl.DateTimeFormat(undefined, {
    timeZone: timezone,
    weekday: "short", day: "numeric", month: "short",
  }).format(moment);
}

export function timezoneAbbreviation(timezone, moment = new Date()) {
  const part = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone, timeZoneName: "short",
  }).formatToParts(moment).find((p) => p.type === "timeZoneName");
  return part?.value || timezone;
}

export function dateKeyInTimezone(timezone, moment = new Date()) {
  const p = partsInTimezone(timezone, moment);
  const pad = (value) => String(value).padStart(2, "0");
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

export function relativeDayLabel(cityTimezone, userTimezone, moment = new Date()) {
  const cityDate = dateKeyInTimezone(cityTimezone, moment);
  const userDate = dateKeyInTimezone(userTimezone, moment);
  if (cityDate === userDate) return "Today for both of you";
  const cityTime = Date.parse(`${cityDate}T12:00:00Z`);
  const userTime = Date.parse(`${userDate}T12:00:00Z`);
  if (!Number.isFinite(cityTime) || !Number.isFinite(userTime)) return "Different date";
  if (cityTime > userTime) return "Tomorrow for them";
  if (cityTime < userTime) return "Yesterday for them";
  return "Different date";
}

export function formatOffsetDifference(cityTimezone, userTimezone, moment = new Date()) {
  let diff = timezoneOffsetMinutes(cityTimezone, moment) - timezoneOffsetMinutes(userTimezone, moment);
  diff = ((diff + 720) % 1440 + 1440) % 1440 - 720;
  if (diff === 0) return "Same time as you";
  const sign = diff > 0 ? "ahead of you" : "behind you";
  const abs = Math.abs(diff);
  const hours = Math.floor(abs / 60);
  const minutes = abs % 60;
  const amount = minutes ? `${hours}h ${minutes}m` : `${hours}h`;
  return `${amount} ${sign}`;
}

export function daypartForCity(city, moment = new Date()) {
  const altitude = solarAltitudeDegrees(city, moment);
  if (altitude > 8) return "Daytime";
  if (altitude > -6) return "Golden light";
  return "Night";
}

export function localHour(timezone, moment = new Date()) {
  return partsInTimezone(timezone, moment).hour;
}

export function relativeDayShort(cityTimezone, userTimezone, moment = new Date()) {
  const label = relativeDayLabel(cityTimezone, userTimezone, moment);
  if (label === "Today for both of you") return "Same day";
  if (label === "Tomorrow for them") return "Tomorrow there";
  if (label === "Yesterday for them") return "Yesterday there";
  return label;
}

export function formatDuration(minutes) {
  const total = Math.max(0, Math.round(Number(minutes)));
  const hours = Math.floor(total / 60);
  const mins = total % 60;
  if (hours && mins) return `${hours}h ${mins}m`;
  if (hours) return `${hours}h`;
  return `${mins}m`;
}

function dayOfYearUtc(year, month, day) {
  return Math.floor((Date.UTC(year, month - 1, day) - Date.UTC(year, 0, 0)) / 86400000);
}

export function sunTimes(city, moment = new Date()) {
  const local = partsInTimezone(city.timezone, moment);
  const offset = timezoneOffsetMinutes(city.timezone, moment);
  const gamma = (2 * Math.PI / 365) * (dayOfYearUtc(local.year, local.month, local.day) - 1);
  const eqTime = 229.18 * (
    0.000075 + 0.001868 * Math.cos(gamma) - 0.032077 * Math.sin(gamma)
    - 0.014615 * Math.cos(2 * gamma) - 0.040849 * Math.sin(2 * gamma)
  );
  const declination = (
    0.006918 - 0.399912 * Math.cos(gamma) + 0.070257 * Math.sin(gamma)
    - 0.006758 * Math.cos(2 * gamma) + 0.000907 * Math.sin(2 * gamma)
    - 0.002697 * Math.cos(3 * gamma) + 0.00148 * Math.sin(3 * gamma)
  );
  const latRad = city.latitude * Math.PI / 180;
  const zenithRad = 90.833 * Math.PI / 180;
  const cosHourAngle = Math.cos(zenithRad) / (Math.cos(latRad) * Math.cos(declination))
    - Math.tan(latRad) * Math.tan(declination);
  const solarNoonMinutes = 720 - 4 * city.longitude - eqTime + offset;
  const midnightUtc = Date.UTC(local.year, local.month - 1, local.day) - offset * 60000;
  const solarNoon = new Date(midnightUtc + solarNoonMinutes * 60000);
  if (cosHourAngle < -1) {
    return { solarNoon, sunrise: null, sunset: null, polarDay: true, polarNight: false };
  }
  if (cosHourAngle > 1) {
    return { solarNoon, sunrise: null, sunset: null, polarDay: false, polarNight: true };
  }
  const hourAngleDegrees = Math.acos(cosHourAngle) * 180 / Math.PI;
  return {
    solarNoon,
    sunrise: new Date(midnightUtc + (solarNoonMinutes - 4 * hourAngleDegrees) * 60000),
    sunset: new Date(midnightUtc + (solarNoonMinutes + 4 * hourAngleDegrees) * 60000),
    polarDay: false,
    polarNight: false,
  };
}

export function nextLightTransition(city, moment = new Date()) {
  const now = moment.getTime();
  const today = sunTimes(city, moment);
  if (today.polarDay) {
    return { kind: "polar-day", at: null, minutesUntil: null, label: "Midnight sun — the sun stays up" };
  }
  if (today.polarNight) {
    return { kind: "polar-night", at: null, minutesUntil: null, label: "Polar night — the sun stays down" };
  }
  const candidates = [];
  if (today.sunrise && today.sunrise.getTime() > now) candidates.push({ kind: "sunrise", at: today.sunrise });
  if (today.sunset && today.sunset.getTime() > now) candidates.push({ kind: "sunset", at: today.sunset });
  if (!candidates.length) {
    const tomorrowMoment = new Date(now + 24 * 3600000);
    const tomorrow = sunTimes(city, tomorrowMoment);
    if (tomorrow.sunrise) candidates.push({ kind: "sunrise", at: tomorrow.sunrise });
    if (tomorrow.sunset) candidates.push({ kind: "sunset", at: tomorrow.sunset });
  }
  if (!candidates.length) {
    return { kind: "polar", at: null, minutesUntil: null, label: "Daylight stays steady right now" };
  }
  candidates.sort((a, b) => a.at - b.at);
  const next = candidates[0];
  const minutesUntil = Math.max(0, Math.round((next.at.getTime() - now) / 60000));
  const noun = next.kind === "sunrise" ? "Sunrise" : "Sunset";
  return {
    kind: next.kind,
    at: next.at,
    minutesUntil,
    label: `${noun} in ${formatDuration(minutesUntil)}`,
  };
}

function localHourValue(timezone, moment) {
  const p = partsInTimezone(timezone, moment);
  return p.hour + p.minute / 60;
}

export function callGuide(city, userTimezone, moment = new Date()) {
  const cityHour = localHourValue(city.timezone, moment);
  const userHour = localHourValue(userTimezone, moment);
  const cityAwake = cityHour >= 8 && cityHour < 22;
  const userAwake = userHour >= 8 && userHour < 22;
  const dayLabel = relativeDayLabel(city.timezone, userTimezone, moment);
  const sameDay = dayLabel === "Today for both of you";
  const light = nextLightTransition(city, moment);
  const daypart = daypartForCity(city, moment);

  if (cityAwake && userAwake) {
    const detail = sameDay
      ? `${daypart} for them · both of you are awake`
      : `${daypart} for them · ${relativeDayShort(city.timezone, userTimezone, moment).toLowerCase()} there`;
    return {
      status: "now",
      title: "Good time to call now",
      detail,
      short: "Good to call now",
      overlap: null,
      light,
      dayLabel,
      tone: "good",
    };
  }

  if (cityHour >= 22 || cityHour < 6) {
    const overlap = goodOverlapWindow(city.timezone, userTimezone, moment);
    if (overlap) {
      return {
        status: "later",
        title: `Call around ${formatTimeInTimezone(userTimezone, overlap.start)} your time`,
        detail: `${formatTimeInTimezone(city.timezone, overlap.start)} for them · currently ${formatTimeInTimezone(city.timezone, moment)} there`,
        short: `Call ${formatTimeInTimezone(userTimezone, overlap.start)}`,
        overlap,
        light,
        dayLabel,
        tone: "wait",
      };
    }
    return {
      status: "message",
      title: "No easy overlap in the next day",
      detail: `It's ${formatTimeInTimezone(city.timezone, moment)} for them. A message will be waiting when they wake.`,
      short: "Message instead",
      overlap: null,
      light,
      dayLabel,
      tone: "wait",
    };
  }

  const overlap = goodOverlapWindow(city.timezone, userTimezone, moment);
  if (overlap) {
    const soon = overlap.start.getTime() - moment.getTime() <= 90 * 60000;
    return {
      status: soon ? "soon" : "later",
      title: soon
        ? `Good time to call soon — ${formatTimeInTimezone(userTimezone, overlap.start)} your time`
        : `Call around ${formatTimeInTimezone(userTimezone, overlap.start)} your time`,
      detail: `${formatTimeInTimezone(city.timezone, overlap.start)} for them · ${daypart} for them`,
      short: soon ? `Soon · ${formatTimeInTimezone(userTimezone, overlap.start)}` : `Call ${formatTimeInTimezone(userTimezone, overlap.start)}`,
      overlap,
      light,
      dayLabel,
      tone: "wait",
    };
  }
  return {
    status: "message",
    title: "No easy overlap in the next day",
    detail: "A message may work better today.",
    short: "Message instead",
    overlap: null,
    light,
    dayLabel,
    tone: "wait",
  };
}

export function goodOverlapWindow(cityTimezone, userTimezone, moment = new Date()) {
  // A simple planning hint: find the next 30-minute UTC slot in the next 24h
  // where both places are between 08:00 and 22:00 local time.
  const start = Math.floor(moment.getTime() / (30 * 60000)) * 30 * 60000;
  for (let i = 0; i < 48; i += 1) {
    const candidate = new Date(start + i * 30 * 60000);
    const cityHourValue = localHour(cityTimezone, candidate) + candidate.getMinutes() / 60;
    const userHourValue = localHour(userTimezone, candidate) + candidate.getMinutes() / 60;
    const cityOk = cityHourValue >= 8 && cityHourValue < 22;
    const userOk = userHourValue >= 8 && userHourValue < 22;
    if (cityOk && userOk) {
      const end = new Date(candidate.getTime() + 30 * 60000);
      return {
        start: candidate,
        end,
        label: `${formatDateLine(userTimezone, candidate)} · ${formatTimeInTimezone(userTimezone, candidate)}–${formatTimeInTimezone(userTimezone, end)} your time`,
      };
    }
  }
  return null;
}
