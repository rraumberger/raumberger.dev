import {
  PRECIPITATION_LABELS, RED_KMH, START_MOUNTAIN, YELLOW_KMH, ZONE, ageText, berlinParts, compass, computeWarnings, currentIndex, daySummary,
  freeWindAt, freeWindApplies, hourSlots, levelList, mountainId, nearestLevel, osmUrl, parseWebcams, pickWebcams, precipitationType,
  rankResults, searchTerm, summitLabel, weather, webUrl, webcamDetails, webcamMapUrl, webcamTitle, windSeverity,
} from './logic.js';
import { fetchLevels, fetchPlaces, fetchTerrain, fetchWind } from './api.js';
import { chartSeries, renderChart, renderLegend, renderTable } from './charts.js';
import { icon } from './icons.js';
import * as store from './store.js';

const FRESH_MS = 10 * 60000;
const STALE_MS = 30 * 60000;

const $ = (id) => document.getElementById(id);

const state = {
  mountain: null,
  data: null, // { savedAt, mountain, valley, levels: [{ key, label, height, data }], wind }
  levelKey: 'summit',
  custom: null, // { height, data }
  windowHours: 12,
  tab: 'temp',
  problem: '',
  loading: false,
  shownHour: 0,
};

let loadRun = 0;
let loadAbort = null;
let customAbort = null;
let customTimer = null;

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.filter((c) => c !== null && c !== false));
  return node;
}

const metres = (v) => `${Math.round(v)} m`;
const num = (v, digits = 0) => (typeof v === 'number'
  ? (Number(v.toFixed(digits)) || 0).toLocaleString('de-DE', { maximumFractionDigits: digits })
  : '–');
const timeFmt = new Intl.DateTimeFormat('de-DE', { timeZone: ZONE, hour: '2-digit', minute: '2-digit' });
const dayTimeFmt = new Intl.DateTimeFormat('de-DE', { timeZone: ZONE, weekday: 'short', hour: '2-digit', minute: '2-digit' });
const dateTimeFmt = new Intl.DateTimeFormat('de-DE', { timeZone: ZONE, day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
const dayFmt = new Intl.DateTimeFormat('de-DE', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'numeric' });
function when(ms) {
  if (ms <= Date.now()) return 'jetzt';
  const today = berlinParts(ms).date === berlinParts(Date.now()).date;
  return `${today ? `heute ${timeFmt.format(ms)}` : dayTimeFmt.format(ms)} Uhr`;
}

/* Loading */

function selectMountain(mountain) {
  const id = mountainId(mountain);
  if (state.mountain && mountainId(state.mountain) === id && state.data) {
    load();
    return;
  }
  state.mountain = mountain;
  state.data = store.readData(id);
  if (state.data) state.mountain = { ...mountain, elevation: mountain.elevation ?? state.data.mountain?.elevation };
  state.levelKey = 'summit';
  state.custom = null;
  state.problem = '';
  customAbort?.abort();
  clearTimeout(customTimer);
  $('level-status').textContent = '';
  store.write('last', state.mountain);
  render();
  load();
}

async function load({ force = false } = {}) {
  const run = ++loadRun;
  loadAbort?.abort();
  loadAbort = new AbortController();
  const { signal } = loadAbort;
  const mountain = state.mountain;
  const id = mountainId(mountain);
  const fresh = state.data?.wind && Date.now() - state.data.savedAt < FRESH_MS
    && currentIndex(state.data.levels[0].data) >= 0;
  if (fresh && !force) {
    state.loading = false;
    state.problem = navigator.onLine ? '' : 'Du bist offline.';
    renderStatus();
    return;
  }
  state.loading = true;
  renderStatus();

  try {
    const valleys = store.read('valleys', {}) ?? {};
    let valley = valleys[id] ?? state.data?.valley ?? null;
    let elevation = mountain.elevation;
    if (valley === null || elevation == null) {
      try {
        const terrain = await fetchTerrain(mountain, signal);
        valley = terrain.valley;
        elevation ??= terrain.centre;
        if (valley !== null) store.write('valleys', { ...valleys, [id]: valley });
      } catch (error) {
        if (signal.aborted || elevation == null) throw error;
      }
    }
    const summit = { ...mountain, elevation };
    const levels = levelList(elevation, valley, summitLabel(mountain.kind));
    const [responses, wind] = await Promise.all([
      fetchLevels(summit, levels.map((l) => l.height), signal),
      // Without the free-air wind the rest is still worth showing.
      fetchWind(summit, signal).catch(() => null),
    ]);
    if (run !== loadRun) return;
    state.mountain = summit;
    state.data = {
      savedAt: Date.now(),
      mountain: summit,
      valley,
      levels: levels.map((l, i) => ({ ...l, data: responses[i] })),
      wind: wind ?? state.data?.wind ?? null,
    };
    if (state.levelKey !== 'custom' && !levels.some((l) => l.key === state.levelKey)) state.levelKey = 'summit';
    state.problem = wind ? '' : 'Der Höhenwind konnte nicht aktualisiert werden.';
    store.write('last', summit);
    store.writeData(id, state.data);
    state.loading = false;
    render();
    if (state.custom) loadCustom(state.custom.height);
  } catch (error) {
    if (run !== loadRun) return;
    state.loading = false;
    state.problem = error.status === 429
      ? 'Zu viele Anfragen an den Wetterdienst. Bitte warte kurz.'
      : error.status || navigator.onLine
        ? 'Der Wetterdienst ist derzeit nicht erreichbar.'
        : 'Du bist offline.';
    render();
  }
}

async function loadCustom(height) {
  customAbort?.abort();
  customAbort = new AbortController();
  const { signal } = customAbort;
  const mountain = state.mountain;
  const id = mountainId(mountain);
  $('level-status').textContent = '';
  try {
    const [data] = await fetchLevels(mountain, [height], signal);
    if (signal.aborted || id !== mountainId(state.mountain)) return;
    state.custom = { height, data };
    state.levelKey = 'custom';
    render();
  } catch {
    if (signal.aborted) return;
    const nearest = nearestLevel(state.data.levels, height);
    state.custom = null;
    state.levelKey = nearest.key;
    render();
    $('level-status').textContent = `${height} m konnte nicht geladen werden (keine Verbindung). Angezeigt wird die nächste gespeicherte Stufe: ${nearest.label}.`;
  }
}

function chooseLevel(key) {
  clearTimeout(customTimer);
  customAbort?.abort();
  state.custom = null;
  state.levelKey = key;
  $('level-status').textContent = '';
  render();
}

function activeLevel() {
  if (state.levelKey === 'custom' && state.custom) return state.custom;
  return state.data.levels.find((l) => l.key === state.levelKey) ?? state.data.levels.find((l) => l.key === 'summit');
}

const summitData = () => state.data.levels.find((l) => l.key === 'summit').data;

/* Rendering */

function renderStatus() {
  const { data, problem, loading, mountain } = state;
  let text = '';
  const expired = data && currentIndex(activeLevel().data) < 0;
  if (expired) {
    text = `${problem} Die gespeicherten Daten (geladen ${ageText(Date.now() - data.savedAt)}) sind zu alt und reichen nicht bis zur aktuellen Stunde.`;
  } else if (problem && data) {
    text = `${problem} Gespeicherte Daten, geladen ${ageText(Date.now() - data.savedAt)}.`;
  } else if (problem) {
    text = `${problem} Für ${mountain.name} sind noch keine Daten gespeichert.`;
  } else if (loading) {
    text = 'Wetterdaten werden geladen …';
  }
  text = text.trim();
  if ($('notice-text').textContent !== text) $('notice-text').textContent = text;
  $('notice').hidden = !text;
  $('retry').hidden = loading || !(problem || expired);
  const info = [mountain.region, mountain.elevation != null ? metres(mountain.elevation) : null];
  const today = data && berlinParts(data.savedAt).date === berlinParts(Date.now()).date;
  $('place-info').textContent = info.filter(Boolean).join(' · ');
  $('place-age').textContent = data ? `Stand ${(today ? timeFmt : dateTimeFmt).format(data.savedAt)} Uhr` : '';
}

function renderPlace() {
  const m = state.mountain;
  $('place-name').textContent = m.name;
  const favorite = store.readFavorites().some((f) => mountainId(f) === mountainId(m));
  const button = $('fav');
  button.hidden = m.kind === 'gps';
  button.setAttribute('aria-pressed', String(favorite));
  button.setAttribute('aria-label', favorite ? `${m.name} aus den Favoriten entfernen` : `${m.name} zu den Favoriten hinzufügen`);
  button.replaceChildren(icon('star'), favorite ? 'Gemerkt' : 'Merken');
}

function renderFavorites() {
  const current = state.mountain && mountainId(state.mountain);
  $('favorites').replaceChildren(...store.readFavorites().map((m) => el('li', {},
    el('button', {
      type: 'button',
      textContent: m.name,
      'aria-current': String(mountainId(m) === current),
      onclick: () => selectMountain(m),
    }))));
}

function renderLevels() {
  const { levels, valley } = state.data;
  const box = $('level-buttons');
  const signature = levels.map((l) => l.label).join('|');
  if (box.dataset.signature !== signature) {
    box.dataset.signature = signature;
    box.replaceChildren(...levels.map((l) => el('button', {
      type: 'button', textContent: l.label, 'data-key': l.key, onclick: () => chooseLevel(l.key),
    })));
  }
  for (const b of box.children) b.setAttribute('aria-pressed', String(b.dataset.key === state.levelKey));

  const top = levels.at(-1).height;
  const low = valley ?? Math.max(0, levels.find((l) => l.key === 'summit').height - 1500);
  const steps = Math.floor((top - low) / 50);
  $('slider-box').hidden = steps < 1;
  const slider = $('slider');
  slider.min = top - steps * 50;
  slider.max = top;
  slider.value = activeLevel().height ?? state.custom?.height ?? top;
  showSliderValue(activeLevel().height);
}

function showSliderValue(height) {
  $('slider-value').textContent = `${height} m`;
  $('slider').setAttribute('aria-valuetext', `${height} Meter`);
}

function windArrow(direction) {
  const arrow = icon('arrow');
  // The API reports where the wind comes from; the arrow shows where it blows to.
  arrow.style.transform = `rotate(${(direction + 180) % 360}deg)`;
  return arrow;
}

function fact(label, values, note, wide = false) {
  return el('div', { className: wide ? 'wide' : '' }, el('dt', { textContent: label }),
    el('dd', {}, ...values), note ? el('dd', {}, el('p', { textContent: note })) : null);
}

const span = (text) => el('span', { textContent: text });

function renderCurrent(level, slot, free) {
  const sky = weather(slot.code, slot.isDay);
  const summit = summitData();
  const summitSlot = hourSlots(summit, currentIndex(summit), 1)[0];
  const type = precipitationType(slot);
  const amounts = [slot.rain > 0 ? `${num(slot.rain, 1)} mm Regen` : null, slot.snow > 0 ? `${num(slot.snow, 1)} cm Schnee` : null]
    .filter(Boolean).join(', ');

  const facts = el('dl', { className: 'facts' },
    fact('Bodenwind', [windArrow(slot.windDir), `${num(slot.windSpeed)} km/h`, span(`aus ${compass(slot.windDir)}`)]),
    fact('Böen', [icon('wind'), `${num(slot.gust)} km/h`]));
  if (free) {
    facts.append(fact(`Höhenwind auf ${level.height} m`,
      [windArrow(free.direction), `${num(free.speed)} km/h`, span(`aus ${compass(free.direction)}`)],
      'Wind der freien Atmosphäre in dieser Höhe. An ausgesetzten Graten und Gipfeln meist realistischer als der Bodenwind.', true));
  }
  facts.append(
    fact('Niederschlag (diese Stunde)', [PRECIPITATION_LABELS[type], amounts ? span(amounts) : null].filter(Boolean)),
    fact('Bewölkung', [`${num(slot.cloud)} %`]));

  $('current').replaceChildren(el('div', { className: 'current-card' },
    el('div', { className: 'now' }, icon(sky.icon, 'big'),
      el('div', {},
        el('p', { className: 'temp', textContent: `${num(slot.temp)} °C` }),
        el('p', { textContent: sky.text }),
        el('p', { textContent: `gefühlt ${num(slot.feels)} °C · auf ${level.height} m` }))),
    el('p', { className: 'freezing' }, 'Nullgradgrenze',
      el('b', { textContent: summitSlot?.freezing != null ? metres(Math.round(summitSlot.freezing / 10) * 10) : '–' }),
      el('small', { textContent: `Modellwert ${{ gps: 'am Standort', place: 'für den Ort' }[state.mountain.kind] ?? 'am Gipfelpunkt'}, unabhängig von der gewählten Höhe` })),
    facts));
}

function warningBox(kind, iconName, title, text) {
  return el('div', { className: `warning ${kind}` }, icon(iconName),
    el('div', {}, el('strong', { textContent: title }), el('span', { textContent: text })));
}

function renderWarnings(level, start) {
  const n = state.windowHours;
  const useFree = freeWindApplies(level.height, state.data.valley);
  const hours = hourSlots(level.data, start, n).map((s) => ({
    time: s.time, gust: s.gust, free: useFree ? freeWindAt(state.data.wind, level.height, s.time)?.speed ?? null : null,
  }));
  const loaded = [...state.data.levels, ...(state.custom ? [state.custom] : [])];
  const codeSeries = loaded.map((l) => {
    const i = currentIndex(l.data);
    return i < 0 ? [] : hourSlots(l.data, i, n);
  });
  const { wind, thunder } = computeWarnings(hours, codeSeries);
  const boxes = [];
  if (thunder) {
    boxes.push(warningBox('red', 'thunder', 'Gewittergefahr', `Gewitter gemeldet, erstmals ${when(thunder.time)} (in mindestens einer Höhenstufe).`));
  }
  if (wind) {
    boxes.push(warningBox(wind.severity, 'warning', wind.severity === 'red' ? 'Sturmwarnung' : 'Starker Wind',
      `Bis ${num(Math.max(Math.round(wind.value), (wind.severity === 'red' ? RED_KMH : YELLOW_KMH) + 1))} km/h (${wind.source}) auf ${level.height} m, ${when(wind.time)}.`));
  }
  if (!boxes.length) {
    const noFree = useFree && hours.some((h) => h.free === null);
    boxes.push(warningBox('none', 'info', 'Keine Schwellenwerte überschritten',
      `In den nächsten ${hours.length} Stunden liegen Wind und Wettercodes für ${level.height} m unter den Warnschwellen.${noFree ? ' Achtung: Höhenwind fehlt ganz oder teilweise und ist nicht berücksichtigt.' : ''}`));
  }
  // Only touch the live region when something changed, so screen readers do not repeat it.
  const box = $('warnings');
  const signature = boxes.map((b) => b.className + b.textContent).join();
  if (box.dataset.signature !== signature) {
    box.dataset.signature = signature;
    box.replaceChildren(...boxes);
  }
}

function renderChartSection(level, start) {
  const slots = hourSlots(level.data, start, 48);
  const height = freeWindApplies(level.height, state.data.valley) ? level.height : null;
  const series = chartSeries(state.tab, slots, state.data.wind, height);
  renderLegend($('legend'), state.tab, series);
  renderChart($('chart'), state.tab, slots, series);
  renderTable($('table'), slots, series);
}

function renderDays(level) {
  const daily = level.data.daily;
  const now = Date.now();
  const today = berlinParts(now).date;
  const slots = hourSlots(level.data, 0, level.data.hourly.time.length);
  const freeAt = freeWindApplies(level.height, state.data.valley)
    ? (ms) => freeWindAt(state.data.wind, level.height, ms)?.speed ?? null
    : undefined;
  // The data reaches one day further than the list, for the last night.
  const first = daily.time.findIndex((date) => date >= today);
  const dates = first < 0 ? [] : daily.time.slice(first, first + 7);
  const rows = dates.map((date, k) => {
    const i = first + k;
    const sky = weather(daily.weather_code[i]);
    const gust = daily.wind_gusts_10m_max[i];
    const severity = windSeverity(gust);
    const rain = (daily.rain_sum[i] ?? 0) + (daily.showers_sum[i] ?? 0);
    const summary = daySummary(slots, date, now, freeAt);
    return el('li', {}, icon(sky.icon),
      el('div', {},
        el('p', { className: 'day', textContent: date === today ? 'Heute' : dayFmt.format(new Date(`${date}T12:00:00Z`)) }),
        el('p', { className: 'sky', textContent: sky.text })),
      el('p', { className: 'range' },
        span(`${num(daily.temperature_2m_min[i])}°`), ` / ${num(daily.temperature_2m_max[i])}°`),
      el('p', { className: 'details' },
        el('span', { className: severity ? `windy ${severity}` : '', textContent: `Böen ${num(gust)} km/h${severity ? (severity === 'red' ? ' (Sturm)' : ' (stark)') : ''}` }),
        span(`Schnee ${num(daily.snowfall_sum[i], 1)} cm`),
        span(`Regen ${num(rain, 1)} mm`),
        span(`Sonne ${num(daily.sunshine_duration[i] / 3600, 1)} h`)),
      // Keeps "85 km/h" from being split across lines.
      summary ? el('p', { className: 'summary', textContent: summary.replace(/ km\/h/g, '\u00a0km\u2060/\u2060h') }) : null);
  });
  $('days').replaceChildren(...rows);
}

// Loaded once, and only after the weather is on screen. null: not there (yet).
let webcams = null;
let webcamRequest = null;

function loadWebcams() {
  webcamRequest ??= fetch('webcams.json')
    .then((response) => (response.ok ? response.json() : Promise.reject(new Error(`HTTP ${response.status}`))))
    .then((file) => {
      webcams = parseWebcams(file);
      renderWebcams();
    })
    // Without the list the map link is still there.
    .catch(() => {});
}

function externalLink(href, ...lines) {
  if (!webUrl(href)) return null;
  return el('a', { href, target: '_blank', rel: 'noopener noreferrer' },
    el('div', {}, ...lines, el('span', { className: 'visually-hidden', textContent: '(externe Seite, öffnet in neuem Tab)' })),
    icon('external'));
}

function renderWebcams() {
  const mountain = state.mountain;
  // Rebuild only on a change, so that keyboard focus survives the regular re-rendering.
  const signature = `${mountainId(mountain)}|${mountain.kind}|${webcams !== null}`;
  const list = $('cams');
  if (list.dataset.signature === signature) return;
  list.dataset.signature = signature;
  const found = webcams ? pickWebcams(webcams, mountain) : [];
  list.replaceChildren(...found.map((c) => el('li', {}, externalLink(c.url,
    el('b', { textContent: webcamTitle(c) }),
    el('span', { textContent: webcamDetails(c, mountain) }),
    el('small', { textContent: c.host })))));
  $('cams-none').hidden = !webcams || found.length > 0;
  $('cams-note').hidden = !found.length;
  $('cams-map').replaceChildren(externalLink(webcamMapUrl(mountain), el('b', { textContent: 'Alle Webcams auf der Karte (opencctv.org)' })));
  $('cams-osm').replaceChildren(externalLink(osmUrl(mountain), el('b', { textContent: 'Umgebung auf OpenStreetMap ansehen' })));
}

function render() {
  renderPlace();
  renderFavorites();
  renderStatus();
  const content = $('content');
  if (!state.data) {
    content.hidden = true;
    return;
  }
  const level = activeLevel();
  const start = currentIndex(level.data);
  const summitStart = currentIndex(summitData());
  content.hidden = start < 0 || summitStart < 0;
  if (content.hidden) return;
  state.shownHour = Math.floor(Date.now() / 3600000);
  renderLevels();
  const [slot] = hourSlots(level.data, start, 1);
  const free = freeWindApplies(level.height, state.data.valley) ? freeWindAt(state.data.wind, level.height, Date.now()) : null;
  renderCurrent(level, slot, free);
  renderWarnings(level, start);
  renderChartSection(level, start);
  renderDays(level);
  renderWebcams();
  loadWebcams();
}

/* Search */

const input = $('q');
const results = $('results');
let matches = [];
let active = -1;
let searchTimer = null;
let searchAbort = null;

function closeResults() {
  clearTimeout(searchTimer);
  searchAbort?.abort();
  matches = [];
  active = -1;
  results.hidden = true;
  results.replaceChildren();
  input.setAttribute('aria-expanded', 'false');
  input.removeAttribute('aria-activedescendant');
  $('search-status').textContent = '';
}

function highlight(index) {
  active = index;
  [...results.children].forEach((li, i) => li.setAttribute('aria-selected', String(i === index)));
  if (index >= 0) input.setAttribute('aria-activedescendant', `result-${index}`);
  else input.removeAttribute('aria-activedescendant');
}

function pick(mountain) {
  closeResults();
  input.value = '';
  input.blur();
  selectMountain(mountain);
}

async function search(query) {
  searchAbort?.abort();
  searchAbort = new AbortController();
  const { signal } = searchAbort;
  $('search-status').textContent = 'Suche …';
  try {
    const found = rankResults(await fetchPlaces(searchTerm(query), signal));
    if (signal.aborted) return;
    matches = found;
    active = -1;
    results.replaceChildren(...found.map((m, i) => el('li', {
      id: `result-${i}`, role: 'option', 'aria-selected': 'false', onclick: () => pick(m),
      onmousedown: (e) => e.preventDefault(),
    }, el('b', { textContent: m.name }), el('small', { textContent: `${m.region} · ${m.elevation} m` }))));
    results.hidden = !found.length;
    input.setAttribute('aria-expanded', String(found.length > 0));
    input.removeAttribute('aria-activedescendant');
    $('search-status').textContent = found.length
      ? `${found.length} Treffer`
      : 'Nichts gefunden. Gesucht wird nur in den Alpen; probiere eine andere Schreibweise.';
  } catch (error) {
    if (signal.aborted) return;
    closeResults();
    $('search-status').textContent = 'Die Suche ist gerade nicht erreichbar.';
  }
}

input.addEventListener('input', () => {
  const query = input.value.trim();
  closeResults();
  if (query.length >= 2) searchTimer = setTimeout(() => search(query), 350);
});

input.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    input.value = '';
    closeResults();
  } else if (matches.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
    event.preventDefault();
    const step = event.key === 'ArrowDown' ? 1 : -1;
    highlight(active < 0 && step < 0 ? matches.length - 1 : (active + step + matches.length) % matches.length);
  } else if (event.key === 'Enter' && matches.length) {
    event.preventDefault();
    pick(matches[Math.max(active, 0)]);
  }
});

input.addEventListener('blur', () => {
  // Let a screen reader or keyboard move into the list before closing it.
  setTimeout(() => {
    if (!results.contains(document.activeElement) && document.activeElement !== input) closeResults();
  }, 200);
});

/* GPS */

const gps = $('gps');
gps.append(icon('locate'));
gps.addEventListener('click', () => {
  closeResults();
  const status = $('search-status');
  if (!navigator.geolocation) {
    status.textContent = 'Dieses Gerät unterstützt keine Standortbestimmung.';
    return;
  }
  status.textContent = 'Standort wird bestimmt …';
  gps.disabled = true;
  navigator.geolocation.getCurrentPosition(({ coords }) => {
    gps.disabled = false;
    status.textContent = '';
    const lat = Number(coords.latitude.toFixed(3));
    const lon = Number(coords.longitude.toFixed(3));
    selectMountain({
      name: 'Mein Standort', region: `${num(lat, 3)}° N, ${num(lon, 3)}° O`, lat, lon, elevation: null, kind: 'gps',
    });
  }, (error) => {
    gps.disabled = false;
    status.textContent = {
      1: 'Der Zugriff auf den Standort wurde abgelehnt. Du kannst ihn in den Browser-Einstellungen erlauben.',
      2: 'Der Standort ist gerade nicht verfügbar.',
      3: 'Die Standortbestimmung hat zu lange gedauert. Bitte versuche es noch einmal.',
    }[error.code] ?? 'Der Standort konnte nicht bestimmt werden.';
  }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
});

/* Controls */

$('fav').addEventListener('click', () => {
  const m = state.mountain;
  const list = store.readFavorites();
  const rest = list.filter((f) => mountainId(f) !== mountainId(m));
  store.write('favorites', rest.length === list.length ? [...list, m] : rest);
  renderPlace();
  renderFavorites();
});

$('retry').addEventListener('click', () => load({ force: true }));

$('slider').addEventListener('input', (event) => {
  const height = Number(event.target.value);
  showSliderValue(height);
  clearTimeout(customTimer);
  customAbort?.abort();
  customTimer = setTimeout(() => {
    const exact = state.data.levels.find((l) => l.height === height);
    if (exact) chooseLevel(exact.key);
    else loadCustom(height);
  }, 500);
});

for (const button of document.querySelectorAll('[data-window]')) {
  button.addEventListener('click', () => {
    state.windowHours = Number(button.dataset.window);
    for (const b of document.querySelectorAll('[data-window]')) b.setAttribute('aria-pressed', String(b === button));
    render();
  });
}

const tabs = [...document.querySelectorAll('[role="tab"]')];

function selectTab(tab) {
  state.tab = tab.dataset.tab;
  for (const t of tabs) {
    t.setAttribute('aria-selected', String(t === tab));
    t.tabIndex = t === tab ? 0 : -1;
  }
  $('chart-panel').setAttribute('aria-labelledby', tab.id);
  const level = activeLevel();
  renderChartSection(level, currentIndex(level.data));
}

tabs.forEach((tab, i) => {
  tab.addEventListener('click', () => selectTab(tab));
  tab.addEventListener('keydown', (event) => {
    const target = {
      ArrowRight: tabs[(i + 1) % tabs.length],
      ArrowLeft: tabs[(i + tabs.length - 1) % tabs.length],
      Home: tabs[0],
      End: tabs.at(-1),
    }[event.key];
    if (!target) return;
    event.preventDefault();
    target.focus();
    selectTab(target);
  });
});

/* Keeping up to date */

function refreshIfStale() {
  if (document.visibilityState !== 'visible') return;
  if (!state.data || Date.now() - state.data.savedAt > STALE_MS) load({ force: true });
  if (state.data) render();
}

document.addEventListener('visibilitychange', refreshIfStale);
window.addEventListener('online', () => load({ force: true }));
window.addEventListener('offline', () => {
  state.problem = 'Du bist offline.';
  renderStatus();
});
setInterval(() => {
  if (document.visibilityState === 'visible' && state.data && Math.floor(Date.now() / 3600000) !== state.shownHour) render();
}, 60000);

const last = store.read('last');
selectMountain(store.isMountain(last) ? last : START_MOUNTAIN);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
