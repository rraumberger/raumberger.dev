// Prove that nothing depends on the device's time zone.
process.env.TZ = 'America/New_York';

import test from 'node:test';
import assert from 'node:assert/strict';
import { daySummary, hourSlots } from '../../bergwetter/logic.js';

const HOUR = 3600000;
const DATE = '2026-12-30';
const BEFORE = Date.parse('2026-12-29T12:00:00Z');
const ZONE = 'Europe/Berlin';
const V = [6, 12]; // local hour ranges of the parts, night counted past midnight
const N = [12, 18];
const A = [18, 22];
const NIGHT = [22, 30];

// Hourly slots from 00:00 Berlin (winter, UTC+1) of DATE. `edit(slot, hour)` shapes them.
function slots(edit = () => {}, hours = 48) {
  return Array.from({ length: hours }, (_, hour) => {
    const slot = {
      time: Date.parse(`${DATE}T00:00:00Z`) + (hour - 1) * HOUR,
      code: 3, cloud: 100, rain: 0, snow: 0, precipitation: 0, gust: 10, isDay: hour % 24 >= 8 && hour % 24 < 17,
    };
    edit(slot, hour);
    return slot;
  });
}
const within = ([from, to], values) => (slot, hour) => { if (hour >= from && hour < to) Object.assign(slot, values); };
const all = (...edits) => (slot, hour) => edits.forEach((e) => e(slot, hour));
const text = (edit, now = BEFORE, free) => daySummary(slots(edit), DATE, now, ZONE, free);
const everywhere = (values) => text((slot) => Object.assign(slot, values));
const morning = (values) => text(within(V, values)).match(/^Vormittags ([^,]*),/)?.[1];
const berlin = (iso) => Date.parse(`${iso}:00+01:00`);

test('all four parts alike', () => {
  assert.equal(everywhere({}), 'Tag und Nacht bedeckt.');
});

test('one sentence naming the four parts', () => {
  const edit = all(within(V, { snow: 0.2 }), within(N, { snow: 0.5 }), within(A, { cloud: 0 }), within(NIGHT, { cloud: 30 }));
  assert.equal(text(edit), 'Vormittags leichter Schneefall, nachmittags Schneefall, abends klar, nachts meist klar.');
});

test('cloud cover thresholds, by day and in the dark', () => {
  for (const [cloud, day, dark] of [[0, 'sonnig', 'klar'], [19.9, 'sonnig', 'klar'], [20, 'meist sonnig', 'meist klar'],
    [49.9, 'meist sonnig', 'meist klar'], [50, 'wechselnd bewölkt', 'wechselnd bewölkt'], [79.9, 'wechselnd bewölkt', 'wechselnd bewölkt'],
    [80, 'bedeckt', 'bedeckt'], [100, 'bedeckt', 'bedeckt']]) {
    assert.equal(everywhere({ cloud, isDay: true }), `Tag und Nacht ${day}.`);
    assert.equal(everywhere({ cloud, isDay: false }), `Tag und Nacht ${dark}.`);
  }
});

test('day or dark by the majority of hours; a tie is dark', () => {
  assert.equal(morning({ cloud: 0, isDay: true }), 'sonnig');
  const half = (slot, hour) => within(V, { cloud: 0, isDay: hour >= 9 })(slot, hour);
  assert.match(text(half), /^Vormittags klar,/);
});

test('sonnig and klar are not merged', () => {
  const edit = (slot, hour) => { slot.cloud = 0; slot.isDay = hour < 18; };
  assert.equal(text(edit), 'Vormittags und nachmittags sonnig, abends und nachts klar.');
});

test('rain thresholds', () => {
  assert.equal(morning({ rain: 0.1 }), 'leichter Regen');
  assert.equal(morning({ rain: 0.49 }), 'leichter Regen');
  assert.equal(morning({ rain: 0.5 }), 'Regen');
  assert.equal(morning({ rain: 1.9 }), 'Regen');
  assert.equal(morning({ rain: 2 }), 'kräftiger Regen');
});

test('snow thresholds', () => {
  assert.equal(morning({ snow: 0.29 }), 'leichter Schneefall');
  assert.equal(morning({ snow: 0.3 }), 'Schneefall');
  assert.equal(morning({ snow: 0.99 }), 'Schneefall');
  assert.equal(morning({ snow: 1 }), 'kräftiger Schneefall');
});

test('dry below 0.1 mm and 0.1 cm in total', () => {
  const one = (values) => text(within([6, 7], values));
  assert.equal(one({ rain: 0.09, snow: 0.09 }), 'Tag und Nacht bedeckt.');
  assert.match(one({ rain: 0.1 }), /^Vormittags zeitweise leichter Regen,/);
  assert.match(one({ snow: 0.1 }), /^Vormittags zeitweise leichter Schneefall,/);
});

test('Schneeregen from a share of 20 % of the water', () => {
  assert.equal(morning({ rain: 0.2, snow: 0.56 }), 'Schneeregen'); // 0.2 mm of 1.0 mm
  assert.equal(morning({ rain: 0.19, snow: 0.56 }), 'Schneefall');
  assert.equal(morning({ rain: 0.8, snow: 0.14 }), 'Schneeregen'); // 0.2 mm of 1.0 mm snow water
  assert.equal(morning({ rain: 0.8, snow: 0.13 }), 'Regen');
  assert.equal(morning({ rain: 0.1, snow: 0.07 }), 'leichter Schneeregen');
  assert.equal(morning({ rain: 1.5, snow: 0.7 }), 'kräftiger Schneeregen');
});

test('zeitweise when at most a third of the hours are wet; intensity over the wet hours only', () => {
  assert.match(text(within([6, 8], { rain: 3 })), /^Vormittags zeitweise kräftiger Regen,/);
  assert.match(text(within([6, 9], { rain: 1 })), /^Vormittags Regen,/);
});

test('thunderstorm and freezing rain win, from a single hour', () => {
  for (const code of [95, 96, 99]) assert.match(text(within([7, 8], { code, rain: 5 })), /^Vormittags Gewitter,/);
  for (const code of [56, 57, 66, 67]) assert.match(text(within([7, 8], { code })), /^Vormittags gefrierender Regen,/);
  assert.match(text(all(within([7, 8], { code: 66 }), within([8, 9], { code: 95 }))), /^Vormittags Gewitter,/);
});

test('fog in at least half of the hours', () => {
  assert.equal(morning({ code: 45 }), 'Nebel');
  assert.match(text(within([6, 9], { code: 48 })), /^Vormittags Nebel,/);
  assert.equal(text(within([6, 8], { code: 45 })), 'Tag und Nacht bedeckt.');
});

test('merging two and three neighbouring parts, not the others', () => {
  const wet = { rain: 1 };
  assert.equal(text(within([6, 18], wet)), 'Vormittags und nachmittags Regen, abends und nachts bedeckt.');
  assert.equal(text(within([6, 22], wet)), 'Vormittags bis abends Regen, nachts bedeckt.');
  assert.equal(text(within([12, 30], wet)), 'Vormittags bedeckt, nachmittags bis nachts Regen.');
  assert.equal(text(all(within(V, wet), within(A, wet))), 'Vormittags Regen, nachmittags bedeckt, abends Regen, nachts bedeckt.');
});

test('wind thresholds', () => {
  assert.equal(everywhere({ gust: 50 }), 'Tag und Nacht bedeckt.');
  assert.equal(everywhere({ gust: 50.2 }), 'Tag und Nacht bedeckt. Tag und Nacht starker Wind (Böen bis 51 km/h).');
  assert.equal(everywhere({ gust: 75 }), 'Tag und Nacht bedeckt. Tag und Nacht starker Wind (Böen bis 75 km/h).');
  assert.equal(everywhere({ gust: 75.2 }), 'Tag und Nacht bedeckt. Tag und Nacht stürmisch (Böen bis 76 km/h).');
});

test('stormy parts, the rest windy; non-neighbours', () => {
  assert.match(text(all(within(N, { gust: 85 }), within(A, { gust: 80 }), within(V, { gust: 60 }))),
    /\. Stürmisch nachmittags und abends \(Böen bis 85 km\/h\), sonst zeitweise starker Wind\.$/);
  assert.match(text(all(within(V, { gust: 60 }), within(NIGHT, { gust: 63 }))),
    /\. Starker Wind vormittags und nachts \(Böen bis 63 km\/h\)\.$/);
  assert.match(text(all(within(V, { gust: 60 }), within(A, { gust: 60 }), within(NIGHT, { gust: 60 }))),
    /\. Starker Wind vormittags, abends und nachts \(/);
  assert.match(text(within([6, 22], { gust: 91 })), /\. Stürmisch vormittags bis abends \(Böen bis 91 km\/h\)\.$/);
});

test('Höhenwind as the source of the highest value', () => {
  const afternoon = (ms) => (ms === berlin('2026-12-30T14:00') ? 80 : 20);
  assert.equal(text(undefined, BEFORE, afternoon), 'Tag und Nacht bedeckt. Stürmisch nachmittags (Höhenwind bis 80 km/h).');
});

test('missing wind data makes no claim', () => {
  assert.equal(everywhere({ gust: null }), 'Tag und Nacht bedeckt.');
  assert.equal(text((s) => { s.gust = null; }, BEFORE, () => 90), 'Tag und Nacht bedeckt.');
  assert.match(text(within(V, { gust: null }), BEFORE, () => null), /^Tag und Nacht bedeckt\.$/);
  assert.match(text(all(within(V, { gust: null }), within(N, { gust: 80 }))), /Stürmisch nachmittags \(/);
});

test('missing weather data is never good weather', () => {
  assert.equal(everywhere({ cloud: null, code: null, precipitation: null, gust: null }), '');
  assert.equal(everywhere({ precipitation: null }), '');
  assert.equal(daySummary([], DATE, BEFORE, ZONE), '');
  assert.match(text(within(V, { cloud: null })), /^Nachmittags bis nachts bedeckt\.$/);
  // Strong wind is still reported.
  assert.equal(everywhere({ cloud: null, gust: 60 }), 'Tag und Nacht starker Wind (Böen bis 60 km/h).');
});

test('today: only what is left, including the current hour', () => {
  const edit = all(within([0, 6], { rain: 9 }), within([6, 7], { rain: 9 }), within([13, 14], { code: 95 }),
    within([19, 20], { rain: 1 }), within([23, 24], { snow: 2 }));
  const at = (time) => text(edit, berlin(`2026-12-30T${time}`));
  assert.equal(at('05:30'), 'Vormittags zeitweise kräftiger Regen, nachmittags Gewitter, abends zeitweise Regen, nachts zeitweise kräftiger Schneefall.');
  assert.equal(at('13:20'), 'Nachmittags Gewitter, abends zeitweise Regen, nachts zeitweise kräftiger Schneefall.');
  assert.equal(at('19:00'), 'Abends zeitweise Regen, nachts zeitweise kräftiger Schneefall.');
  assert.equal(at('23:30'), 'Nachts zeitweise kräftiger Schneefall.');
  assert.equal(text(edit, berlin('2026-12-31T06:00')), '');
});

test('the night crosses midnight into the next day', () => {
  assert.equal(text(within([29, 30], { code: 95 })), 'Vormittags bis abends bedeckt, nachts Gewitter.');
  assert.equal(text(within([30, 31], { code: 95 })), 'Tag und Nacht bedeckt.');
  assert.equal(text(within([0, 6], { code: 95 })), 'Vor 6 Uhr Gewitter. Tag und Nacht bedeckt.');
});

// Real response shape, run through hourSlots.
function response(first, days, offset) {
  const time = Array.from({ length: days * 24 }, (_, i) => new Date(Date.parse(`${first}T00:00Z`) + i * HOUR).toISOString().slice(0, 16));
  const fill = (v) => time.map(() => v);
  return {
    utc_offset_seconds: offset,
    hourly: {
      time, weather_code: fill(3), cloud_cover: fill(100), precipitation: fill(0), rain: fill(0), showers: fill(0),
      snowfall: fill(0), wind_gusts_10m: fill(10), is_day: fill(0), temperature_2m: fill(0), apparent_temperature: fill(0),
      wind_speed_10m: fill(0), wind_direction_10m: fill(0), freezing_level_height: fill(0), precipitation_probability: fill(0),
    },
  };
}

test('last listed day: with 7 days of data the night is left out, with 8 it is there', () => {
  const summary = (days) => {
    const r = response('2026-12-30', days, 3600);
    return daySummary(hourSlots(r, 0, r.hourly.time.length), '2027-01-05', BEFORE, ZONE);
  };
  assert.equal(summary(7), 'Vormittags bis abends bedeckt.');
  assert.equal(summary(8), 'Tag und Nacht bedeckt.');
});

test('across DST changes the parts follow the Berlin clock', () => {
  for (const [first, date, offset, instants] of [
    ['2026-10-24', '2026-10-24', 7200, ['2026-10-25T04:00:00Z', '2026-10-25T05:00:00Z']],
    ['2026-03-28', '2026-03-28', 3600, ['2026-03-29T03:00:00Z', '2026-03-29T04:00:00Z']],
  ]) {
    const r = response(first, 3, offset);
    const all = hourSlots(r, 0, 72);
    const thunderAt = (iso) => {
      all.forEach((s) => { s.code = s.time === Date.parse(iso) ? 95 : 3; });
      return daySummary(all, date, Date.parse(`${first}T00:00:00Z`) - 86400000, ZONE);
    };
    // The last hour of the night (05:00 Berlin) and the first one after it.
    assert.match(thunderAt(instants[0]), /nachts Gewitter\.$/);
    assert.equal(thunderAt(instants[1]), 'Tag und Nacht bedeckt.');
  }
});

const EARLY = [0, 6];

test('before 6: storm, thunderstorm and freezing rain are named first', () => {
  assert.equal(text(within([2, 3], { gust: 103 })), 'Vor 6 Uhr stürmisch (Böen bis 103 km/h). Tag und Nacht bedeckt.');
  assert.equal(text(within([2, 3], { gust: 63 })), 'Vor 6 Uhr starker Wind (Böen bis 63 km/h). Tag und Nacht bedeckt.');
  assert.equal(text(within([4, 5], { code: 95 })), 'Vor 6 Uhr Gewitter. Tag und Nacht bedeckt.');
  assert.equal(text(within([4, 5], { code: 67 })), 'Vor 6 Uhr gefrierender Regen. Tag und Nacht bedeckt.');
  assert.match(text(within(EARLY, { code: 96, gust: 80 })), /^Vor 6 Uhr Gewitter und stürmisch \(Böen bis 80 km\/h\)\. /);
  assert.match(text(within(EARLY, { code: 99, gust: 50.2 })), /^Vor 6 Uhr Gewitter und starker Wind \(Böen bis 51 km\/h\)\. /);
  assert.match(text(all(within([1, 2], { code: 95 }), within([2, 3], { code: 56 }), within([3, 4], { gust: 75.2 }))),
    /^Vor 6 Uhr Gewitter, gefrierender Regen und stürmisch \(Böen bis 76 km\/h\)\. /);
});

test('before 6: ordinary weather and calm wind are not mentioned', () => {
  assert.equal(text(within(EARLY, { rain: 9, snow: 3, gust: 50 })), 'Tag und Nacht bedeckt.');
});

test('before 6: wind is left out if "Tag und Nacht" already says as much', () => {
  const day = (early, rest, extra = {}) => text(all(within([6, 30], { gust: rest }), within(EARLY, { gust: early, ...extra })));
  assert.doesNotMatch(day(90, 80), /Vor 6 Uhr/);
  assert.doesNotMatch(day(60, 60), /Vor 6 Uhr/);
  assert.doesNotMatch(day(60, 80), /Vor 6 Uhr/);
  assert.match(day(80, 60), /^Vor 6 Uhr stürmisch \(Böen bis 80 km\/h\)\. .*Tag und Nacht starker Wind/);
  assert.match(day(90, 80, { code: 95 }), /^Vor 6 Uhr Gewitter\. .*Tag und Nacht stürmisch/);
  // Mixed severities are not "Tag und Nacht".
  assert.match(text(all(within([6, 30], { gust: 60 }), within(N, { gust: 80 }), within(EARLY, { gust: 60 }))),
    /^Vor 6 Uhr starker Wind .*sonst zeitweise starker Wind/);
});

test('before 6: only what is left today', () => {
  const edit = all(within([1, 2], { code: 95, gust: 100 }), within([4, 5], { gust: 60 }));
  const at = (time) => text(edit, berlin(`2026-12-30T${time}`));
  assert.match(at('01:59'), /^Vor 6 Uhr Gewitter und stürmisch \(Böen bis 100 km\/h\)\. /);
  assert.match(at('03:20'), /^Vor 6 Uhr starker Wind \(Böen bis 60 km\/h\)\. /);
  assert.equal(at('06:10'), 'Tag und Nacht bedeckt.');
});

test('before 6: the hour from 05 belongs to it, the hour from 06 does not', () => {
  assert.match(text(within([5, 6], { code: 95 })), /^Vor 6 Uhr Gewitter\./);
  assert.match(text(within([6, 7], { code: 95 })), /^Vormittags Gewitter,/);
});

test('before 6: Höhenwind as the source; without any gusts no wind', () => {
  const night = (ms) => (ms === berlin('2026-12-30T03:00') ? 115 : 20);
  assert.equal(text(undefined, BEFORE, night), 'Vor 6 Uhr stürmisch (Höhenwind bis 115 km/h). Tag und Nacht bedeckt.');
  assert.equal(text((s) => { s.gust = null; }, BEFORE, night), 'Tag und Nacht bedeckt.');
  assert.equal(text((s, hour) => { s.gust = null; if (hour === 3) s.code = 95; }, BEFORE, night), 'Vor 6 Uhr Gewitter. Tag und Nacht bedeckt.');
  // Gusts only before 6 still count.
  assert.equal(text((s, hour) => { s.gust = hour === 3 ? 60 : null; }), 'Vor 6 Uhr starker Wind (Böen bis 60 km/h). Tag und Nacht bedeckt.');
});

test('before 6 on DST change days', () => {
  for (const [date, offset, inside, outside] of [
    // 05:00 and 06:00 Berlin after the clocks went back (UTC+1) and forward (UTC+2).
    ['2026-10-25', 7200, '2026-10-25T04:00:00Z', '2026-10-25T05:00:00Z'],
    ['2026-03-29', 3600, '2026-03-29T03:00:00Z', '2026-03-29T04:00:00Z'],
  ]) {
    const first = new Date(Date.parse(date) - 86400000).toISOString().slice(0, 10);
    const r = response(first, 4, offset);
    const slots = hourSlots(r, 0, 96);
    const thunderAt = (iso) => {
      slots.forEach((s) => { s.code = s.time === Date.parse(iso) ? 95 : 3; });
      return daySummary(slots, date, Date.parse(`${first}T00:00:00Z`) - 86400000, ZONE);
    };
    assert.equal(thunderAt(inside), 'Vor 6 Uhr Gewitter. Tag und Nacht bedeckt.');
    assert.match(thunderAt(outside), /^Vormittags Gewitter,/);
  }
});
