// Prove that nothing depends on the device's time zone.
process.env.TZ = 'America/New_York';

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as L from '../../bergwetter/logic.js';

// Recorded Open-Meteo geocoding responses, reduced to the fields in use (place names: GeoNames, CC BY 4.0).
const places = JSON.parse(readFileSync(new URL('places.json', import.meta.url)));

const series = (first, hours, offset) => ({
  utc_offset_seconds: offset,
  hourly: { time: Array.from({ length: hours }, (_, i) => new Date(Date.parse(first + ':00Z') + i * 3600000).toISOString().slice(0, 16)) },
});
const at = (r, iso) => { const i = L.currentIndex(r, Date.parse(iso)); return i < 0 ? null : r.hourly.time[i]; };

test('device zone is not Berlin in this run', () => {
  assert.equal(Intl.DateTimeFormat().resolvedOptions().timeZone, 'America/New_York');
});

test('current hour in winter, independent of the device zone', () => {
  const r = series('2026-12-25T00:00', 72, 3600);
  assert.equal(at(r, '2026-12-25T06:59:59Z'), '2026-12-25T07:00');
  assert.equal(at(r, '2026-12-25T07:00:00Z'), '2026-12-25T08:00');
  assert.equal(at(r, '2026-12-24T23:00:00Z'), '2026-12-25T00:00');
});

test('autumn DST change: series with the old offset stays on the right hour', () => {
  const r = series('2026-10-24T00:00', 96, 7200);
  const i = L.currentIndex(r, Date.parse('2026-10-25T01:30:00Z'));
  const t = L.epochMs(r.hourly.time[i], 7200);
  assert.equal(t, Date.parse('2026-10-25T01:00:00Z'));
  assert.equal(L.berlinParts(t).hour, 2);
  assert.equal(L.berlinParts(Date.parse('2026-10-25T00:00:00Z')).hour, 2);
});

test('spring DST change: 02:00 local does not exist, labels skip it', () => {
  const r = series('2026-03-28T00:00', 96, 3600);
  const before = r.hourly.time[L.currentIndex(r, Date.parse('2026-03-29T00:30:00Z'))];
  const after = r.hourly.time[L.currentIndex(r, Date.parse('2026-03-29T01:30:00Z'))];
  assert.equal(L.berlinParts(L.epochMs(before, 3600)).hour, 1);
  assert.equal(L.berlinParts(L.epochMs(after, 3600)).hour, 3);
});

test('stale or future data has no current hour', () => {
  const r = series('2026-12-20T00:00', 48, 3600);
  assert.equal(L.currentIndex(r, Date.parse('2026-12-25T07:00:00Z')), -1);
  assert.equal(L.currentIndex(r, Date.parse('2026-12-19T00:00:00Z')), -1);
});

test('gusts and precipitation come from the following timestamp; rain includes showers', () => {
  const r = series('2026-12-25T00:00', 24, 3600);
  for (const key of ['temperature_2m', 'apparent_temperature', 'weather_code', 'cloud_cover', 'wind_speed_10m', 'wind_direction_10m', 'is_day',
    'freezing_level_height', 'wind_gusts_10m', 'precipitation_probability', 'precipitation', 'rain', 'showers', 'snowfall']) {
    r.hourly[key] = r.hourly.time.map((_, i) => i);
  }
  r.hourly.rain[6] = 1;
  r.hourly.showers[6] = 2;
  r.hourly.wind_gusts_10m[6] = 99;
  const [slot] = L.hourSlots(r, 5, 1);
  assert.equal(slot.rain, 3);
  assert.equal(slot.gust, 99);
  assert.equal(slot.temp, r.hourly.temperature_2m[5]);
  assert.equal(L.hourSlots(r, r.hourly.time.length - 1, 5).length, 1);
});

test('precipitation type', () => {
  assert.equal(L.precipitationType({ rain: 0.5 }), 'rain');
  assert.equal(L.precipitationType({ snow: 0.5 }), 'snow');
  assert.equal(L.precipitationType({ rain: 0.1, snow: 0.1 }), 'mixed');
  assert.equal(L.precipitationType({}), 'none');
});

const levels = [{ height: 1500, speed: 20, direction: 350 }, { height: 2500, speed: 60, direction: 10 }];

test('wind interpolation is linear in height', () => {
  assert.equal(L.interpolateWind(levels, 2000).speed, 40);
  assert.equal(L.interpolateWind(levels, 1750).speed, 30);
});

test('wind direction across north', () => {
  const d = L.interpolateWind(levels.map((l) => ({ ...l, speed: 30 })), 2000).direction;
  assert.ok(d < 0.001 || d > 359.999, String(d));
});

test('wind clamps outside the range, ignores nulls, handles empty', () => {
  assert.deepEqual(L.interpolateWind(levels, 500), { speed: 20, direction: 350 });
  assert.deepEqual(L.interpolateWind(levels, 5000), { speed: 60, direction: 10 });
  assert.equal(L.interpolateWind([...levels, { height: 2000, speed: null, direction: 0 }], 2000).speed, 40);
  assert.equal(L.interpolateWind([], 2000), null);
});

test('free wind is interpolated between pressure levels at the right hour', () => {
  const wind = series('2026-12-25T00:00', 48, 3600);
  L.PRESSURE_LEVELS.forEach((p, k) => {
    wind.hourly[`geopotential_height_${p}hPa`] = wind.hourly.time.map(() => 1000 * (k + 1));
    wind.hourly[`wind_speed_${p}hPa`] = wind.hourly.time.map((_, i) => 10 * (k + 1) + i);
    wind.hourly[`wind_direction_${p}hPa`] = wind.hourly.time.map(() => 270);
  });
  const ms = L.epochMs(wind.hourly.time[30], 3600);
  assert.equal(L.freeWindAt(wind, 2500, ms).speed, 55);
  assert.equal(L.freeWindAt(wind, 2500, ms + 1e10), null);
  assert.equal(L.freeWindAt(null, 2500, ms), null);
});

test('free wind not used near the valley', () => {
  assert.equal(L.freeWindApplies(800, 800), false);
  assert.equal(L.freeWindApplies(1099, 800), false);
  assert.equal(L.freeWindApplies(1100, 800), true);
  assert.equal(L.freeWindApplies(800, null), true);
});

const hour = (gust, free = null, time = 0) => ({ gust, free, time });

test('warning thresholds are strictly above 50 and 75', () => {
  const sev = (v) => L.computeWarnings([hour(v)], []).wind?.severity ?? null;
  assert.equal(sev(50), null);
  assert.equal(sev(50.1), 'yellow');
  assert.equal(sev(75), 'yellow');
  assert.equal(sev(75.1), 'red');
});

test('warning uses the larger of gusts and free wind and names source and time', () => {
  const w = L.computeWarnings([hour(40, 55, 1), hour(60, 80, 2), hour(70, null, 3)], []).wind;
  assert.deepEqual(w, { severity: 'red', value: 80, source: 'Höhenwind', time: 2 });
});

test('thunderstorm codes in any loaded level', () => {
  for (const code of [95, 96, 99]) {
    assert.deepEqual(L.computeWarnings([], [[{ code: 3, time: 1 }], [{ code, time: 5 }]]).thunder, { severity: 'red', time: 5 });
  }
  assert.equal(L.computeWarnings([], [[{ code: 94, time: 1 }, { code: 82, time: 2 }]]).thunder, null);
});

const heights = (l) => l.map((x) => x.key === 'valley' || x.key === 'summit' ? `${x.key}:${x.height}` : x.height);

test('level list for a 2047 m summit', () => {
  assert.deepEqual(heights(L.levelList(2047, 600)), ['valley:600', 1500, 'summit:2047']);
});
test('level list for a 3798 m summit', () => {
  assert.deepEqual(heights(L.levelList(3798, 1600)), ['valley:1600', 2000, 3000, 'summit:3798']);
  assert.deepEqual(heights(L.levelList(3798, 900)), ['valley:900', 1500, 2000, 3000, 'summit:3798']);
});
test('level list: 50 m margin, no valley, Zugspitze', () => {
  assert.deepEqual(heights(L.levelList(2962, 800)), ['valley:800', 1500, 2000, 'summit:2962']);
  assert.deepEqual(heights(L.levelList(3040, 1460)), ['valley:1460', 2000, 'summit:3040']);
  assert.deepEqual(heights(L.levelList(2962, null)), [1500, 2000, 'summit:2962']);
});
test('level list for towns and GPS positions also offers greater heights', () => {
  assert.deepEqual(heights(L.levelList(720, 690, 'Standort')), ['summit:720', 1500, 2000, 3000]);
  assert.deepEqual(heights(L.levelList(708, 650, 'Ort')), ['valley:650', 'summit:708', 1500, 2000, 3000]);
  assert.deepEqual(heights(L.levelList(1480, 700, 'Standort')), ['valley:700', 'summit:1480', 2000, 3000]);
  assert.deepEqual(heights(L.levelList(3100, 1400, 'Standort')), ['valley:1400', 1500, 2000, 3000, 'summit:3100']);
});

test('valley estimate', () => {
  assert.equal(L.ringPoints(47.4212, 10.9852).length, 73);
  assert.equal(L.valleyHeight([2962, 799, 1200, -9999, NaN]), 800);
  assert.equal(L.valleyHeight([]), null);
});

const search = (n) => L.rankResults(places[n]);

test('Matterhorn: Alpine peak only, not Nevada', () => {
  const r = search('Matterhorn');
  assert.ok(r.length >= 1);
  assert.equal(r[0].name, 'Matterhorn');
  assert.equal(r[0].kind, 'peak');
  assert.ok(r.every((m) => m.lon > 4.5 && m.lon < 17));
});
test('Triglav: the Slovenian one', () => {
  const r = search('Triglav');
  assert.equal(r[0].name, 'Triglav');
  assert.match(r[0].region, /Slowenien/);
  assert.ok(r.every((m) => m.lat > 43.5 && m.lon < 17));
});
test('Ortler: alias query, shown as Ortler', () => {
  assert.equal(L.searchTerm('  Ortler '), 'Ortles');
  assert.equal(L.searchTerm('Watzmann'), 'Watzmann');
  assert.deepEqual(search('Ortler'), []);
  const r = search('Ortles');
  assert.equal(r[0].name, 'Ortler');
  assert.equal(r[0].elevation, 3905);
});
test('ranking: junk dropped, mountains before settlements, at most 5', () => {
  const base = { latitude: 47, longitude: 11, country: 'Österreich' };
  const r = L.rankResults([
    { ...base, name: 'Dorf', feature_code: 'PPL', elevation: 900 },
    { ...base, name: 'Müll', feature_code: 'MT', elevation: -9999 },
    { ...base, name: 'See', feature_code: 'LK', elevation: 900 },
    ...[1, 2, 3, 4, 5].map((i) => ({ ...base, latitude: 46 + i / 10, name: `Gipfel${i}`, feature_code: 'PK', elevation: 2000 })),
  ]);
  assert.equal(r.length, 5);
  assert.ok(r.every((m) => m.name.startsWith('Gipfel')));
  assert.equal(r[0].region, 'Österreich');
  assert.deepEqual(L.rankResults(undefined), []);
});

test('weather texts and compass', () => {
  assert.equal(L.weather(0, false).icon, 'night');
  assert.equal(L.weather(95).text, 'Gewitter');
  assert.equal(L.compass(315), 'NW');
  assert.equal(L.compass(359), 'N');
  assert.equal(L.ageText(3600000), 'vor 1 Stunde');
});
