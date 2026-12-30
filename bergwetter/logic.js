export const ZONE = 'Europe/Berlin';
export const YELLOW_KMH = 50;
export const RED_KMH = 75;
export const PRESSURE_LEVELS = [925, 900, 850, 800, 700, 600, 500];
export const ALPS = { latMin: 43.5, latMax: 48.8, lonMin: 4.5, lonMax: 17 };
export const START_MOUNTAIN = {
  name: 'Zugspitze', region: 'Bayern, Deutschland', lat: 47.4212, lon: 10.9852, elevation: 2962, kind: 'peak',
};

const THUNDER = [95, 96, 99];
const FREEZING_RAIN = [56, 57, 66, 67];
const FOG = [45, 48];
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

export const WEBCAM_RADIUS_KM = 15;
const SUMMIT_VIEW_MIN_KM = 0.5;
const SUMMIT_VIEW_DEGREES = 30;
const SAME_SPOT_KM = 0.1;
const WHERE = ['nördlich', 'nordöstlich', 'östlich', 'südöstlich', 'südlich', 'südwestlich', 'westlich', 'nordwestlich'];

export function webUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null;
  } catch {
    return null;
  }
}

/** The usable cameras of webcams.json; anything malformed is skipped. */
export function parseWebcams(file) {
  if (!Array.isArray(file?.cameras)) throw new Error('unexpected webcam file');
  return file.cameras
    .filter(Array.isArray)
    .map(([lat, lon, url, name, dir]) => ({
      lat,
      lon,
      url: typeof url === 'string' && webUrl(url) ? url : null,
      name: typeof name === 'string' && name.trim() ? name.trim() : null,
      dir: dir === 'all' || (Number.isFinite(dir) && dir >= 0 && dir <= 360) ? dir : null,
    }))
    .filter((c) => c.url && Number.isFinite(c.lat) && Number.isFinite(c.lon));
}

export function distanceKm(a, b) {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** Initial compass bearing from a to b in degrees. */
export function bearing(a, b) {
  const rad = Math.PI / 180;
  const dLon = (b.lon - a.lon) * rad;
  const y = Math.sin(dLon) * Math.cos(b.lat * rad);
  const x = Math.cos(a.lat * rad) * Math.sin(b.lat * rad) - Math.sin(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos(dLon);
  return (Math.atan2(y, x) / rad + 360) % 360;
}

function looksAt(camera, target, distance) {
  if (typeof camera.dir !== 'number' || distance <= SUMMIT_VIEW_MIN_KM) return false;
  const off = Math.abs(((camera.dir - bearing(camera, target) + 540) % 360) - 180);
  return off <= SUMMIT_VIEW_DEGREES;
}

export function pickWebcams(cameras, mountain, limit = 3) {
  const near = cameras
    .map((c) => {
      const distance = distanceKm(mountain, c);
      return { ...c, distance, host: webUrl(c.url)?.hostname.replace(/^www\./, ''), summitView: looksAt(c, mountain, distance) };
    })
    .filter((c) => c.host && c.distance <= WEBCAM_RADIUS_KM)
    .sort((a, b) => a.distance - b.distance);

  // Cameras of one operator at one spot count once; one that looks at the summit stands for them.
  const groups = [];
  for (const c of near) {
    const group = groups.find((g) => g[0].host === c.host && distanceKm(g[0], c) <= SAME_SPOT_KM);
    if (group) group.push(c);
    else groups.push([c]);
  }
  const best = groups.map((g) => g.find((c) => c.summitView) ?? g[0]);
  const picked = best.slice(0, limit);
  if (picked.length === limit && !picked.some((c) => c.summitView)) {
    const view = best.slice(limit).find((c) => c.summitView);
    if (view) picked[limit - 1] = view;
  }
  // Show the neighbours after all if there is nothing else.
  const rest = near.filter((c) => !picked.includes(c) && !best.includes(c));
  picked.push(...rest.slice(0, limit - picked.length));
  return picked.sort((a, b) => a.distance - b.distance);
}

// Platforms where the subdomain names the place.
const PLACE_SUBDOMAIN = /^([a-z0-9-]+)\.(panomax\.com|roundshot\.com|it-wms\.com)$/;

// Last path segments that do not name a place.
const GENERIC_SEGMENT = /^(index|image|current|latest|webcams?|livecams?|cams?|kamere|live|video|full|panorama)$/i;

const titleCase = (slug) => slug.split(/[-_]/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

// Without a name, several cameras of one operator must still be told apart, so the
// address helps: a readable last path segment, else the subdomain of a panorama platform.
export function webcamTitle(camera) {
  if (camera.name) return camera.name;
  // ".../name/image.jpg" is named by the folder.
  const path = webUrl(camera.url)?.pathname.replace(/\/(image|current|latest)\.(jpe?g|png)$/i, '') ?? '';
  const segment = path.split('/').filter(Boolean).at(-1) ?? '';
  if (/^[a-z]+([-_][a-z]+)*$/i.test(segment) && segment.length >= 4 && !GENERIC_SEGMENT.test(segment)) {
    return `Webcam ${titleCase(segment)}`;
  }
  const place = camera.host.match(PLACE_SUBDOMAIN)?.[1];
  if (!place || ['backend', 'www', 'live-image'].includes(place)) return `Webcam von ${camera.host}`;
  return `Webcam ${titleCase(place)}`;
}

/** "4 km nordwestlich · Blickrichtung Gipfel", as seen from the mountain. */
export function webcamDetails(camera, mountain) {
  const target = summitLabel(mountain.kind);
  const parts = [];
  if (camera.distance < SUMMIT_VIEW_MIN_KM) {
    parts.push(`am ${target}`);
  } else {
    const metres = Math.round(camera.distance * 10) * 100;
    const distance = metres < 1000 ? `${metres} m` : `${Math.round(camera.distance)} km`;
    parts.push(`${distance} ${WHERE[Math.round(bearing(mountain, camera) / 45) % 8]}`);
  }
  if (camera.summitView) parts.push(`Blickrichtung ${target}`);
  else if (camera.dir === 'all') parts.push('Panorama');
  return parts.join(' · ');
}

export function webcamMapUrl({ lat, lon }) {
  return `https://opencctv.org/?lat=${lat.toFixed(3)}&lng=${lon.toFixed(3)}&zoom=11`;
}

export function osmUrl({ lat, lon }) {
  const [y, x] = [lat.toFixed(3), lon.toFixed(3)];
  return `https://www.openstreetmap.org/?mlat=${y}&mlon=${x}#map=14/${y}/${x}`;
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

// Parts of a day in Berlin time. The night runs into the following day.
const DAY_PARTS = [
  { word: 'vormittags', hours: [6, 7, 8, 9, 10, 11] },
  { word: 'nachmittags', hours: [12, 13, 14, 15, 16, 17] },
  { word: 'abends', hours: [18, 19, 20, 21] },
  { word: 'nachts', hours: [22, 23, 0, 1, 2, 3, 4, 5] },
];
const SNOW_CM_PER_MM = 0.7;

// Sums of the API's decimals must not miss a threshold by a rounding error.
const exact = (v) => Math.round(v * 1000) / 1000;
const total = (values) => exact(values.reduce((a, b) => a + b, 0));

function precipitationText(hours) {
  const rain = total(hours.map((h) => h.rain));
  const snow = total(hours.map((h) => h.snow));
  if (rain < 0.1 && snow < 0.1) return null;
  const snowWater = snow / SNOW_CM_PER_MM;
  const mixed = exact(Math.min(rain, snowWater) / (rain + snowWater)) >= 0.2;
  const wet = hours.filter((h) => h.rain > 0 || h.snow > 0).length;
  let noun;
  let amount;
  let light = 0.5;
  let heavy = 2;
  if (mixed) {
    noun = 'Schneeregen';
    amount = rain + snowWater;
  } else if (rain >= snowWater) {
    noun = 'Regen';
    amount = rain;
  } else {
    noun = 'Schneefall';
    amount = snow;
    [light, heavy] = [0.3, 1];
  }
  const mean = exact(amount / wet);
  const strength = mean < light ? 'leichter ' : mean >= heavy ? 'kräftiger ' : '';
  return `${wet * 3 <= hours.length ? 'zeitweise ' : ''}${strength}${noun}`;
}

function conditionText(hours) {
  if (hours.some((h) => THUNDER.includes(h.code))) return 'Gewitter';
  if (hours.some((h) => FREEZING_RAIN.includes(h.code))) return 'gefrierender Regen';
  const precipitation = precipitationText(hours);
  if (precipitation) return precipitation;
  if (hours.filter((h) => FOG.includes(h.code)).length * 2 >= hours.length) return 'Nebel';
  const cloud = total(hours.map((h) => h.cloud)) / hours.length;
  const clear = hours.filter((h) => h.isDay).length * 2 > hours.length ? 'sonnig' : 'klar';
  if (cloud < 20) return clear;
  if (cloud < 50) return `meist ${clear}`;
  return cloud < 80 ? 'wechselnd bewölkt' : 'bedeckt';
}

/** "vormittags und nachts", "nachmittags bis nachts", "Tag und Nacht"; indices are ascending. */
function partNames(indices) {
  if (indices.length === DAY_PARTS.length) return 'Tag und Nacht';
  const words = indices.map((i) => DAY_PARTS[i].word);
  if (words.length > 2 && indices.at(-1) - indices[0] === words.length - 1) return `${words[0]} bis ${words.at(-1)}`;
  return enumerate(words);
}

const capitalise = (text) => text.charAt(0).toUpperCase() + text.slice(1);

function weatherSentence(conditions) {
  const groups = [];
  conditions.forEach((text, i) => {
    if (!text) return;
    const last = groups.at(-1);
    if (last?.text === text && last.indices.at(-1) === i - 1) last.indices.push(i);
    else groups.push({ text, indices: [i] });
  });
  if (!groups.length) return '';
  return `${capitalise(groups.map((g) => `${partNames(g.indices)} ${g.text}`).join(', '))}.`;
}

// The higher of two {value, source}; a value that is not a number never wins.
function higher(peak, value, source) {
  return typeof value === 'number' && !(peak?.value >= value) ? { value, source } : peak;
}

/** How to word a peak above the yellow threshold, or null. */
function describeWind(peak) {
  const severity = peak && windSeverity(peak.value);
  if (!severity) return null;
  // Rounded numbers must not look like they are below the threshold.
  const speed = Math.max(Math.round(peak.value), (severity === 'red' ? RED_KMH : YELLOW_KMH) + 1);
  return { severity, what: severity === 'red' ? 'stürmisch' : 'starker Wind', detail: `(${peak.source} bis ${speed} km/h)` };
}

const enumerate = (words) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} und ${words.at(-1)}` : words[0]);

// peaks: per part {value, source} or null.
function windSentence(peaks) {
  const indices = (severity) => peaks.flatMap((p, i) => (p && windSeverity(p.value) === severity ? [i] : []));
  const red = indices('red');
  const yellow = indices('yellow');
  const main = red.length ? red : yellow;
  if (!main.length) return '';
  const { what, detail } = describeWind(main.map((i) => peaks[i]).reduce((a, b) => higher(a, b.value, b.source)));
  const names = partNames(main);
  // "Tag und Nacht stürmisch" reads better than the other way round.
  const phrase = main.length === DAY_PARTS.length ? `${names} ${what}` : `${what} ${names}`;
  const rest = red.length && yellow.length ? ', sonst zeitweise starker Wind' : '';
  return `${capitalise(phrase)} ${detail}${rest}.`;
}

// The day's badge covers the hours before 6, the parts of the day do not, so hazards there are named first.
function earlySentence(hours, wind) {
  const hazards = [];
  if (hours.some((h) => THUNDER.includes(h.code))) hazards.push('Gewitter');
  if (hours.some((h) => FREEZING_RAIN.includes(h.code))) hazards.push('gefrierender Regen');
  if (wind) hazards.push(`${wind.what} ${wind.detail}`);
  return hazards.length ? `Vor 6 Uhr ${enumerate(hazards)}.` : '';
}

/**
 * Text about the parts of the day `date` (Berlin) that are not over at `now`, preceded by hazards
 * before 6 o'clock, or ''.
 * slots: hourSlots() of the chosen level; freeAt(ms): free-air wind speed there, or null.
 */
export function daySummary(slots, date, now, freeAt = () => null) {
  const current = berlinParts(now);
  const midnight = Date.parse(`${date}T00:00:00Z`);
  const next = new Date(midnight + 86400000).toISOString().slice(0, 10);
  const hours = DAY_PARTS.map(() => []);
  const early = [];
  for (const slot of slots) {
    // Cheap preselection; formatting every hour of the series for every day adds up.
    if (slot.time < midnight - 3 * 3600000 || slot.time > midnight + 33 * 3600000 || slot.time + 3600000 <= now) continue;
    const local = berlinParts(slot.time);
    if (local.date === date && local.hour < 6) early.push(slot);
    if (local.date !== (local.hour < 6 ? next : date)) continue;
    hours[DAY_PARTS.findIndex((p) => p.hours.includes(local.hour))].push(slot);
  }

  const conditions = [];
  const peaks = [];
  let gusts = false;
  const peakOf = (slots) => slots.reduce((peak, h) => {
    if (typeof h.gust === 'number') gusts = true;
    return higher(higher(peak, h.gust, 'Böen'), freeAt(h.time), 'Höhenwind');
  }, null);
  DAY_PARTS.forEach((part, i) => {
    const expected = part.hours.filter((hour) => {
      const day = hour < 6 ? next : date;
      return day > current.date || (day === current.date && hour >= current.hour);
    }).length;
    if (!expected || hours[i].length * 2 < expected) return;
    // hourSlots turns missing amounts into 0, so only a known total counts as data.
    const known = hours[i].filter((h) => [h.code, h.cloud, h.precipitation].every((v) => typeof v === 'number'));
    if (known.length * 2 >= expected) conditions[i] = conditionText(known);
    peaks[i] = peakOf(hours[i]);
  });
  const parts = Array.from(DAY_PARTS, (_, i) => peaks[i] ?? null);
  let earlyWind = describeWind(peakOf(early));
  // Already covered if the parts say "Tag und Nacht" with at least this severity.
  const allDay = parts.map((p) => p && windSeverity(p.value));
  if (allDay.every((s) => s && s === allDay[0]) && (allDay[0] === 'red' || earlyWind?.severity === 'yellow')) earlyWind = null;
  // Without any gusts the picture is too incomplete to say anything about wind.
  return [earlySentence(early, gusts ? earlyWind : null), weatherSentence(conditions), gusts ? windSentence(parts) : '']
    .filter(Boolean).join(' ');
}

export function ageText(ms) {
  const minutes = Math.max(0, Math.round(ms / 60000));
  if (minutes < 1) return 'gerade eben';
  if (minutes < 60) return `vor ${minutes} ${minutes === 1 ? 'Minute' : 'Minuten'}`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `vor ${hours} ${hours === 1 ? 'Stunde' : 'Stunden'}`;
  return `vor ${Math.round(hours / 24)} Tagen`;
}
