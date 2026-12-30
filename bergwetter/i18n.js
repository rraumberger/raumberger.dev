// Every user-visible text and locale, in German and English with identical keys. No DOM, so node can import it.
export const LANGUAGES = ['de', 'en'];

/** ?lang= wins over the saved choice, which wins over the browser's language. Unknown values are ignored. */
export function pickLanguage({ param, stored, browser } = {}) {
  if (LANGUAGES.includes(param)) return param;
  if (LANGUAGES.includes(stored)) return stored;
  return String(browser ?? '').toLowerCase().startsWith('de') ? 'de' : 'en';
}

const clock = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };

/** Formatters for the clock of one place; `zone` is required, Intl would silently take the device's. */
function formats(locale) {
  const cache = new Map();
  return (zone) => {
    let made = cache.get(zone);
    if (!made) {
      if (!zone) throw new RangeError('no time zone');
      const make = (options) => new Intl.DateTimeFormat(locale, { timeZone: zone, ...options });
      made = { time: make(clock), weekday: make({ weekday: 'short' }), dayTime: make({ weekday: 'short', ...clock }) };
      cache.set(zone, made);
    }
    return made;
  };
}

// "Last updated" is about the device, so it is shown on the device's clock. Made on each use,
// because a formatter keeps the zone the device had when it was made.
const device = (locale, options) => (ms) => new Intl.DateTimeFormat(locale, options).format(ms);

const de = formats('de-DE');
const deTime = device('de-DE', clock);
const deDateTime = device('de-DE', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
const deDay = new Intl.DateTimeFormat('de-DE', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'numeric' });

const en = formats('en-GB');
const enTime = device('en-GB', clock);
const enDateTime = device('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const enDay = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });

const capitalise = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const list = (words, and) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} ${and} ${words.at(-1)}` : words[0]);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/*
 * The day summary. logic.js decides what to say, the functions here only word it:
 *   parts: ascending indices into morning, afternoon, evening, night
 *   condition: { type, strength: 'light' | 'heavy' | null, atTimes }
 *   wind: { severity: 'yellow' | 'red', source: 'gust' | 'free', speed }
 */
const contiguous = (parts) => parts.length > 2 && parts.at(-1) - parts[0] === parts.length - 1;

/* German */

const DE_PARTS = ['vormittags', 'nachmittags', 'abends', 'nachts'];
const DE_CONDITIONS = {
  thunder: 'Gewitter', freezingRain: 'gefrierender Regen', mixed: 'Schneeregen', rain: 'Regen', snow: 'Schneefall',
  fog: 'Nebel', sunny: 'sonnig', clear: 'klar', mostlySunny: 'meist sonnig', mostlyClear: 'meist klar',
  partly: 'wechselnd bewölkt', overcast: 'bedeckt',
};
const DE_STRENGTH = { light: 'leichter ', heavy: 'kräftiger ' };

/** "vormittags und nachts", "nachmittags bis nachts", "Tag und Nacht". */
function dePartNames(parts) {
  if (parts.length === DE_PARTS.length) return 'Tag und Nacht';
  const words = parts.map((i) => DE_PARTS[i]);
  return contiguous(parts) ? `${words[0]} bis ${words.at(-1)}` : list(words, 'und');
}

const deCondition = ({ type, strength, atTimes }) => `${atTimes ? 'zeitweise ' : ''}${DE_STRENGTH[strength] ?? ''}${DE_CONDITIONS[type]}`;
const deSource = { gust: 'Böen', free: 'Höhenwind' };
const deWindWord = { red: 'stürmisch', yellow: 'starker Wind' };
const deDetail = (wind) => `(${deSource[wind.source]} bis ${wind.speed} km/h)`;

/* English */

const EN_PARTS = ['morning', 'afternoon', 'evening', 'night'];
const EN_CONDITIONS = {
  thunder: 'thunderstorms', freezingRain: 'freezing rain', mixed: 'rain and snow', rain: 'rain', snow: 'snow',
  fog: 'fog', sunny: 'sunny', clear: 'clear', mostlySunny: 'mostly sunny', mostlyClear: 'mostly clear',
  partly: 'partly cloudy', overcast: 'overcast',
};
const EN_STRENGTH = { light: 'light ', heavy: 'heavy ' };

/** "in the morning and at night", "from the afternoon into the night", "all day and night". */
function enPartNames(parts) {
  if (parts.length === EN_PARTS.length) return 'all day and night';
  if (contiguous(parts)) {
    return parts.at(-1) === 3 ? `from the ${EN_PARTS[parts[0]]} into the night` : `from ${EN_PARTS[parts[0]]} to ${EN_PARTS[parts.at(-1)]}`;
  }
  const day = parts.filter((i) => i < 3).map((i) => EN_PARTS[i]);
  if (day.length === parts.length) return `in the ${list(day, 'and')}`;
  if (!day.length) return 'at night';
  // "in the morning, evening and at night" would read as if "in the" covered the night.
  return list([...day.map((word) => `in the ${word}`), 'at night'], 'and');
}

const enCondition = ({ type, strength, atTimes }) => `${EN_STRENGTH[strength] ?? ''}${EN_CONDITIONS[type]}${atTimes ? ' at times' : ''}`;
const enSource = { gust: 'gusts', free: 'wind aloft' };
const enWindWord = { red: 'stormy', yellow: 'strong wind' };
const enDetail = (wind) => `(${enSource[wind.source]} up to ${wind.speed} km/h)`;

export const TEXTS = {
  de: {
    lang: 'de',
    locale: 'de-DE',

    // Static page. index.html holds the same German texts as the fallback.
    title: 'Bergwetter – Wetter für Gipfel und Touren in den Alpen und weltweit',
    description: 'Bergwetter für die Alpen und weltweit: Temperatur, Höhenwind, Nullgradgrenze und Warnungen für Wanderungen, Skitouren und Klettern.',
    languageNav: 'Sprache',
    searchLabel: 'Berg oder Ort weltweit suchen',
    searchPlaceholder: 'Berg oder Ort suchen …',
    useLocation: 'Meinen Standort verwenden',
    searchResults: 'Suchergebnisse',
    favorites: 'Favoriten',
    retry: 'Erneut laden',
    altitude: 'Höhenstufe',
    customHeight: 'Freie Höhe:',
    warnings: 'Warnungen',
    warningPeriod: 'Zeitraum für Warnungen',
    current: 'Aktuell',
    next48: 'Nächste 48 Stunden',
    chooseChart: 'Diagramm wählen',
    tabTemp: 'Temperatur',
    tabPrecip: 'Niederschlag',
    tabWind: 'Wind',
    asTable: 'Werte als Tabelle',
    hourlyValues: 'Stundenwerte',
    sevenDays: '7 Tage',
    daysNote: 'Texte automatisch aus den Modelldaten erzeugt. Nacht: 22 bis 6 Uhr.',
    webcams: 'Webcams',
    noWebcams: 'Keine Webcam im Umkreis von 15 km bekannt.',
    webcamsAlpsOnly: 'Die Kameraliste deckt nur die Alpen ab.',
    webcamsNote: 'Meist regelmäßig aktualisierte Bilder. Ob eine Kamera erreichbar ist, hängt vom Betreiber ab.',
    disclaimerStrong: 'Kein Ersatz für den amtlichen Bergwetterbericht und den Lawinenlagebericht.',
    disclaimer: 'Alle Werte sind Modellprognosen und können vor Ort deutlich abweichen. Außerhalb Mitteleuropas sind die Modelle oft gröber, Vorhersagen für einzelne Gipfel können dort ungenauer sein.',
    license: 'Lizenz',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/deed.de',
    placeNames: 'Ortsnamen und Vulkane:',
    webcamLocations: 'Webcam-Standorte:',
    osmCredit: '© OpenStreetMap-Mitwirkende',
    donate: '☕ Kaffee spendieren',
    impressum: 'Impressum',
    privacyTitle: 'Datenschutz:',
    privacy: 'Für die Abfragen werden deine IP-Adresse, deine Suchbegriffe und die abgefragten Koordinaten (auch die deines GPS-Standorts) an Open-Meteo übertragen. Favoriten, die gewählte Sprache und zuletzt geladene Daten bleiben auf deinem Gerät. Webcams und Karten liegen auf externen Seiten, die du beim Öffnen besuchst. Die Kartenlinks übergeben dabei die Koordinaten des gewählten Orts (auch die deines GPS-Standorts) an opencctv.org oder openstreetmap.org. Der Spendenlink führt zu Ko-fi, einer externen Seite. Vor dem Anklicken wird nichts dorthin übertragen.',

    // Places and levels
    target: { peak: 'Gipfel', place: 'Ort', gps: 'Standort' },
    freezingAt: { peak: 'am Gipfelpunkt', place: 'für den Ort', gps: 'am Standort' },
    myLocation: 'Mein Standort',
    startRegion: 'Bayern, Deutschland',
    coordinates: (lat, lon) => `${lat}° N, ${lon}° O`,
    valleyLevel: (height) => `Tal ca. ${height} m`,
    heightValue: (height) => `${height} Meter`,
    compass: ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'],

    // Weather
    weather: {
      0: 'Klar', 1: 'Überwiegend klar', 2: 'Teilweise bewölkt', 3: 'Bedeckt', 45: 'Nebel', 48: 'Reifnebel',
      51: 'Leichter Nieselregen', 53: 'Nieselregen', 55: 'Starker Nieselregen',
      56: 'Gefrierender Nieselregen', 57: 'Starker gefrierender Nieselregen',
      61: 'Leichter Regen', 63: 'Regen', 65: 'Starker Regen', 66: 'Gefrierender Regen', 67: 'Starker gefrierender Regen',
      71: 'Leichter Schneefall', 73: 'Schneefall', 75: 'Starker Schneefall', 77: 'Schneegriesel',
      80: 'Leichte Regenschauer', 81: 'Regenschauer', 82: 'Heftige Regenschauer',
      85: 'Leichte Schneeschauer', 86: 'Starke Schneeschauer',
      95: 'Gewitter', 96: 'Gewitter mit Hagel', 99: 'Gewitter mit starkem Hagel',
    },
    unknownWeather: 'Unbekannt',
    precipitation: { mixed: 'Gemischt', snow: 'Schnee', rain: 'Regen', other: 'Niederschlag', none: 'trocken' },

    // Time
    weekday: (ms, zone) => de(zone).weekday.format(ms),
    day: (ms) => deDay.format(ms),
    hourLabel: (hour, minute = '00') => (minute === '00' ? `${hour} Uhr` : `${hour}:${minute} Uhr`),
    when: (ms, today, zone) => `${today ? `heute ${de(zone).time.format(ms)}` : de(zone).dayTime.format(ms)} Uhr`,
    now: 'jetzt',
    asOf: (ms, today) => `Stand ${(today ? deTime : deDateTime)(ms)} Uhr`,
    localTimes: (offset) => `Alle Zeiten in Ortszeit (${offset}).`,
    zoneUnknown: (offset) => `Dein Browser kennt die Zeitzone dieses Orts nicht. Alle Zeiten in GMT (${offset}).`,
    age: (ms) => {
      const minutes = Math.max(0, Math.round(ms / 60000));
      if (minutes < 1) return 'gerade eben';
      if (minutes < 60) return `vor ${minutes} ${minutes === 1 ? 'Minute' : 'Minuten'}`;
      const hours = Math.round(minutes / 60);
      if (hours < 48) return `vor ${hours} ${hours === 1 ? 'Stunde' : 'Stunden'}`;
      return `vor ${Math.round(hours / 24)} Tagen`;
    },

    // Status and errors
    offline: 'Du bist offline.',
    windNotUpdated: 'Der Höhenwind konnte nicht aktualisiert werden.',
    tooManyRequests: 'Zu viele Anfragen an den Wetterdienst. Bitte warte kurz.',
    serviceDown: 'Der Wetterdienst ist derzeit nicht erreichbar.',
    expired: (age) => `Die gespeicherten Daten (geladen ${age}) sind zu alt und reichen nicht bis zur aktuellen Stunde.`,
    storedData: (age) => `Gespeicherte Daten, geladen ${age}.`,
    noData: (name) => `Für ${name} sind noch keine Daten gespeichert.`,
    loading: 'Wetterdaten werden geladen …',
    levelFailed: (height, level) => `${height} m konnte nicht geladen werden (keine Verbindung). Angezeigt wird die nächste gespeicherte Stufe: ${level}.`,

    // Favourites
    removeFavorite: (name) => `${name} aus den Favoriten entfernen`,
    addFavorite: (name) => `${name} zu den Favoriten hinzufügen`,
    saved: 'Gemerkt',
    save: 'Merken',

    // Current weather
    surfaceWind: 'Bodenwind',
    gusts: 'Böen',
    from: (direction) => `aus ${direction}`,
    freeWindAtHeight: (height) => `Höhenwind auf ${height} m`,
    freeWindNote: 'Wind der freien Atmosphäre in dieser Höhe. An ausgesetzten Graten und Gipfeln meist realistischer als der Bodenwind.',
    precipitationNow: 'Niederschlag (diese Stunde)',
    cloudCover: 'Bewölkung',
    rainAmount: (mm) => `${mm} mm Regen`,
    snowAmount: (cm) => `${cm} cm Schnee`,
    feelsLike: (temp, height) => `gefühlt ${temp} °C · auf ${height} m`,
    freezingLevel: 'Nullgradgrenze',
    freezingNote: (at) => `Modellwert ${at}, unabhängig von der gewählten Höhe`,

    // Warnings
    thunderTitle: 'Gewittergefahr',
    thunderText: (when) => `Gewitter gemeldet, erstmals ${when} (in mindestens einer Höhenstufe).`,
    windTitle: { red: 'Sturmwarnung', yellow: 'Starker Wind' },
    windText: (speed, source, height, when) => `Bis ${speed} km/h (${deSource[source]}) auf ${height} m, ${when}.`,
    noWarningTitle: 'Keine Schwellenwerte überschritten',
    noWarningText: (hours, height) => `In den nächsten ${hours} Stunden liegen Wind und Wettercodes für ${height} m unter den Warnschwellen.`,
    noFreeWind: 'Achtung: Höhenwind fehlt ganz oder teilweise und ist nicht berücksichtigt.',

    // Chart and table
    temperature: 'Temperatur',
    rain: 'Regen',
    snowWater: 'Schnee (Wasserwert)',
    probability: 'Wahrscheinlichkeit',
    freeWind: 'Höhenwind',
    limitLine: (kmh) => `Grenze ${kmh}`,
    stormLine: (kmh) => `Sturm ${kmh}`,
    noValues: (label) => `${label}: keine Daten`,
    valueSum: (label, sum, unit) => `${label}: Summe ${sum} ${unit}`,
    valueRange: (label, min, max, unit) => `${label}: ${min} bis ${max} ${unit}`,
    chartSummary: (hours, parts) => `Diagramm der nächsten ${hours} Stunden. ${parts}. Einzelwerte stehen in der Tabelle darunter.`,
    timeColumn: 'Zeit',

    // Days
    today: 'Heute',
    dayGust: (speed, severity) => `Böen ${speed} km/h${severity ? (severity === 'red' ? ' (Sturm)' : ' (stark)') : ''}`,
    daySnow: (cm) => `Schnee ${cm} cm`,
    dayRain: (mm) => `Regen ${mm} mm`,
    daySun: (hours) => `Sonne ${hours} h`,

    // Webcams
    externalPage: '(externe Seite, öffnet in neuem Tab)',
    allWebcams: 'Alle Webcams auf der Karte (opencctv.org)',
    osmLink: 'Umgebung auf OpenStreetMap ansehen',
    directions: ['nördlich', 'nordöstlich', 'östlich', 'südöstlich', 'südlich', 'südwestlich', 'westlich', 'nordwestlich'],
    webcam: (name) => `Webcam ${name}`,
    webcamFrom: (host) => `Webcam von ${host}`,
    atTarget: { peak: 'am Gipfel', place: 'am Ort', gps: 'am Standort' },
    facing: { peak: 'Blickrichtung Gipfel', place: 'Blickrichtung Ort', gps: 'Blickrichtung Standort' },
    panorama: 'Panorama',

    // Search and GPS
    searching: 'Suche …',
    resultCount: (n) => `${n} Treffer`,
    nothingFound: 'Nichts gefunden. Probiere eine andere Schreibweise.',
    searchDown: 'Die Suche ist gerade nicht erreichbar.',
    gpsUnsupported: 'Dieses Gerät unterstützt keine Standortbestimmung.',
    gpsLocating: 'Standort wird bestimmt …',
    gpsDenied: 'Der Zugriff auf den Standort wurde abgelehnt. Du kannst ihn in den Browser-Einstellungen erlauben.',
    gpsUnavailable: 'Der Standort ist gerade nicht verfügbar.',
    gpsTimeout: 'Die Standortbestimmung hat zu lange gedauert. Bitte versuche es noch einmal.',
    gpsFailed: 'Der Standort konnte nicht bestimmt werden.',

    // Day summary
    earlySummary: (hazards, wind) => {
      const words = hazards.map((type) => DE_CONDITIONS[type]);
      if (wind) words.push(`${deWindWord[wind.severity]} ${deDetail(wind)}`);
      return words.length ? `Vor 6 Uhr ${list(words, 'und')}.` : '';
    },
    weatherSummary: (groups) => (groups.length
      ? `${capitalise(groups.map((g) => `${dePartNames(g.parts)} ${deCondition(g.condition)}`).join(', '))}.`
      : ''),
    windSummary: (wind, parts, otherwiseWindy) => {
      const names = dePartNames(parts);
      // "Tag und Nacht stürmisch" reads better than the other way round.
      const phrase = parts.length === DE_PARTS.length ? `${names} ${deWindWord[wind.severity]}` : `${deWindWord[wind.severity]} ${names}`;
      return `${capitalise(phrase)} ${deDetail(wind)}${otherwiseWindy ? ', sonst zeitweise starker Wind' : ''}.`;
    },
  },

  en: {
    lang: 'en',
    locale: 'en-GB',

    title: 'Bergwetter – mountain weather for summits and tours in the Alps and worldwide',
    description: 'Mountain weather for the Alps and worldwide: temperature, wind aloft, freezing level and warnings for hiking, ski touring and climbing.',
    languageNav: 'Language',
    searchLabel: 'Search for a mountain or place worldwide',
    searchPlaceholder: 'Search mountain or place …',
    useLocation: 'Use my location',
    searchResults: 'Search results',
    favorites: 'Favourites',
    retry: 'Reload',
    altitude: 'Altitude',
    customHeight: 'Custom height:',
    warnings: 'Warnings',
    warningPeriod: 'Warning period',
    current: 'Current',
    next48: 'Next 48 hours',
    chooseChart: 'Choose chart',
    tabTemp: 'Temperature',
    tabPrecip: 'Precipitation',
    tabWind: 'Wind',
    asTable: 'Values as a table',
    hourlyValues: 'Hourly values',
    sevenDays: '7 days',
    daysNote: 'Texts generated automatically from the model data. Night: 22:00 to 6:00.',
    webcams: 'Webcams',
    noWebcams: 'No webcam known within 15 km.',
    webcamsAlpsOnly: 'The camera list only covers the Alps.',
    webcamsNote: 'Images are usually updated regularly. Whether a camera is available depends on its operator.',
    disclaimerStrong: 'Not a substitute for the official mountain weather report and the avalanche bulletin.',
    disclaimer: 'All values are model forecasts and can differ considerably on site. Outside Central Europe the models are often coarser, so forecasts for single summits can be less accurate.',
    license: 'Licence',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/deed.en',
    placeNames: 'Place names and volcanoes:',
    webcamLocations: 'Webcam locations:',
    osmCredit: '© OpenStreetMap contributors',
    donate: '☕ Buy me a coffee',
    impressum: 'Legal notice',
    privacyTitle: 'Privacy:',
    privacy: 'To fetch the data, your IP address, your search terms and the requested coordinates (including those of your GPS location) are sent to Open-Meteo. Favourites, the chosen language and recently loaded data stay on your device. Webcams and maps are on external sites, which you visit when you open them. The map links pass the coordinates of the selected place (including those of your GPS location) to opencctv.org or openstreetmap.org. The donation link leads to Ko-fi, a separate website. Nothing is sent there before you click it.',

    target: { peak: 'Summit', place: 'Town', gps: 'Location' },
    freezingAt: { peak: 'at the summit point', place: 'for the town', gps: 'at your location' },
    myLocation: 'My location',
    startRegion: 'Bavaria, Germany',
    coordinates: (lat, lon) => `${lat}° N, ${lon}° E`,
    valleyLevel: (height) => `Valley approx. ${height} m`,
    heightValue: (height) => `${height} metres`,
    compass: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'],

    weather: {
      0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Rime fog',
      51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle',
      56: 'Freezing drizzle', 57: 'Heavy freezing drizzle',
      61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Heavy freezing rain',
      71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains',
      80: 'Light rain showers', 81: 'Rain showers', 82: 'Violent rain showers',
      85: 'Light snow showers', 86: 'Heavy snow showers',
      95: 'Thunderstorm', 96: 'Thunderstorm with hail', 99: 'Thunderstorm with heavy hail',
    },
    unknownWeather: 'Unknown',
    precipitation: { mixed: 'Mixed', snow: 'Snow', rain: 'Rain', other: 'Precipitation', none: 'dry' },

    weekday: (ms, zone) => en(zone).weekday.format(ms),
    // Some ICU versions put a comma after the weekday.
    day: (ms) => enDay.format(ms).replace(',', ''),
    hourLabel: (hour, minute = '00') => `${hour}:${minute}`,
    when: (ms, today, zone) => `${today ? 'today' : en(zone).weekday.format(ms)} at ${en(zone).time.format(ms)}`,
    now: 'now',
    asOf: (ms, today) => `As of ${(today ? enTime : enDateTime)(ms)}`,
    localTimes: (offset) => `All times are local to this place (${offset}).`,
    zoneUnknown: (offset) => `Your browser does not know this place's time zone. All times are in GMT (${offset}).`,
    age: (ms) => {
      const minutes = Math.max(0, Math.round(ms / 60000));
      if (minutes < 1) return 'just now';
      if (minutes < 60) return `${plural(minutes, 'minute')} ago`;
      const hours = Math.round(minutes / 60);
      if (hours < 48) return `${plural(hours, 'hour')} ago`;
      return `${Math.round(hours / 24)} days ago`;
    },

    offline: 'You are offline.',
    windNotUpdated: 'The wind aloft could not be updated.',
    tooManyRequests: 'Too many requests to the weather service. Please wait a moment.',
    serviceDown: 'The weather service is currently unavailable.',
    expired: (age) => `The stored data (loaded ${age}) is too old and does not reach the current hour.`,
    storedData: (age) => `Stored data, loaded ${age}.`,
    noData: (name) => `No data stored for ${name} yet.`,
    loading: 'Loading weather data …',
    levelFailed: (height, level) => `${height} m could not be loaded (no connection). Showing the nearest stored level instead: ${level}.`,

    removeFavorite: (name) => `Remove ${name} from favourites`,
    addFavorite: (name) => `Add ${name} to favourites`,
    saved: 'Saved',
    save: 'Save',

    surfaceWind: 'Surface wind',
    gusts: 'Gusts',
    from: (direction) => `from ${direction}`,
    freeWindAtHeight: (height) => `Wind aloft at ${height} m`,
    freeWindNote: 'Wind of the free atmosphere at this height. On exposed ridges and summits usually more realistic than the surface wind.',
    precipitationNow: 'Precipitation (this hour)',
    cloudCover: 'Cloud cover',
    rainAmount: (mm) => `${mm} mm rain`,
    snowAmount: (cm) => `${cm} cm snow`,
    feelsLike: (temp, height) => `feels like ${temp} °C · at ${height} m`,
    freezingLevel: 'Freezing level',
    freezingNote: (at) => `Model value ${at}, independent of the chosen height`,

    thunderTitle: 'Thunderstorm risk',
    thunderText: (when) => `Thunderstorms forecast, first ${when} (at one altitude level or more).`,
    windTitle: { red: 'Storm warning', yellow: 'Strong wind' },
    windText: (speed, source, height, when) => `Up to ${speed} km/h (${enSource[source]}) at ${height} m, ${when}.`,
    noWarningTitle: 'No thresholds exceeded',
    noWarningText: (hours, height) => `For the next ${plural(hours, 'hour')}, wind and weather codes for ${height} m are below the warning thresholds.`,
    noFreeWind: 'Caution: wind aloft is missing entirely or in part and is not taken into account.',

    temperature: 'Temperature',
    rain: 'Rain',
    snowWater: 'Snow (water equivalent)',
    probability: 'Probability',
    freeWind: 'Wind aloft',
    limitLine: (kmh) => `Limit ${kmh}`,
    stormLine: (kmh) => `Storm ${kmh}`,
    noValues: (label) => `${label}: no data`,
    valueSum: (label, sum, unit) => `${label}: total ${sum} ${unit}`,
    valueRange: (label, min, max, unit) => `${label}: ${min} to ${max} ${unit}`,
    chartSummary: (hours, parts) => `Chart of the next ${plural(hours, 'hour')}. ${parts}. Individual values are in the table below.`,
    timeColumn: 'Time',

    today: 'Today',
    dayGust: (speed, severity) => `Gusts ${speed} km/h${severity ? (severity === 'red' ? ' (storm)' : ' (strong)') : ''}`,
    daySnow: (cm) => `Snow ${cm} cm`,
    dayRain: (mm) => `Rain ${mm} mm`,
    daySun: (hours) => `Sun ${hours} h`,

    externalPage: '(external site, opens in a new tab)',
    allWebcams: 'All webcams on the map (opencctv.org)',
    osmLink: 'View the area on OpenStreetMap',
    directions: ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'],
    webcam: (name) => `Webcam ${name}`,
    webcamFrom: (host) => `Webcam from ${host}`,
    atTarget: { peak: 'at the summit', place: 'in the town', gps: 'at your location' },
    facing: { peak: 'facing the summit', place: 'facing the town', gps: 'facing your location' },
    panorama: 'Panorama',

    searching: 'Searching …',
    resultCount: (n) => plural(n, 'result'),
    nothingFound: 'Nothing found. Try a different spelling.',
    searchDown: 'Search is currently unavailable.',
    gpsUnsupported: 'This device does not support location.',
    gpsLocating: 'Finding your location …',
    gpsDenied: 'Access to your location was denied. You can allow it in your browser settings.',
    gpsUnavailable: 'Your location is currently unavailable.',
    gpsTimeout: 'Finding your location took too long. Please try again.',
    gpsFailed: 'Your location could not be determined.',

    earlySummary: (hazards, wind) => {
      const words = hazards.map((type) => EN_CONDITIONS[type]);
      // "thunderstorms and stormy" would not be a list of like things.
      if (wind) words.push(`${wind.severity === 'red' ? 'stormy wind' : 'strong wind'} ${enDetail(wind)}`);
      return words.length ? `Before 6:00: ${list(words, 'and')}.` : '';
    },
    weatherSummary: (groups) => (groups.length
      ? `${capitalise(groups.map((g) => `${enCondition(g.condition)} ${enPartNames(g.parts)}`).join(', '))}.`
      : ''),
    windSummary: (wind, parts, otherwiseWindy) => `${capitalise(enWindWord[wind.severity])} ${enPartNames(parts)} ${enDetail(wind)}${otherwiseWindy ? ', strong wind at times otherwise' : ''}.`,
  },
};

// German without any setup, as index.html.
let current = 'de';

export function setLanguage(language) {
  if (LANGUAGES.includes(language)) current = language;
}

/** The texts of the current language. */
export const t = () => TEXTS[current];
