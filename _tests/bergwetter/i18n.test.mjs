process.env.TZ = 'America/New_York';

import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as L from '../../bergwetter/logic.js';
import { LANGUAGES, TEXTS, pickLanguage, setLanguage, t } from '../../bergwetter/i18n.js';

const file = (name) => readFileSync(new URL(`../../bergwetter/${name}`, import.meta.url), 'utf8');
const inLanguage = (language, run) => {
  const previous = t().lang;
  setLanguage(language);
  try {
    return run();
  } finally {
    setLanguage(previous);
  }
};

// Every German word of the German texts that is not also English. None may show up in English output.
const SAME_IN_BOTH = new Set(['bergwetter', 'webcams', 'webcam', 'wind', 'panorama', 'n', 'o', 's', 'w', 'km', 'h', 'm', 'mm', 'cm', 'c', 'cc',
  'by', 'opencctv', 'org', 'openstreetmap', 'open', 'meteo', 'ip', 'gps', 'storm', 'in', 'de', 'https', 'creativecommons', 'licenses',
  'deed', 'x', 'no', 'sw', 'nw', 'offline', 'minute', 'tab', 'browser', 'example', 'ko', 'fi', 'gmt', 'utc', 'so']);
const words = (text) => text.toLowerCase().match(/\p{L}+/gu) ?? [];

// Sample arguments for every text that is a function.
const WIND = { severity: 'red', source: 'free', speed: 90 };
const NOW = Date.parse('2026-12-30T14:00:00+01:00');
const SAMPLES = {
  coordinates: [['47,4', '11']],
  valleyLevel: [[810]],
  heightValue: [[1500]],
  weekday: [[NOW, 'Europe/Berlin']],
  day: [[new Date(NOW)]],
  hourLabel: [['14'], ['14', '45']],
  when: [[NOW, true, 'Europe/Berlin'], [NOW, false, 'Europe/Berlin']],
  localTimes: [['UTC+5:45']],
  zoneUnknown: [['UTC+0']],
  asOf: [[NOW, true], [NOW, false]],
  age: [[0], [60000], [300000], [3600000], [7200000], [72 * 3600000]],
  expired: [['X']],
  storedData: [['X']],
  noData: [['X']],
  levelFailed: [[1500, 'X']],
  removeFavorite: [['X']],
  addFavorite: [['X']],
  from: [['N']],
  freeWindAtHeight: [[1500]],
  rainAmount: [['1']],
  snowAmount: [['1']],
  feelsLike: [['1', 1500]],
  freezingNote: [['X']],
  thunderText: [['X']],
  windText: [['90', 'gust', 1500, 'X'], ['90', 'free', 1500, 'X']],
  noWarningText: [[1, 1500], [12, 1500]],
  limitLine: [[50]],
  stormLine: [[75]],
  noValues: [['X']],
  valueSum: [['X', '1', 'mm']],
  valueRange: [['X', '1', '2', 'mm']],
  chartSummary: [[48, 'X']],
  dayGust: [['10', null], ['60', 'yellow'], ['90', 'red']],
  daySnow: [['1']],
  dayRain: [['1']],
  daySun: [['1']],
  webcam: [['X']],
  webcamFrom: [['x.example']],
  resultCount: [[1], [5]],
  earlySummary: [[['thunder', 'freezingRain'], WIND], [[], { ...WIND, severity: 'yellow', source: 'gust' }]],
  weatherSummary: ['thunder', 'freezingRain', 'mixed', 'rain', 'snow', 'fog', 'sunny', 'clear', 'mostlySunny', 'mostlyClear', 'partly', 'overcast']
    .flatMap((type) => [[[{ parts: [0], condition: { type, strength: 'light', atTimes: true } }]], [[{ parts: [0, 1, 2], condition: { type, strength: 'heavy' } }]]]),
  windSummary: [[WIND, [0, 1, 2, 3], false], [{ ...WIND, severity: 'yellow' }, [0, 3], false], [WIND, [1, 2, 3], true]],
};

function outputs(language) {
  const list = [];
  const walk = (value, key) => {
    if (typeof value === 'function') {
      assert.ok(SAMPLES[key], `no sample arguments for ${key}`);
      for (const args of SAMPLES[key]) list.push([key, inLanguage(language, () => value(...args))]);
    } else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) walk(v, k);
    } else {
      list.push([key, value]);
    }
  };
  for (const [key, value] of Object.entries(TEXTS[language])) walk(value, key);
  return list;
}

test('both languages have the same keys and value types', () => {
  const shape = (value) => (value && typeof value === 'object'
    ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shape(v)]))
    : typeof value);
  assert.deepEqual(shape(TEXTS.en), shape(TEXTS.de));
  assert.deepEqual(Object.keys(TEXTS), LANGUAGES);
});

test('no text is empty', () => {
  for (const language of LANGUAGES) {
    for (const [key, text] of outputs(language)) assert.ok(typeof text === 'string' && text.trim(), `${language} ${key}`);
  }
});

test('index.html: every key exists and the German fallback is the German text', () => {
  const html = file('index.html');
  const plain = (s) => s.replace(/\s+/g, ' ').trim();
  const texts = [...html.matchAll(/<(\w+)\b[^<>]*\sdata-i18n="(\w+)"[^<>]*>([^<]*)</g)];
  assert.equal(texts.length, html.match(/data-i18n="/g).length);
  for (const [, , key, text] of texts) assert.equal(plain(text), TEXTS.de[key], key);
  const attributes = [...html.matchAll(/<[^<>]*\sdata-i18n-([\w-]+)="(\w+)"[^<>]*>/g)];
  let count = 0;
  for (const [tag] of attributes) {
    for (const [, name, key] of tag.matchAll(/data-i18n-([\w-]+)="(\w+)"/g)) {
      assert.ok(['aria-label', 'placeholder', 'title', 'content', 'href'].includes(name), name);
      assert.equal(tag.match(new RegExp(`\\s${name}="([^"]*)"`))[1], TEXTS.de[key], key);
      count++;
    }
  }
  assert.equal(count, html.match(/data-i18n-[\w-]+="/g).length);
  for (const key of [...texts.map((m) => m[2])]) assert.equal(typeof TEXTS.en[key], 'string', key);
  assert.match(html, /Bergwetter needs JavaScript to be enabled\./);
});

test('the shell of the service worker holds every module', () => {
  for (const name of ['i18n.js', 'lang.js']) assert.ok(file('sw.js').includes(`'${name}'`), name);
});

test('pickLanguage: parameter, then saved choice, then browser', () => {
  for (const param of ['de', 'en', null, 'fr', 'DE', '']) {
    for (const stored of ['de', 'en', null, 'it', 5]) {
      for (const [browser, fromBrowser] of [['de', 'de'], ['de-AT', 'de'], ['de-CH', 'de'], ['DE-de', 'de'], ['en-US', 'en'], ['fr', 'en'], ['', 'en'], [undefined, 'en']]) {
        const expected = ['de', 'en'].includes(param) ? param : ['de', 'en'].includes(stored) ? stored : fromBrowser;
        assert.equal(pickLanguage({ param, stored, browser }), expected, JSON.stringify([param, stored, browser]));
      }
    }
  }
});

test('German is the default and an unknown language changes nothing', () => {
  assert.equal(t().lang, 'de');
  setLanguage('fr');
  assert.equal(t().lang, 'de');
});

describe('English output', () => {
before(() => setLanguage('en'));
after(() => setLanguage('de'));

test('all WMO codes in English', () => {
  const codes = Object.keys(TEXTS.de.weather).map(Number);
  assert.equal(codes.length, 28);
  for (const code of codes) assert.notEqual(L.weather(code).text, 'Unknown', String(code));
  assert.equal(L.weather(75).text, 'Heavy snow');
  assert.equal(L.weather(48).text, 'Rime fog');
  assert.equal(L.weather(4).text, 'Unknown');
  assert.equal(L.weather(0, false).icon, 'night');
});

const DATE = '2026-12-30';
const BEFORE = Date.parse('2026-12-29T12:00:00Z');
const V = [6, 12];
const N = [12, 18];
const A = [18, 22];
const NIGHT = [22, 30];
const slots = (edit = () => {}) => Array.from({ length: 48 }, (_, hour) => {
  const slot = {
    time: Date.parse(`${DATE}T00:00:00Z`) + (hour - 1) * 3600000,
    code: 3, cloud: 100, rain: 0, snow: 0, precipitation: 0, gust: 10, isDay: hour % 24 >= 8 && hour % 24 < 17,
  };
  edit(slot, hour);
  return slot;
});
const within = ([from, to], values) => (slot, hour) => { if (hour >= from && hour < to) Object.assign(slot, values); };
const all = (...edits) => (slot, hour) => edits.forEach((e) => e(slot, hour));
const text = (edit, free) => L.daySummary(slots(edit), DATE, BEFORE, 'Europe/Berlin', free);
const everywhere = (values) => text((slot) => Object.assign(slot, values));

test('every condition', () => {
  for (const [values, expected] of [
    [{ code: 95 }, 'Thunderstorms'], [{ code: 66 }, 'Freezing rain'],
    [{ rain: 0.1 }, 'Light rain'], [{ rain: 1 }, 'Rain'], [{ rain: 3 }, 'Heavy rain'],
    [{ snow: 0.1 }, 'Light snow'], [{ snow: 0.5 }, 'Snow'], [{ snow: 2 }, 'Heavy snow'],
    [{ rain: 0.1, snow: 0.07 }, 'Light rain and snow'], [{ rain: 0.5, snow: 0.35 }, 'Rain and snow'], [{ rain: 2, snow: 1.4 }, 'Heavy rain and snow'],
    [{ code: 45 }, 'Fog'],
    [{ cloud: 0, isDay: true }, 'Sunny'], [{ cloud: 0, isDay: false }, 'Clear'],
    [{ cloud: 30, isDay: true }, 'Mostly sunny'], [{ cloud: 30, isDay: false }, 'Mostly clear'],
    [{ cloud: 60 }, 'Partly cloudy'], [{ cloud: 100 }, 'Overcast'],
  ]) {
    // Hazards are also named for the hours before 6.
    assert.ok(everywhere(values).endsWith(`${expected} all day and night.`), expected);
  }
  assert.match(text(within([6, 7], { rain: 0.1 })), /^Light rain at times in the morning,/);
});

test('merging of parts', () => {
  const wet = (...ranges) => text(all(...ranges.map((r) => within(r, { rain: 1 }))));
  assert.equal(wet([6, 18]), 'Rain in the morning and afternoon, overcast in the evening and at night.');
  assert.equal(wet([6, 22]), 'Rain from morning to evening, overcast at night.');
  assert.equal(wet([12, 30]), 'Overcast in the morning, rain from the afternoon into the night.');
  assert.equal(wet([6, 30]), 'Rain all day and night.');
  assert.equal(wet(V, A), 'Rain in the morning, overcast in the afternoon, rain in the evening, overcast at night.');
});

test('non-neighbouring and several parts in the wind sentence', () => {
  const windy = (...ranges) => text(all(...ranges.map((r) => within(r, { gust: 60 })))).replace(/^.*?\. /, '');
  assert.equal(windy(V), 'Strong wind in the morning (gusts up to 60 km/h).');
  assert.equal(windy(NIGHT), 'Strong wind at night (gusts up to 60 km/h).');
  assert.equal(windy(V, NIGHT), 'Strong wind in the morning and at night (gusts up to 60 km/h).');
  assert.equal(windy(V, A), 'Strong wind in the morning and evening (gusts up to 60 km/h).');
  assert.equal(windy(A, NIGHT), 'Strong wind in the evening and at night (gusts up to 60 km/h).');
  assert.equal(windy(V, A, NIGHT), 'Strong wind in the morning, in the evening and at night (gusts up to 60 km/h).');
  assert.equal(windy([6, 22]), 'Strong wind from morning to evening (gusts up to 60 km/h).');
  assert.equal(windy([12, 30]), 'Strong wind from the afternoon into the night (gusts up to 60 km/h).');
  assert.equal(windy([6, 30]), 'Strong wind all day and night (gusts up to 60 km/h).');
});

test('stormy parts, the rest windy; wind aloft; rounding at the threshold', () => {
  assert.match(text(all(within(N, { gust: 85 }), within(A, { gust: 80 }), within(V, { gust: 60 }))),
    /\. Stormy in the afternoon and evening \(gusts up to 85 km\/h\), strong wind at times otherwise\.$/);
  assert.equal(everywhere({ gust: 75.2 }), 'Overcast all day and night. Stormy all day and night (gusts up to 76 km/h).');
  const night = (ms) => (ms === Date.parse(`${DATE}T03:00:00+01:00`) ? 115 : 20);
  assert.equal(text(undefined, night), 'Before 6:00: stormy wind (wind aloft up to 115 km/h). Overcast all day and night.');
});

test('early hazards', () => {
  const early = (values) => text(within([0, 6], values)).replace(/ Overcast.*$/, '');
  assert.equal(early({ code: 95 }), 'Before 6:00: thunderstorms.');
  assert.equal(early({ code: 67 }), 'Before 6:00: freezing rain.');
  assert.equal(early({ gust: 63 }), 'Before 6:00: strong wind (gusts up to 63 km/h).');
  assert.equal(early({ code: 96, gust: 80 }), 'Before 6:00: thunderstorms and stormy wind (gusts up to 80 km/h).');
  assert.match(text(all(within([1, 2], { code: 95 }), within([2, 3], { code: 56 }), within([3, 4], { gust: 75.2 }))),
    /^Before 6:00: thunderstorms, freezing rain and stormy wind \(gusts up to 76 km\/h\)\. /);
});

test('missing data makes no claim', () => {
  assert.equal(everywhere({ cloud: null, code: null, precipitation: null, gust: null }), '');
  assert.equal(everywhere({ gust: null }), 'Overcast all day and night.');
  assert.equal(everywhere({ cloud: null, gust: 60 }), 'Strong wind all day and night (gusts up to 60 km/h).');
});

test('the style of a whole day', () => {
  const day = all(within(V, { snow: 0.5, gust: 60 }), within(N, { snow: 2, gust: 85 }), within(A, { cloud: 60, gust: 80 }), within(NIGHT, { snow: 0.1 }));
  const free = (ms) => (ms === Date.parse(`${DATE}T03:00:00+01:00`) ? 65 : null);
  assert.equal(text(day, free), 'Before 6:00: strong wind (wind aloft up to 65 km/h). Snow in the morning, heavy snow in the afternoon, '
    + 'partly cloudy in the evening, light snow at night. Stormy in the afternoon and evening (gusts up to 85 km/h), strong wind at times otherwise.');
});

test('stored data is language-neutral and worded when shown', () => {
  const levels = L.levelList(2962, 810, 'peak');
  assert.ok(levels.every((l) => Object.keys(l).join() === 'key,height'));
  const gps = { name: 'Mein Standort', region: '47,421° N, 10,985° O', lat: 47.421, lon: 10.985, kind: 'gps' };
  const labels = () => levels.map((l) => L.levelLabel(l, 'peak'));
  assert.deepEqual(labels(), ['Valley approx. 810 m', '1500 m', '2000 m', 'Summit 2962 m']);
  assert.equal(L.placeName(gps), 'My location');
  assert.equal(L.regionText(gps), '47.421° N, 10.985° E');
  assert.equal(L.regionText(L.START_MOUNTAIN), 'Bavaria, Germany');
  assert.equal(L.placeName({ name: 'Ortler', kind: 'peak' }), 'Ortler');
  inLanguage('de', () => {
    // A level as the live version stored it, with its German label.
    assert.equal(L.levelLabel({ key: 'summit', label: 'Summit 720 m', height: 720 }, 'place'), 'Ort 720 m');
    assert.deepEqual(labels(), ['Tal ca. 810 m', '1500 m', '2000 m', 'Gipfel 2962 m']);
    assert.equal(L.placeName({ ...gps, name: '' }), 'Mein Standort');
    assert.equal(L.regionText(gps), '47,421° N, 10,985° O');
    assert.equal(L.regionText(L.START_MOUNTAIN), 'Bayern, Deutschland');
  });
  // The wind source is a key; only the warning text words it.
  assert.equal(L.computeWarnings([{ gust: 80, free: 90, time: 1 }], []).wind.source, 'free');
});

test('compass, webcams and age', () => {
  assert.equal(L.compass(90), 'E');
  assert.equal(L.compass(45), 'NE');
  const peak = { lat: 47, lon: 11, kind: 'peak' };
  const camera = { distance: 4, lat: 47.03, lon: 10.96, summitView: true, dir: 0 };
  assert.equal(L.webcamDetails(camera, peak), '4 km northwest · facing the summit');
  assert.equal(L.webcamDetails({ ...camera, distance: 0.2, summitView: false, dir: 'all' }, { ...peak, kind: 'gps' }), 'at your location · Panorama');
  assert.equal(L.ageText(3600000), '1 hour ago');
  assert.equal(L.ageText(5 * 60000), '5 minutes ago');
});

test('English formats: 24-hour times, dates with the month as a word', () => {
  const ms = Date.parse('2026-12-31T00:05:00+01:00');
  assert.equal(t().hourLabel('00'), '00:00');
  assert.equal(t().day(new Date('2026-12-31T12:00:00Z')), 'Thu 31 Dec');
  assert.match(t().asOf(ms, false), /^As of 30 Dec(,| at) 18:05$/);
  assert.equal(t().asOf(ms, true), 'As of 18:05');
  assert.equal(t().when(ms, true, 'Europe/Berlin'), 'today at 00:05');
  assert.equal(t().when(ms, false, 'Europe/Berlin'), 'Thu at 00:05');
  assert.equal(t().when(ms, false, 'Asia/Kathmandu'), 'Thu at 04:50');
});

test('no German words or umlauts in English output', () => {
  const german = new Set(outputs('de').filter(([key]) => key !== 'licenseUrl').flatMap(([, v]) => words(v)).filter((w) => !SAME_IN_BOTH.has(w)));
  const found = [];
  for (const [key, value] of outputs('en')) {
    if (key === 'licenseUrl') continue;
    for (const word of words(value)) if (german.has(word) || /[äöüß]/.test(word)) found.push(`${key}: ${word}`);
  }
  assert.deepEqual(found, []);
});
});
