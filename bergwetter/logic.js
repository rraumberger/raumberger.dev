import { t } from './i18n.js';

export const YELLOW_KMH = 50;
export const RED_KMH = 75;
export const PRESSURE_LEVELS = [925, 900, 850, 800, 700, 600, 500];
// Summits above 5,000 m are higher than or close to 500 hPa (about 5,700 m).
export const HIGH_LEVELS = [400, 300];
export const HIGH_SUMMIT_M = 5000;
// How far above the highest level its wind still stands for a height. Beyond that there is no value.
const ABOVE_TOP_M = 300;
export const SEARCH_LIMIT = 8;
// The box of webcams.json and of the mountains that rank first in the search.
export const ALPS = { latMin: 43.5, latMax: 48.8, lonMin: 4.5, lonMax: 17 };
export const START_MOUNTAIN = {
  name: 'Zugspitze', region: 'Bayern, Deutschland', lat: 47.4212, lon: 10.9852, elevation: 2962, kind: 'peak', zone: 'Europe/Berlin',
};

const THUNDER = [95, 96, 99];
const FREEZING_RAIN = [56, 57, 66, 67];
const FOG = [45, 48];
const FIXED_LEVELS = [1500, 2000, 3000];
const MOUNTAIN_CODES = ['MT', 'PK', 'PKS', 'MTS'];
const ALPINE_CODES = ['PASS', 'GAP', 'HUT', 'RDGE', 'GLCR', 'SADL'];
const ALIASES = { ortler: { query: 'Ortles', from: 'Ortles', to: 'Ortler' } };
// Queries which mean the mountain, although a large city has the same name (Fuji, Japan).
const MOUNTAIN_FIRST = ['fuji'];
// Before a name, these words don't count: "Mount Everest" is an exact name for "Everest".
const MOUNTAIN_WORDS = /^(mount|mt\.?|monte|mont|pico( de| del)?|pic( de)?|volcan|volcano|cerro|gunung|gora)\s+/;
const CITY_POPULATION = 100000;
const ALPINE_POPULATION = 500;
// Mountains of one name closer than this are the same one.
const SAME_MOUNTAIN_KM = 5;
// Without a mountain of the name at least this high, "Mount <query>" is asked for as well.
const LOW_NAMESAKE_M = 2000;
const MIN_ELEVATION = -450;
const MAX_ELEVATION = 8900;

const zoneFormats = new Map();

// Throws for a zone name the browser does not know, and for none: Intl would silently take the device's.
function zoneFormat(zone) {
  let format = zoneFormats.get(zone);
  if (!format) {
    if (typeof zone !== 'string' || !zone) throw new RangeError(`not a time zone: ${zone}`);
    format = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    });
    zoneFormats.set(zone, format);
  }
  return format;
}

export function knownZone(zone) {
  try {
    zoneFormat(zone);
    return true;
  } catch {
    return false;
  }
}

/** The zone to ask the API for: the place's own, GMT if the browser cannot show it, else the API's choice. */
export function requestZone(mountain) {
  if (!mountain.zone) return 'auto';
  return knownZone(mountain.zone) ? mountain.zone : 'GMT';
}

/** The zone a response is shown in: the one it was requested for, which the API names in it. */
export function dataZone(response) {
  return knownZone(response?.timezone) ? response.timezone : 'GMT';
}

export function zonedParts(ms, zone) {
  const p = Object.fromEntries(zoneFormat(zone).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute) };
}

/** Minutes east of UTC in `zone` at the instant `ms`. */
export function offsetMinutes(ms, zone) {
  const { date, hour, minute } = zonedParts(ms, zone);
  const local = Date.parse(`${date}T00:00:00Z`) + (hour * 60 + minute) * 60000;
  return Math.round((local - Math.floor(ms / 60000) * 60000) / 60000);
}

export function offsetLabel(minutes) {
  const abs = Math.abs(minutes);
  const rest = abs % 60 ? `:${String(abs % 60).padStart(2, '0')}` : '';
  return `UTC${minutes < 0 ? '-' : '+'}${Math.floor(abs / 60)}${rest}`;
}

/**
 * What to say about the clock the times are shown in, or ''.
 * requested: the place's zone if known; deviceOffset: minutes east of UTC.
 */
export function zoneNote(zone, requested, now, deviceOffset) {
  const offset = offsetMinutes(now, zone);
  if (requested && !knownZone(requested)) return t().zoneUnknown(offsetLabel(offset));
  return offset === deviceOffset ? '' : t().localTimes(offsetLabel(offset));
}

// Open-Meteo applies one UTC offset (the one valid at request time) to the whole series, so the
// strings are only wall clock time on one side of a DST change. For offsets with a fraction of an
// hour they are not wall clock time at all: the series is shifted by the offset truncated to whole
// hours (measured for +5:30, +5:45, +10:30, +13:45, -3:30 and -9:30), so 00:00 in Kathmandu is 00:45 there.
export function epochMs(time, offsetSeconds) {
  return Date.parse(`${time}:00Z`) - Math.trunc(offsetSeconds / 3600) * 3600000;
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
  // Data saved without the high levels, or with gaps, simply has fewer of them.
  const levels = [...PRESSURE_LEVELS, ...HIGH_LEVELS].map((p) => ({
    height: h[`geopotential_height_${p}hPa`]?.[i],
    speed: h[`wind_speed_${p}hPa`]?.[i],
    direction: h[`wind_direction_${p}hPa`]?.[i],
  })).filter((l) => [l.height, l.speed, l.direction].every((v) => typeof v === 'number'));
  // Wind from far below would understate a high summit, so it is missing rather than wrong.
  if (height > Math.max(...levels.map((l) => l.height)) + ABOVE_TOP_M) return null;
  return interpolateWind(levels, height);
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
    for (const [value, source] of [[h.gust, 'gust'], [h.free, 'free']]) {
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
export function levelList(summit, valley, kind = 'peak') {
  const isPeak = kind !== 'gps' && kind !== 'place';
  const levels = FIXED_LEVELS
    .filter((h) => (h < summit - 50 || (!isPeak && h > summit + 50)) && (valley == null || h > valley + 50))
    .map((h) => ({ key: `h${h}`, height: h }));
  if (valley != null && valley < summit - 50) {
    levels.unshift({ key: 'valley', height: valley });
  }
  levels.push({ key: 'summit', height: summit });
  return levels.sort((a, b) => a.height - b.height);
}

// Labels are made when shown, never stored: stored data must display in either language.
export function levelLabel({ key, height }, kind) {
  if (key === 'valley') return t().valleyLevel(height);
  return key === 'summit' ? `${summitLabel(kind)} ${height} m` : `${height} m`;
}

export function placeName(m) {
  return m.kind === 'gps' ? t().myLocation : m.name;
}

/** The line under the name. Regions of places found by search stay as they were saved. */
export function regionText(m) {
  if (m.kind === 'gps') {
    const degrees = (v) => v.toLocaleString(t().locale, { maximumFractionDigits: 3 });
    return t().coordinates(degrees(m.lat), degrees(m.lon));
  }
  return mountainId(m) === mountainId(START_MOUNTAIN) ? t().startRegion : m.region;
}

export function nearestLevel(levels, height) {
  return levels.reduce((best, l) => (Math.abs(l.height - height) < Math.abs(best.height - height) ? l : best));
}

export const WEBCAM_RADIUS_KM = 15;
const SUMMIT_VIEW_MIN_KM = 0.5;
const SUMMIT_VIEW_DEGREES = 30;
const SAME_SPOT_KM = 0.1;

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
    return t().webcam(titleCase(segment));
  }
  const place = camera.host.match(PLACE_SUBDOMAIN)?.[1];
  if (!place || ['backend', 'www', 'live-image'].includes(place)) return t().webcamFrom(camera.host);
  return t().webcam(titleCase(place));
}

/** "4 km nordwestlich · Blickrichtung Gipfel", as seen from the mountain. */
export function webcamDetails(camera, mountain) {
  const kind = kindKey(mountain.kind);
  const parts = [];
  if (camera.distance < SUMMIT_VIEW_MIN_KM) {
    parts.push(t().atTarget[kind]);
  } else {
    const metres = Math.round(camera.distance * 10) * 100;
    const distance = metres < 1000 ? `${metres} m` : `${Math.round(camera.distance)} km`;
    parts.push(`${distance} ${t().directions[Math.round(bearing(mountain, camera) / 45) % 8]}`);
  }
  if (camera.summitView) parts.push(t().facing[kind]);
  else if (camera.dir === 'all') parts.push(t().panorama);
  return parts.join(' · ');
}

export function webcamMapUrl({ lat, lon }) {
  return `https://opencctv.org/?lat=${lat.toFixed(3)}&lng=${lon.toFixed(3)}&zoom=11`;
}

export function osmUrl({ lat, lon }) {
  const [y, x] = [lat.toFixed(3), lon.toFixed(3)];
  return `https://www.openstreetmap.org/?mlat=${y}&mlon=${x}#map=14/${y}/${x}`;
}

export function kindKey(kind) {
  return kind === 'gps' || kind === 'place' ? kind : 'peak';
}

export function summitLabel(kind) {
  return t().target[kindKey(kind)];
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
  // Land lies down to about -430 m; -9999 stands for unknown.
  const valid = elevations.filter((e) => Number.isFinite(e) && e > -500);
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

const plain = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/ß/g, 'ss').trim();

export function inAlps({ lat, lon }) {
  return lat >= ALPS.latMin && lat <= ALPS.latMax && lon >= ALPS.lonMin && lon <= ALPS.lonMax;
}

// Some results have no country name, only its code.
function countryName({ country, country_code: code }) {
  if (country || !code) return country;
  try {
    return new Intl.DisplayNames([t().locale], { type: 'region' }).of(code);
  } catch {
    return code;
  }
}

const nameKey = (text) => plain(text).replace(/[^\p{L}\p{N}]/gu, '');
const withoutMountainWord = (text) => nameKey(plain(text).replace(MOUNTAIN_WORDS, ''));

/** The entries of volcanoes.json; anything malformed is skipped. */
export function parseVolcanoes(file) {
  if (!Array.isArray(file?.volcanoes)) throw new Error('unexpected volcano file');
  return file.volcanoes
    .filter(Array.isArray)
    .map(([name, de, en, other, country, lat, lon, elevation, zone]) => {
      const names = [name, de, en, ...(Array.isArray(other) ? other : [])].filter((n) => typeof n === 'string' && n);
      return {
        name, de, en, names, country, lat, lon, elevation, zone,
        keys: names.map(nameKey), shortKeys: names.map(withoutMountainWord),
      };
    })
    .filter((v) => typeof v.name === 'string' && v.name && [v.lat, v.lon, v.elevation].every(Number.isFinite));
}

function searchTerms(query) {
  return [...new Set([query, searchTerm(query)].map(nameKey).filter(Boolean))];
}

const usable = (r) => Number.isFinite(r.elevation) && r.elevation >= MIN_ELEVATION && r.elevation <= MAX_ELEVATION;

function geocoded(r, rank) {
  const name = Object.values(ALIASES).find((a) => a.from === r.name && rank === 0)?.to ?? r.name;
  return {
    rank,
    population: r.population ?? 0,
    keys: [r.name, name].map(nameKey),
    shortKeys: [r.name, name].map(withoutMountainWord),
    mountain: {
      name,
      region: [r.admin1, countryName(r)].filter(Boolean).join(', '),
      lat: r.latitude,
      lon: r.longitude,
      elevation: Math.round(r.elevation),
      kind: rank === 2 ? 'place' : 'peak',
      ...(r.timezone && { zone: r.timezone }),
    },
  };
}

function volcanic(v) {
  return {
    rank: 0,
    volcano: true,
    keys: v.keys,
    shortKeys: v.shortKeys,
    mountain: {
      name: v[t().lang] || v.name,
      region: countryName({ country_code: v.country }) ?? '',
      lat: v.lat,
      lon: v.lon,
      elevation: v.elevation,
      kind: 'peak',
      ...(v.zone && { zone: v.zone }),
    },
  };
}

// Best first; the second value orders within the first, the third is the height of mountains of one name.
function order(c, terms) {
  const { rank, mountain: m } = c;
  const exact = terms.some((q) => c.keys.includes(q));
  const named = exact || (rank === 0 && terms.some((q) => c.shortKeys.includes(q)));
  const alpine = inAlps(m);
  const height = rank === 0 ? -m.elevation : 0;
  if (alpine && exact && (rank < 2 || c.population >= ALPINE_POPULATION)) return [1, rank, height];
  if (rank === 2 && exact && c.population >= CITY_POPULATION) {
    return [2, terms.some((q) => MOUNTAIN_FIRST.includes(q)) ? 1.5 : 0, 0];
  }
  if (named) return [2, rank === 0 ? 1 : 2, height];
  if (alpine && rank < 2 && terms.some((q) => c.keys.some((k) => k.includes(q)))) return [3, rank, 0];
  return [4, 0, 0];
}

function kmApart(a, b) {
  const rad = Math.PI / 180;
  const x = (b.lon - a.lon) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  return 6371 * Math.hypot(x, (b.lat - a.lat) * rad);
}

function sameResult(a, b) {
  if (a.rank === 0 && b.rank === 0) {
    return kmApart(a.mountain, b.mountain) <= SAME_MOUNTAIN_KM && a.shortKeys.some((k) => b.shortKeys.includes(k));
  }
  return a.mountain.name === b.mountain.name && a.mountain.lat.toFixed(2) === b.mountain.lat.toFixed(2)
    && a.mountain.lon.toFixed(2) === b.mountain.lon.toFixed(2);
}

// Where both have a mountain, the list's name and height are shown, with the geocoder's finer region.
function merge(a, b) {
  if (!a.volcano === !b.volcano) return a;
  const [list, found] = a.volcano ? [a, b] : [b, a];
  return { ...list, mountain: { ...list.mountain, region: found.mountain.region || list.mountain.region } };
}

/**
 * Mountains, alpine features and places of a geocoding response and the matching volcanoes, best first:
 * Alpine results with exactly that name, then exact names elsewhere (large cities, mountains, the rest),
 * then Alpine mountains and features containing the query, then everything else in the API's order.
 */
export function rankResults(results = [], query = '', volcanoes = [], limit = SEARCH_LIMIT) {
  const terms = searchTerms(query);
  const candidates = results
    .filter((r) => usable(r) && featureRank(r.feature_code) !== null)
    .map((r) => geocoded(r, featureRank(r.feature_code)));
  // Volcanoes with that name, and from three letters on those containing it.
  const wanted = (v) => terms.some((q) => v.shortKeys.includes(q) || v.keys.some((k) => (q.length < 3 ? k === q : k.includes(q))));
  candidates.push(...volcanoes.filter(wanted).map(volcanic));
  const unique = [];
  for (const c of candidates
    .map((x) => ({ ...x, order: order(x, terms) }))
    // Stable, so the API's order stays within a group.
    .sort((a, b) => a.order[0] - b.order[0] || a.order[1] - b.order[1] || a.order[2] - b.order[2])) {
    const i = unique.findIndex((u) => sameResult(u, c));
    if (i < 0) unique.push(c);
    else unique[i] = merge(unique[i], c);
  }
  return unique.slice(0, limit).map((c) => c.mountain);
}

/** True for a single word without a mountain of exactly that name, or only much lower ones. */
export function needsMountQuery(query, results = [], volcanoes = []) {
  if (!/^\S+$/.test(query.trim())) return false;
  const terms = searchTerms(query);
  const high = (elevation, keys) => elevation >= LOW_NAMESAKE_M && terms.some((q) => keys.includes(q));
  return !results.some((r) => usable(r) && featureRank(r.feature_code) === 0
      && high(r.elevation, [nameKey(r.name), withoutMountainWord(r.name)]))
    && !volcanoes.some((v) => high(v.elevation, v.shortKeys) || high(v.elevation, v.keys));
}

/**
 * The search results for `query`. `fetch(name)` asks the geocoder, at most twice; the second time for
 * "Mount <query>", whose failure is ignored.
 */
export async function findPlaces(query, { fetch, volcanoes = [], signal }) {
  const results = await fetch(searchTerm(query));
  if (!signal?.aborted && needsMountQuery(query, results, volcanoes)) {
    const more = await fetch(`Mount ${searchTerm(query)}`).catch(() => []);
    return rankResults([...results, ...more], query, volcanoes);
  }
  return rankResults(results, query, volcanoes);
}

export function mountainId(m) {
  return `${m.kind === 'gps' ? 'gps:' : ''}${m.lat.toFixed(4)},${m.lon.toFixed(4)}`;
}

export function compass(degrees) {
  return t().compass[Math.round(degrees / 45) % 8];
}

const ICONS = {
  0: 'clear', 1: 'clear', 2: 'partly', 3: 'cloud',
  45: 'fog', 48: 'fog',
  51: 'drizzle', 53: 'drizzle', 55: 'drizzle', 56: 'sleet', 57: 'sleet',
  61: 'rain', 63: 'rain', 65: 'rain', 66: 'sleet', 67: 'sleet',
  71: 'snow', 73: 'snow', 75: 'snow', 77: 'snow',
  80: 'rain', 81: 'rain', 82: 'rain', 85: 'snow', 86: 'snow',
  95: 'thunder', 96: 'thunder', 99: 'thunder',
};

export function weather(code, isDay = true) {
  const text = t().weather[code] ?? t().unknownWeather;
  const icon = ICONS[code] ?? 'cloud';
  if (isDay || (icon !== 'clear' && icon !== 'partly')) return { text, icon };
  return { text, icon: icon === 'clear' ? 'night' : 'partlyNight' };
}

// Parts of a day in the place's local time: morning, afternoon, evening and the night, which runs into the following day.
const DAY_PARTS = [
  [6, 7, 8, 9, 10, 11],
  [12, 13, 14, 15, 16, 17],
  [18, 19, 20, 21],
  [22, 23, 0, 1, 2, 3, 4, 5],
];
const SNOW_CM_PER_MM = 0.7;

// Sums of the API's decimals must not miss a threshold by a rounding error.
const exact = (v) => Math.round(v * 1000) / 1000;
const total = (values) => exact(values.reduce((a, b) => a + b, 0));

const condition = (type, strength = null, atTimes = false) => ({ type, strength, atTimes });

function precipitationCondition(hours) {
  const rain = total(hours.map((h) => h.rain));
  const snow = total(hours.map((h) => h.snow));
  if (rain < 0.1 && snow < 0.1) return null;
  const snowWater = snow / SNOW_CM_PER_MM;
  const mixed = exact(Math.min(rain, snowWater) / (rain + snowWater)) >= 0.2;
  const wet = hours.filter((h) => h.rain > 0 || h.snow > 0).length;
  let type;
  let amount;
  let light = 0.5;
  let heavy = 2;
  if (mixed) {
    type = 'mixed';
    amount = rain + snowWater;
  } else if (rain >= snowWater) {
    type = 'rain';
    amount = rain;
  } else {
    type = 'snow';
    amount = snow;
    [light, heavy] = [0.3, 1];
  }
  const mean = exact(amount / wet);
  const strength = mean < light ? 'light' : mean >= heavy ? 'heavy' : null;
  return condition(type, strength, wet * 3 <= hours.length);
}

function partCondition(hours) {
  if (hours.some((h) => THUNDER.includes(h.code))) return condition('thunder');
  if (hours.some((h) => FREEZING_RAIN.includes(h.code))) return condition('freezingRain');
  const precipitation = precipitationCondition(hours);
  if (precipitation) return precipitation;
  if (hours.filter((h) => FOG.includes(h.code)).length * 2 >= hours.length) return condition('fog');
  const cloud = total(hours.map((h) => h.cloud)) / hours.length;
  const sunny = hours.filter((h) => h.isDay).length * 2 > hours.length;
  if (cloud < 20) return condition(sunny ? 'sunny' : 'clear');
  if (cloud < 50) return condition(sunny ? 'mostlySunny' : 'mostlyClear');
  return condition(cloud < 80 ? 'partly' : 'overcast');
}

const sameCondition = (a, b) => a.type === b.type && a.strength === b.strength && a.atTimes === b.atTimes;

/** Neighbouring parts with the same condition become one group. */
function groupParts(conditions) {
  const groups = [];
  conditions.forEach((c, i) => {
    if (!c) return;
    const last = groups.at(-1);
    if (last && sameCondition(last.condition, c) && last.parts.at(-1) === i - 1) last.parts.push(i);
    else groups.push({ condition: c, parts: [i] });
  });
  return groups;
}

// The higher of two {value, source}; a value that is not a number never wins.
function higher(peak, value, source) {
  return typeof value === 'number' && !(peak?.value >= value) ? { value, source } : peak;
}

/** What to say about a peak above the yellow threshold, or null. */
function describeWind(peak) {
  const severity = peak && windSeverity(peak.value);
  if (!severity) return null;
  // Rounded numbers must not look like they are below the threshold.
  const speed = Math.max(Math.round(peak.value), (severity === 'red' ? RED_KMH : YELLOW_KMH) + 1);
  return { severity, source: peak.source, speed };
}

// peaks: per part {value, source} or null.
function windSentence(peaks) {
  const indices = (severity) => peaks.flatMap((p, i) => (p && windSeverity(p.value) === severity ? [i] : []));
  const red = indices('red');
  const yellow = indices('yellow');
  const main = red.length ? red : yellow;
  if (!main.length) return '';
  const wind = describeWind(main.map((i) => peaks[i]).reduce((a, b) => higher(a, b.value, b.source)));
  return t().windSummary(wind, main, red.length > 0 && yellow.length > 0);
}

// The day's badge covers the hours before 6, the parts of the day do not, so hazards there are named first.
function earlySentence(hours, wind) {
  const hazards = [];
  if (hours.some((h) => THUNDER.includes(h.code))) hazards.push('thunder');
  if (hours.some((h) => FREEZING_RAIN.includes(h.code))) hazards.push('freezingRain');
  return t().earlySummary(hazards, wind);
}

/**
 * Text about the parts of the day `date` (in `zone`) that are not over at `now`, preceded by hazards
 * before 6 o'clock, or ''.
 * slots: hourSlots() of the chosen level; freeAt(ms): free-air wind speed there, or null.
 */
export function daySummary(slots, date, now, zone, freeAt = () => null) {
  const current = zonedParts(now, zone);
  const midnight = Date.parse(`${date}T00:00:00Z`);
  const next = new Date(midnight + 86400000).toISOString().slice(0, 10);
  const hours = DAY_PARTS.map(() => []);
  const early = [];
  for (const slot of slots) {
    // Cheap preselection; formatting every hour of the series for every day adds up.
    // Zones reach from UTC-12 to UTC+14, and the night ends 30 hours after the local midnight.
    if (slot.time < midnight - 15 * 3600000 || slot.time > midnight + 43 * 3600000 || slot.time + 3600000 <= now) continue;
    const local = zonedParts(slot.time, zone);
    if (local.date === date && local.hour < 6) early.push(slot);
    if (local.date !== (local.hour < 6 ? next : date)) continue;
    hours[DAY_PARTS.findIndex((part) => part.includes(local.hour))].push(slot);
  }

  const conditions = [];
  const peaks = [];
  let gusts = false;
  const peakOf = (slots) => slots.reduce((peak, h) => {
    if (typeof h.gust === 'number') gusts = true;
    return higher(higher(peak, h.gust, 'gust'), freeAt(h.time), 'free');
  }, null);
  DAY_PARTS.forEach((part, i) => {
    const expected = part.filter((hour) => {
      const day = hour < 6 ? next : date;
      return day > current.date || (day === current.date && hour >= current.hour);
    }).length;
    if (!expected || hours[i].length * 2 < expected) return;
    // hourSlots turns missing amounts into 0, so only a known total counts as data.
    const known = hours[i].filter((h) => [h.code, h.cloud, h.precipitation].every((v) => typeof v === 'number'));
    if (known.length * 2 >= expected) conditions[i] = partCondition(known);
    peaks[i] = peakOf(hours[i]);
  });
  const parts = Array.from(DAY_PARTS, (_, i) => peaks[i] ?? null);
  let earlyWind = describeWind(peakOf(early));
  // Already covered if the parts say "all day and night" with at least this severity.
  const allDay = parts.map((p) => p && windSeverity(p.value));
  if (allDay.every((s) => s && s === allDay[0]) && (allDay[0] === 'red' || earlyWind?.severity === 'yellow')) earlyWind = null;
  // Without any gusts the picture is too incomplete to say anything about wind.
  return [earlySentence(early, gusts ? earlyWind : null), t().weatherSummary(groupParts(conditions)), gusts ? windSentence(parts) : '']
    .filter(Boolean).join(' ');
}

export function ageText(ms) {
  return t().age(ms);
}
