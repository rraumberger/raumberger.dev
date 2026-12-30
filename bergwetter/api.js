import { HIGH_LEVELS, HIGH_SUMMIT_M, PRESSURE_LEVELS, requestZone, ringPoints, valleyHeight } from './logic.js';

const FORECAST = 'https://api.open-meteo.com/v1/forecast';
const ELEVATION = 'https://api.open-meteo.com/v1/elevation';
const GEOCODING = 'https://geocoding-api.open-meteo.com/v1/search';
const HOURLY = 'temperature_2m,apparent_temperature,precipitation_probability,precipitation,rain,showers,snowfall,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,wind_gusts_10m,freezing_level_height,is_day';
const DAILY = 'weather_code,temperature_2m_max,temperature_2m_min,rain_sum,showers_sum,snowfall_sum,wind_gusts_10m_max,sunshine_duration';
// The list shows 7 days; the night of the last one needs the hours of the day after.
const FORECAST_DAYS = 8;
// East of Greenwich a zone with a fraction of an hour starts its series after local midnight
// (see epochMs), so the current hour would be missing until then without the day before.
const PAST_DAYS = 1;

export class ApiError extends Error {
  constructor(status) {
    super(`HTTP ${status}`);
    this.status = status;
  }
}

async function getJson(base, params, signal) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort);
  const timer = setTimeout(abort, 12000);
  try {
    if (signal?.aborted) abort();
    const response = await fetch(`${base}?${new URLSearchParams(params)}`, { signal: controller.signal });
    if (!response.ok) throw new ApiError(response.status);
    return await response.json();
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

export async function fetchLevels(mountain, heights, signal) {
  const { lat, lon } = mountain;
  const data = await getJson(FORECAST, {
    latitude: heights.map(() => lat).join(','),
    longitude: heights.map(() => lon).join(','),
    elevation: heights.join(','),
    hourly: HOURLY,
    daily: DAILY,
    timezone: requestZone(mountain),
    forecast_days: FORECAST_DAYS,
    past_days: PAST_DAYS,
  }, signal);
  const list = Array.isArray(data) ? data : [data];
  if (list.length !== heights.length || !list.every((d) => d.hourly && d.daily)) throw new Error('unexpected response');
  return list;
}

export async function fetchWind(mountain, signal) {
  const { lat, lon, elevation } = mountain;
  const hourly = [...PRESSURE_LEVELS, ...(elevation > HIGH_SUMMIT_M ? HIGH_LEVELS : [])]
    .flatMap((p) => [`wind_speed_${p}hPa`, `wind_direction_${p}hPa`, `geopotential_height_${p}hPa`])
    .join(',');
  return getJson(FORECAST, {
    latitude: lat, longitude: lon, hourly, timezone: requestZone(mountain), forecast_days: FORECAST_DAYS, past_days: PAST_DAYS,
  }, signal);
}

export async function fetchTerrain({ lat, lon }, signal) {
  const points = ringPoints(lat, lon);
  const data = await getJson(ELEVATION, {
    latitude: points.map((p) => p[0]).join(','),
    longitude: points.map((p) => p[1]).join(','),
  }, signal);
  return { centre: Math.round(data.elevation[0]), valley: valleyHeight(data.elevation) };
}

export async function fetchPlaces(name, language, signal) {
  // 100 is the most the API gives; common names bury the mountain far down.
  const data = await getJson(GEOCODING, { name, count: 100, language, format: 'json' }, signal);
  return data.results ?? [];
}
