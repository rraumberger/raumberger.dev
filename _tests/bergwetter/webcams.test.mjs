import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as L from '../../bergwetter/logic.js';

const peak = { lat: 47, lon: 11, kind: 'peak' };
// A camera `km` away from the peak in compass direction `at`.
const cam = (km, at, dir = null, url = `https://cam${km}-${at}.example/`) => ({
  lat: peak.lat + (km * Math.cos((at * Math.PI) / 180)) / 111.19,
  lon: peak.lon + (km * Math.sin((at * Math.PI) / 180)) / (111.19 * Math.cos((peak.lat * Math.PI) / 180)),
  url,
  name: null,
  dir,
});
const pick = (cameras) => L.pickWebcams(cameras, peak);
const urls = (cameras) => cameras.map((c) => c.url);

test('nearest first, at most three', () => {
  const all = [cam(9, 0), cam(2, 90), cam(7, 180), cam(4, 270)];
  assert.deepEqual(urls(pick(all)), urls([all[1], all[3], all[2]]));
  assert.equal(L.pickWebcams(all, peak, 2).length, 2);
});

test('the radius ends at 15 km; none found', () => {
  assert.equal(pick([cam(14.95, 0)]).length, 1);
  assert.deepEqual(pick([cam(15.05, 0)]), []);
  assert.deepEqual(pick([]), []);
});

test('a camera looking at the summit replaces the third', () => {
  const near = [cam(1, 0), cam(2, 90), cam(3, 180)];
  const view = cam(8, 270, 90);
  const picked = pick([...near, cam(5, 0), view, cam(9, 270, 90)]);
  assert.deepEqual(urls(picked), urls([near[0], near[1], view]));
  assert.equal(picked[2].summitView, true);
});

test('no replacement if one of the three already looks at the summit, or none does', () => {
  const near = [cam(1, 90, 270), cam(2, 90), cam(3, 180)];
  assert.deepEqual(urls(pick([...near, cam(8, 270, 90)])), urls(near));
  assert.deepEqual(urls(pick([cam(1, 0), near[1], near[2], cam(8, 270, 270)])), urls([cam(1, 0), near[1], near[2]]));
});

test('summit view: 30 degrees, across north, not from the summit itself, not a panorama', () => {
  // Seen from a camera due south of the peak, the summit bears 0 degrees.
  const view = (dir, km = 3) => pick([cam(km, 180, dir)])[0].summitView;
  assert.equal(view(331), true);
  assert.equal(view(29), true);
  assert.equal(view(0), true);
  assert.equal(view(360), true);
  assert.equal(view(32), false);
  assert.equal(view(328), false);
  assert.equal(view(null), false);
  assert.equal(view('all'), false);
  assert.equal(view(0, 0.4), false);
});

test('one camera per operator and spot, unless there is nothing else', () => {
  const a = cam(2, 0, null, 'https://a.example/1');
  const b = cam(2.05, 0, null, 'https://www.a.example/2');
  const others = [cam(3, 90), cam(4, 180)];
  assert.deepEqual(urls(pick([a, b, ...others])), urls([a, ...others]));
  assert.deepEqual(urls(pick([a, b, others[0]])), urls([a, b, others[0]]));
  assert.deepEqual(urls(pick([a, b])), urls([a, b]));
  // Of one spot, the camera that looks at the summit is shown.
  const view = cam(2.05, 0, 180, 'https://a.example/view');
  assert.deepEqual(urls(pick([a, view, ...others])), urls([view, ...others]));
});

test('wording of distance and direction', () => {
  const details = (c, kind = 'peak') => L.webcamDetails(L.pickWebcams([c], { ...peak, kind })[0], { ...peak, kind });
  assert.equal(details(cam(4, 315)), '4 km nordwestlich');
  assert.equal(details(cam(0.7, 90)), '700 m östlich');
  assert.equal(details(cam(0.97, 180)), '1 km südlich');
  assert.equal(details(cam(3, 180, 0)), '3 km südlich · Blickrichtung Gipfel');
  assert.equal(details(cam(3, 0, 'all'), 'place'), '3 km nördlich · Panorama');
  assert.equal(details(cam(0.2, 0, 'all')), 'am Gipfel · Panorama');
  assert.equal(details(cam(0.2, 0), 'gps'), 'am Standort');
  assert.equal(details(cam(0.2, 0), 'place'), 'am Ort');
  assert.equal(details(cam(3, 180, 0), 'gps'), '3 km südlich · Blickrichtung Standort');
});

test('titles fall back to the address', () => {
  const title = (url, name = null) => L.webcamTitle({ name, url, host: new URL(url).hostname.replace(/^www\./, '') });
  assert.equal(title('https://www.bergfex.at/x/', 'Eng'), 'Eng');
  assert.equal(title('https://soelden.panomax.com/schwarze-schneid'), 'Webcam Schwarze Schneid');
  assert.equal(title('https://ok-bergbahnen.panomax.com/'), 'Webcam Ok Bergbahnen');
  assert.equal(title('https://backend.roundshot.com/cams/45/full'), 'Webcam von backend.roundshot.com');
  assert.equal(title('https://cam.example/live/image.jpg'), 'Webcam von cam.example');
  assert.equal(title('https://cam.example/tre-cime/image.jpg'), 'Webcam Tre Cime');
});

test('only web links survive, broken entries are skipped', () => {
  const rows = [
    [47, 11, 'javascript:alert(1)', 'x', null],
    [47, 11, ' JavaScript:alert(1)', 'x', null],
    [47, 11, 'data:text/html,x', 'x', null],
    [47, 11, '/relative', 'x', null],
    ['47', 11, 'https://a.example/', 'x', null],
    null,
    [47, 11, 'https://a.example/', 5, 999],
    [47, 11, 'http://b.example/', ' B ', 'all'],
  ];
  assert.deepEqual(L.parseWebcams({ cameras: rows }).map((c) => [c.url, c.name, c.dir]),
    [['https://a.example/', null, null], ['http://b.example/', 'B', 'all']]);
  assert.throws(() => L.parseWebcams({}));
  assert.throws(() => L.parseWebcams(null));
});

test('map link with three decimals', () => {
  assert.equal(L.webcamMapUrl({ lat: 47.42121, lon: 10.9 }), 'https://opencctv.org/?lat=47.421&lng=10.900&zoom=11');
});

test('the committed file is usable and small', () => {
  const text = readFileSync(new URL('../../bergwetter/webcams.json', import.meta.url), 'utf8');
  const file = JSON.parse(text);
  assert.ok(text.length < 150000);
  assert.ok(file.date && file.license.startsWith('ODbL'));
  assert.equal(L.parseWebcams(file).length, file.cameras.length);
  assert.ok(file.cameras.length > 500);
});

test('OpenStreetMap link opens at the place with a marker', () => {
  assert.equal(L.osmUrl({ lat: 47.4212, lon: 10.9852 }), 'https://www.openstreetmap.org/?mlat=47.421&mlon=10.985#map=14/47.421/10.985');
});
