// The device is in neither of the tested zones.
process.env.TZ = 'Europe/Vienna';

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as L from '../../bergwetter/logic.js';
import { setLanguage, t } from '../../bergwetter/i18n.js';
import { fetchLevels, fetchWind } from '../../bergwetter/api.js';

const HOUR = 3600000;
const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 24 * HOUR).toISOString().slice(0, 10);

// Recorded responses of one place in its own zone, each row with the label of the GMT response that has
// the same temperature and pressure: [label, GMT label, temperature_2m, pressure_msl].
const fractional = JSON.parse(readFileSync(new URL('fractional.json', import.meta.url)));

test('epochMs: fractional offsets, as measured against GMT', () => {
  assert.deepEqual(fractional.map((z) => z.utc_offset_seconds / 3600), [-3.5, -9.5, 5.75, 5.5, 10.5, 13.75]);
  for (const { timezone, utc_offset_seconds: offset, rows } of fractional) {
    assert.equal(rows.length, 4, timezone);
    for (const [label, gmt] of rows) assert.equal(L.epochMs(label, offset), Date.parse(`${gmt}Z`), `${timezone} ${label}`);
  }
});

test('epochMs: whole-hour offsets', () => {
  for (const [offset, utc] of [[3600, '2026-12-29T23:00Z'], [-32400, '2026-12-30T09:00Z'], [46800, '2026-12-29T11:00Z'], [0, '2026-12-30T00:00Z']]) {
    assert.equal(L.epochMs('2026-12-30T00:00', offset), Date.parse(utc));
  }
});

test('the labels of a fractional zone are shown with their minutes', () => {
  const clock = (label, offset, zone) => L.zonedParts(L.epochMs(label, offset), zone);
  assert.deepEqual(clock('2026-12-31T00:00', 20700, 'Asia/Kathmandu'), { date: '2026-12-31', hour: 0, minute: 45 });
  assert.deepEqual(clock('2026-12-31T00:00', 19800, 'Asia/Kolkata'), { date: '2026-12-31', hour: 0, minute: 30 });
  assert.deepEqual(clock('2026-12-31T00:00', -12600, 'America/St_Johns'), { date: '2026-12-30', hour: 23, minute: 30 });
  assert.equal(t().hourLabel('00', '45'), '00:45 Uhr');
  assert.equal(t().hourLabel('00', '00'), '00 Uhr');
});

// A response as the API shapes it: hourly labels from 00:00 of `first` under one offset.
function response(zone, offset, first, days) {
  const time = Array.from({ length: days * 24 }, (_, i) => new Date(Date.parse(`${first}T00:00Z`) + i * HOUR).toISOString().slice(0, 16));
  const fill = (v) => time.map(() => v);
  return {
    timezone: zone,
    utc_offset_seconds: offset,
    hourly: {
      time, weather_code: fill(3), cloud_cover: fill(100), precipitation: fill(0), rain: fill(0), showers: fill(0),
      snowfall: fill(0), wind_gusts_10m: fill(10), is_day: fill(0), temperature_2m: fill(0), apparent_temperature: fill(0),
      wind_speed_10m: fill(0), wind_direction_10m: fill(0), freezing_level_height: fill(0), precipitation_probability: fill(0),
    },
  };
}

// The instant at which clocks showing UTC+hours read `local`.
const instant = (local, hours) => Date.parse(`${local}:00Z`) - hours * HOUR;

/** A thunderstorm in the one hour that contains `ms`, and what the summary of `date` says about it. */
function thunder(r, ms, date, now) {
  const slots = L.hourSlots(r, 0, r.hourly.time.length);
  const hit = slots.filter((s) => s.time <= ms && ms < s.time + HOUR);
  assert.equal(hit.length, 1, 'the series covers the instant once');
  hit[0].code = 95;
  return { summary: L.daySummary(slots, date, now, r.timezone), slot: hit[0] };
}

// zone, offset of the request, today, offset at the end of the series.
const PLACES = [
  ['America/Anchorage', -9, '2026-12-30', -9],
  ['Pacific/Auckland', 13, '2026-12-30', 13],
  ['Asia/Kathmandu', 5.75, '2026-12-30', 5.75],
  // Clocks change outside Europe: New York springs forward on 14 March, Auckland falls back on 4 April.
  ['America/New_York', -5, '2027-03-13', -4],
  ['Pacific/Auckland', 13, '2027-04-03', 12],
];

for (const [zone, offset, today, later] of PLACES) {
  // Yesterday, today and the seven days after it, as requested.
  const first = addDays(today, -1);
  const last = addDays(first, 8);
  const lastListed = addDays(today, 6);
  const make = () => response(zone, offset * 3600, first, 9);
  const noon = instant(`${today}T12:00`, offset);
  const early = instant(`${addDays(first, -1)}T00:00`, offset);
  const name = `${zone} from ${today}`;

  test(`${name}: every part of the day follows the local clock`, () => {
    for (const [date, hours] of [[today, offset], [addDays(today, 3), later], [lastListed, later]]) {
      for (const [local, expected] of [
        ['06:50', /^Vormittags (zeitweise )?Gewitter,/], ['13:50', /nachmittags Gewitter,/i], ['19:50', /abends Gewitter,/],
        ['23:50', /nachts Gewitter\.$/], ['03:50', /^Vor 6 Uhr Gewitter\./],
      ]) {
        const { summary } = thunder(make(), instant(`${date}T${local}`, hours), date, early);
        assert.match(summary, expected, `${date} ${local}`);
      }
      // The night runs into the next day.
      assert.match(thunder(make(), instant(`${addDays(date, 1)}T03:50`, hours), date, early).summary, /nachts Gewitter\.$/, date);
    }
  });

  test(`${name}: first and last day of the series`, () => {
    assert.match(thunder(make(), instant(`${first}T13:50`, offset), first, early).summary, /nachmittags Gewitter,/i);
    // The last day has no following night.
    const { summary } = thunder(make(), instant(`${last}T13:50`, later), last, early);
    assert.match(summary, /nachmittags Gewitter,/i);
    assert.doesNotMatch(summary, /nachts|Nacht/);
  });

  test(`${name}: current hour and warnings`, () => {
    const r = make();
    for (const local of [`${today}T00:05`, `${today}T12:10`, `${today}T23:55`]) {
      const now = instant(local, offset);
      const i = L.currentIndex(r, now);
      assert.ok(i >= 0, local);
      const start = L.epochMs(r.hourly.time[i], r.utc_offset_seconds);
      assert.ok(start <= now && now < start + HOUR, local);
    }
    const tonight = instant(`${today}T23:50`, offset);
    const { slot } = thunder(r, tonight, today, noon);
    r.hourly.weather_code[slot.index] = 95;
    const hours = L.hourSlots(r, L.currentIndex(r, noon), 24);
    const warnings = L.computeWarnings(hours.map((h) => ({ time: h.time, gust: h.gust, free: null })), [hours]);
    assert.equal(warnings.thunder.time, slot.time);
    assert.equal(L.zonedParts(warnings.thunder.time, zone).date, today);
    assert.equal(t().when(warnings.thunder.time, true, zone), `heute ${String(L.zonedParts(slot.time, zone).hour).padStart(2, '0')}:${String(L.zonedParts(slot.time, zone).minute).padStart(2, '0')} Uhr`);
  });
}

test('without the day before, a fractional zone would have no current hour after midnight', () => {
  const now = instant('2026-12-30T00:05', 5.75);
  assert.equal(L.currentIndex(response('Asia/Kathmandu', 20700, '2026-12-30', 8), now), -1);
  assert.ok(L.currentIndex(response('Asia/Kathmandu', 20700, '2026-12-29', 9), now) >= 0);
});

test('switching places: each response is worded on its own clock', () => {
  const ms = Date.parse('2026-12-30T20:30:00Z');
  const zones = ['Europe/Berlin', 'America/Anchorage', 'Pacific/Auckland', 'Europe/Berlin'];
  assert.deepEqual(zones.map((timezone) => t().when(ms, false, L.dataZone({ timezone }))),
    ['Mi., 21:30 Uhr', 'Mi., 11:30 Uhr', 'Do., 09:30 Uhr', 'Mi., 21:30 Uhr']);
  assert.deepEqual(zones.map((zone) => t().weekday(ms, zone)), ['Mi', 'Mi', 'Do', 'Mi']);
  assert.throws(() => t().when(ms, false), RangeError);
  assert.throws(() => t().weekday(ms), RangeError);
  assert.throws(() => L.zonedParts(ms), RangeError);
  assert.throws(() => L.daySummary([], '2026-12-30', ms), RangeError);
});

test('request zone, unknown zones and saved data without a zone', () => {
  assert.equal(L.requestZone({ zone: 'Asia/Kathmandu' }), 'Asia/Kathmandu');
  assert.equal(L.requestZone({}), 'auto');
  assert.equal(L.requestZone({ zone: 'Mars/Olympus' }), 'GMT');
  assert.equal(L.dataZone({ timezone: 'Europe/Berlin' }), 'Europe/Berlin');
  assert.equal(L.dataZone({ timezone: 'Mars/Olympus' }), 'GMT');
  assert.equal(L.dataZone({}), 'GMT');
  assert.equal(L.START_MOUNTAIN.zone, 'Europe/Berlin');
});

test('note about the clock, only when it differs from the device', () => {
  const now = Date.parse('2026-12-30T20:30:00Z');
  assert.equal(L.zoneNote('Europe/Berlin', 'Europe/Berlin', now, 60), '');
  assert.equal(L.zoneNote('Europe/Zurich', undefined, now, 60), '');
  assert.equal(L.zoneNote('Asia/Kathmandu', 'Asia/Kathmandu', now, 60), 'Alle Zeiten in Ortszeit (UTC+5:45).');
  assert.equal(L.zoneNote('America/St_Johns', undefined, now, 60), 'Alle Zeiten in Ortszeit (UTC-3:30).');
  assert.match(L.zoneNote('GMT', 'Mars/Olympus', now, 0), /kennt die Zeitzone.*GMT \(UTC\+0\)/);
  setLanguage('en');
  try {
    assert.equal(L.zoneNote('Asia/Kathmandu', 'Asia/Kathmandu', now, 60), 'All times are local to this place (UTC+5:45).');
  } finally {
    setLanguage('de');
  }
});

// Heights as the API gives them in mid latitudes, one wind speed per level.
function wind(levels) {
  const r = response('Asia/Kathmandu', 20700, '2026-12-30', 1);
  for (const [p, height, speed] of levels) {
    r.hourly[`geopotential_height_${p}hPa`] = r.hourly.time.map(() => height);
    r.hourly[`wind_speed_${p}hPa`] = r.hourly.time.map(() => speed);
    r.hourly[`wind_direction_${p}hPa`] = r.hourly.time.map(() => 270);
  }
  return r;
}
const LOW = [[850, 1500, 20], [700, 3100, 40], [600, 4300, 60], [500, 5700, 80]];

test('free wind at 8,848 m uses the high levels, and is missing without them', () => {
  const ms = Date.parse('2026-12-30T06:00:00Z');
  const full = wind([...LOW, [400, 7400, 120], [300, 9400, 180]]);
  assert.ok(Math.abs(L.freeWindAt(full, 8848, ms).speed - (120 + 60 * (1448 / 2000))) < 1e-9);
  // Saved data without 400 and 300 hPa: no value instead of the wind 3 km below.
  assert.equal(L.freeWindAt(wind(LOW), 8848, ms), null);
  assert.equal(L.freeWindAt(wind([...LOW, [400, null, null], [300, null, null]]), 8848, ms), null);
  assert.equal(L.freeWindAt(wind(LOW), 6000, ms).speed, 80);
  assert.equal(L.freeWindAt(wind(LOW), 4810, ms).speed > 60, true);
});

test('levels and valley at the extremes', () => {
  const heights = (l) => l.map((x) => `${x.key}:${x.height}`);
  assert.deepEqual(heights(L.levelList(8848, 5200)), ['valley:5200', 'summit:8848']);
  assert.deepEqual(heights(L.levelList(1345, 20)), ['valley:20', 'summit:1345']);
  assert.deepEqual(heights(L.levelList(-258, -400, 'place')), ['valley:-400', 'summit:-258', 'h1500:1500', 'h2000:2000', 'h3000:3000']);
  assert.equal(L.valleyHeight([-258, -431, -9999]), -430);
});

test('requests: zone, day before, and the high levels only above 5,000 m', async () => {
  const urls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => {
    urls.push(new URL(url).searchParams);
    return { ok: true, json: async () => ({ hourly: {}, daily: {} }) };
  };
  try {
    await fetchLevels({ lat: 1, lon: 2, zone: 'Asia/Kathmandu' }, [8848]);
    await fetchLevels({ lat: 1, lon: 2 }, [100]);
    await fetchWind({ lat: 1, lon: 2, elevation: 5001, zone: 'Mars/Olympus' });
    await fetchWind({ lat: 1, lon: 2, elevation: 5000 });
  } finally {
    globalThis.fetch = original;
  }
  assert.deepEqual(urls.map((u) => u.get('timezone')), ['Asia/Kathmandu', 'auto', 'GMT', 'auto']);
  assert.deepEqual(urls.map((u) => [u.get('past_days'), u.get('forecast_days')]), Array(4).fill(['1', '8']));
  assert.deepEqual(urls.slice(2).map((u) => /_400hPa.*_300hPa|_300hPa/.test(u.get('hourly'))), [true, false]);
});
