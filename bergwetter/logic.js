export const ZONE = 'Europe/Berlin';
export const YELLOW_KMH = 50;
export const RED_KMH = 75;
export const PRESSURE_LEVELS = [925, 900, 850, 800, 700, 600, 500];
export const ALPS = { latMin: 43.5, latMax: 48.8, lonMin: 4.5, lonMax: 17 };
export const START_MOUNTAIN = {
  name: 'Zugspitze', region: 'Bayern, Deutschland', lat: 47.4212, lon: 10.9852, elevation: 2962, kind: 'peak',
};

const THUNDER = [95, 96, 99];
const FIXED_LEVELS = [1500, 2000, 3000];
const MOUNTAIN_CODES = ['MT', 'PK', 'PKS', 'MTS'];
const ALPINE_CODES = ['PASS', 'GAP', 'HUT', 'RDGE', 'GLCR', 'SADL'];
const ALIASES = { ortler: { query: 'Ortles', from: 'Ortles', to: 'Ortler' } };

const berlin = new Intl.DateTimeFormat('en-GB', {
  timeZone: ZONE, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});

export function berlinParts(ms) {
  const p = Object.fromEntries(berlin.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute) };
}

// Open-Meteo applies one UTC offset (the one valid at request time) to the whole series,
// so the strings are only Berlin wall clock time on one side of a DST change.
export function epochMs(time, offsetSeconds) {
  return Date.parse(`${time}:00Z`) - offsetSeconds * 1000;
}

export function currentIndex(response, now = Date.now()) {
  const times = response.hourly.time;
  const first = epochMs(times[0], response.utc_offset_seconds);
  const i = Math.floor((now - first) / 3600000);
  return i >= 0 && i < times.length ? i : -1;
}

// One slot per hour starting at its timestamp. Gusts and precipitation refer to the
// preceding hour in the API, so they are taken from the following timestamp.
export function hourSlots(response, start, count) {
  const h = response.hourly;
  const end = Math.min(start + count, h.time.length);
  const slots = [];
  for (let i = Math.max(start, 0); i < end; i++) {
    slots.push({
      index: i,
      time: epochMs(h.time[i], response.utc_offset_seconds),
      temp: h.temperature_2m[i],
      feels: h.apparent_temperature[i],
      code: h.weather_code[i],
      cloud: h.cloud_cover[i],
      windSpeed: h.wind_speed_10m[i],
      windDir: h.wind_direction_10m[i],
      isDay: h.is_day[i] !== 0,
      freezing: h.freezing_level_height[i],
      gust: h.wind_gusts_10m[i + 1] ?? null,
      probability: h.precipitation_probability[i + 1] ?? null,
      precipitation: h.precipitation[i + 1] ?? null,
      rain: (h.rain[i + 1] ?? 0) + (h.showers[i + 1] ?? 0),
      snow: h.snowfall[i + 1] ?? 0,
    });
  }
  return slots;
}

export function precipitationType({ rain = 0, snow = 0, precipitation = 0 }) {
  if (rain > 0 && snow > 0) return 'mixed';
  if (snow > 0) return 'snow';
  if (rain > 0) return 'rain';
  return precipitation > 0 ? 'other' : 'none';
}

export const PRECIPITATION_LABELS = {
  mixed: 'Gemischt', snow: 'Schnee', rain: 'Regen', other: 'Niederschlag', none: 'trocken',
};

export function interpolateWind(levels, height) {
  const valid = levels
    .filter((l) => [l.height, l.speed, l.direction].every((v) => typeof v === 'number'))
    .sort((a, b) => a.height - b.height);
  if (!valid.length) return null;
  const upper = valid.findIndex((l) => l.height >= height);
  if (upper === 0) return { speed: valid[0].speed, direction: valid[0].direction };
  if (upper === -1) {
    const top = valid[valid.length - 1];
    return { speed: top.speed, direction: top.direction };
  }
  const a = valid[upper - 1];
  const b = valid[upper];
  const f = (height - a.height) / (b.height - a.height);
  const rad = Math.PI / 180;
  const mix = (fn) => (1 - f) * a.speed * fn(a.direction * rad) + f * b.speed * fn(b.direction * rad);
  const x = mix(Math.sin);
  const y = mix(Math.cos);
  const direction = Math.hypot(x, y) < 1e-6 ? (f < 0.5 ? a.direction : b.direction) : (Math.atan2(x, y) / rad + 360) % 360;
  return { speed: a.speed + f * (b.speed - a.speed), direction };
}

/** Free-air wind at `height` for the instant `ms`, or null if the series does not cover it. */
export function freeWindAt(wind, height, ms) {
  if (!wind) return null;
  const i = currentIndex(wind, ms);
  if (i < 0) return null;
  const h = wind.hourly;
  return interpolateWind(PRESSURE_LEVELS.map((p) => ({
    height: h[`geopotential_height_${p}hPa`]?.[i],
    speed: h[`wind_speed_${p}hPa`]?.[i],
    direction: h[`wind_direction_${p}hPa`]?.[i],
  })), height);
}

export function freeWindApplies(height, valley) {
  return valley == null || height - valley >= 300;
}

export function windSeverity(speed) {
  if (speed > RED_KMH) return 'red';
  if (speed > YELLOW_KMH) return 'yellow';
  return null;
}

/**
 * hours: [{time, gust, free}] for the chosen level; codeSeries: [[{time, code}]] for every loaded level.
 */
export function computeWarnings(hours, codeSeries) {
  let peak = null;
  for (const h of hours) {
    for (const [value, source] of [[h.gust, 'Böen'], [h.free, 'Höhenwind']]) {
      if (typeof value === 'number' && (!peak || value > peak.value)) peak = { value, source, time: h.time };
    }
  }
  const severity = peak && windSeverity(peak.value);
  const thunderTimes = codeSeries.flat().filter((h) => THUNDER.includes(h.code)).map((h) => h.time);
  return {
    wind: severity ? { severity, ...peak } : null,
    thunder: thunderTimes.length ? { severity: 'red', time: Math.min(...thunderTimes) } : null,
  };
}

// Above a town or GPS position the mountains go on, so only a summit limits the heights.
export function levelList(summit, valley, summitLabel = 'Gipfel') {
  const isPeak = summitLabel === 'Gipfel';
  const levels = FIXED_LEVELS
    .filter((h) => (h < summit - 50 || (!isPeak && h > summit + 50)) && (valley == null || h > valley + 50))
    .map((h) => ({ key: `h${h}`, label: `${h} m`, height: h }));
  if (valley != null && valley < summit - 50) {
    levels.unshift({ key: 'valley', label: `Tal ca. ${valley} m`, height: valley });
  }
  levels.push({ key: 'summit', label: `${summitLabel} ${summit} m`, height: summit });
  return levels.sort((a, b) => a.height - b.height);
}

export function nearestLevel(levels, height) {
  return levels.reduce((best, l) => (Math.abs(l.height - height) < Math.abs(best.height - height) ? l : best));
}

export function summitLabel(kind) {
  return { gps: 'Standort', place: 'Ort' }[kind] ?? 'Gipfel';
}

export function ringPoints(lat, lon) {
  const points = [[lat, lon]];
  for (const km of [2, 4, 6]) {
    for (let k = 0; k < 24; k++) {
      const a = (k * 15 * Math.PI) / 180;
      points.push([
        lat + (km * Math.cos(a)) / 111.32,
        lon + (km * Math.sin(a)) / (111.32 * Math.cos((lat * Math.PI) / 180)),
      ]);
    }
  }
  return points.map((p) => p.map((v) => Number(v.toFixed(4))));
}

export function valleyHeight(elevations) {
  const valid = elevations.filter((e) => Number.isFinite(e) && e > -100);
  return valid.length ? Math.round(Math.min(...valid) / 10) * 10 : null;
}

export function searchTerm(query) {
  const q = query.trim();
  return ALIASES[q.toLowerCase()]?.query ?? q;
}

function featureRank(code = '') {
  if (MOUNTAIN_CODES.includes(code)) return 0;
  if (ALPINE_CODES.includes(code)) return 1;
  return code.startsWith('PPL') ? 2 : null;
}

export function rankResults(results = [], limit = 5) {
  const seen = new Set();
  return results
    .filter((r) => Number.isFinite(r.elevation) && r.elevation > -100 && r.elevation < 4900)
    .filter((r) => r.latitude >= ALPS.latMin && r.latitude <= ALPS.latMax && r.longitude >= ALPS.lonMin && r.longitude <= ALPS.lonMax)
    .map((r) => ({ r, rank: featureRank(r.feature_code) }))
    .filter((x) => x.rank !== null)
    .sort((a, b) => a.rank - b.rank)
    .map(({ r, rank }) => ({
      name: Object.values(ALIASES).find((a) => a.from === r.name && rank === 0)?.to ?? r.name,
      region: [r.admin1, r.country].filter(Boolean).join(', '),
      lat: r.latitude,
      lon: r.longitude,
      elevation: Math.round(r.elevation),
      kind: rank === 2 ? 'place' : 'peak',
    }))
    .filter((m) => {
      const key = `${m.name}|${m.lat.toFixed(2)}|${m.lon.toFixed(2)}`;
      return !seen.has(key) && seen.add(key);
    })
    .slice(0, limit);
}

export function mountainId(m) {
  return `${m.kind === 'gps' ? 'gps:' : ''}${m.lat.toFixed(4)},${m.lon.toFixed(4)}`;
}

export function compass(degrees) {
  return ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'][Math.round(degrees / 45) % 8];
}

const WEATHER = {
  0: ['Klar', 'clear'], 1: ['Überwiegend klar', 'clear'], 2: ['Teilweise bewölkt', 'partly'], 3: ['Bedeckt', 'cloud'],
  45: ['Nebel', 'fog'], 48: ['Reifnebel', 'fog'],
  51: ['Leichter Nieselregen', 'drizzle'], 53: ['Nieselregen', 'drizzle'], 55: ['Starker Nieselregen', 'drizzle'],
  56: ['Gefrierender Nieselregen', 'sleet'], 57: ['Starker gefrierender Nieselregen', 'sleet'],
  61: ['Leichter Regen', 'rain'], 63: ['Regen', 'rain'], 65: ['Starker Regen', 'rain'],
  66: ['Gefrierender Regen', 'sleet'], 67: ['Starker gefrierender Regen', 'sleet'],
  71: ['Leichter Schneefall', 'snow'], 73: ['Schneefall', 'snow'], 75: ['Starker Schneefall', 'snow'], 77: ['Schneegriesel', 'snow'],
  80: ['Leichte Regenschauer', 'rain'], 81: ['Regenschauer', 'rain'], 82: ['Heftige Regenschauer', 'rain'],
  85: ['Leichte Schneeschauer', 'snow'], 86: ['Starke Schneeschauer', 'snow'],
  95: ['Gewitter', 'thunder'], 96: ['Gewitter mit Hagel', 'thunder'], 99: ['Gewitter mit starkem Hagel', 'thunder'],
};

export function weather(code, isDay = true) {
  const [text, icon] = WEATHER[code] ?? ['Unbekannt', 'cloud'];
  if (isDay || (icon !== 'clear' && icon !== 'partly')) return { text, icon };
  return { text, icon: icon === 'clear' ? 'night' : 'partlyNight' };
}

export function ageText(ms) {
  const minutes = Math.max(0, Math.round(ms / 60000));
  if (minutes < 1) return 'gerade eben';
  if (minutes < 60) return `vor ${minutes} ${minutes === 1 ? 'Minute' : 'Minuten'}`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `vor ${hours} ${hours === 1 ? 'Stunde' : 'Stunden'}`;
  return `vor ${Math.round(hours / 24)} Tagen`;
}
