// Dates and texts of the Christmas page. No DOM, so node can import it.
// All dates are read in the visitor's local time.

export const TEXTS = {
  en: {
    question: 'Is it Christmas?',
    yes: 'YES!',
    donate: '🥕 Buy the snowman a carrot',
    impressum: 'Legal notice',
    headlines: {
      eve: ['So close.'],
      near: ['Almost there.', 'Very nearly.', 'Not quite yet.'],
      soon: ['Soon.', 'Not yet.', 'Hold that thought.'],
      far: ['Not even close.', 'Patience.', 'Nowhere near.', 'Not today.'],
      missed: ['Just missed it.', 'Too late.'],
    },
    dayToGo: '1 day to go',
    daysToGo: '{n} days to go',
    christmas: [
      'It is. Act surprised when you unwrap the socks.',
      'Still Christmas. Pyjamas count as formal wear today.',
      'Day three. The snowman is stuffed and would like to lie down.',
    ],
    almost: 'The snowman is pretending not to be excited.',
    missed: [
      'The snowman saved you a crumb.',
      'Santa is asleep. Please do not ring.',
      'The pixies are taking their overtime off.',
    ],
    // North Pole status, following the calendar.
    status: {
      far: [
        'Santa is on holiday and not answering mail.',
        'The sleigh is in for its inspection.',
        'The reindeer are on a grass diet.',
        'The pixies are finally reading the manual.',
        'Santa has shaved. Nobody is allowed to mention it.',
      ],
      soon: [
        'Rudolph has started his training.',
        'Santa is ordering wrapping paper by the tonne.',
        'The pixies are back from holiday. Reluctantly.',
        'The sleigh passed its inspection. Barely.',
        'Santa is trying on last year’s trousers. Tense moment.',
      ],
      near: [
        'Santa is sorting hard: naughty or nice?',
        'The pixies are working overtime.',
        'Rudolph is polishing his nose.',
        'The sleigh is full. Then another parcel turned up.',
        'Santa is checking his list. Twice, as usual.',
        'The toy workshop has run out of sticky tape.',
        'The reindeer have stopped snacking. Mostly.',
      ],
    },
    days: [
      'The snowman has checked the calendar twice. Same result.',
      'Reloading this page will not make the Earth spin faster.',
      'He put on his best carrot for this. For nothing.',
      'Gingerbread in the supermarket does not count.',
      'He is not crying. He is melting with intent.',
      'We admire your optimism. We do not share it.',
      'Put the cookies back. Nobody is coming tonight.',
      'Good news: it is not too late to forget the presents.',
    ],
  },
  de: {
    question: 'Ist Weihnachten?',
    yes: 'JA!',
    donate: '🥕 Spendier dem Schneemann eine Karotte',
    impressum: 'Impressum',
    headlines: {
      eve: ['Fast!'],
      near: ['Gleich.', 'Beinahe.', 'Noch nicht ganz.'],
      soon: ['Bald.', 'Noch nicht.', 'Moment noch.'],
      far: ['Noch lange nicht.', 'Geduld.', 'Keine Spur.', 'Heute nicht.'],
      missed: ['Knapp vorbei.', 'Zu spät.'],
    },
    dayToGo: 'Noch 1 Tag',
    daysToGo: 'Noch {n} Tage',
    christmas: [
      'Endlich! Tu überrascht, wenn du die Socken auspackst.',
      'Immer noch Weihnachten. Der Pyjama gilt heute als Festkleidung.',
      'Tag drei. Der Schneemann ist pappsatt und will nur noch liegen.',
    ],
    almost: 'Der Schneemann tut so, als wäre er gar nicht aufgeregt.',
    missed: [
      'Der Schneemann hat dir einen Krümel aufgehoben.',
      'Der Weihnachtsmann schläft. Bitte nicht klingeln.',
      'Die Wichtel feiern ihre Überstunden ab.',
    ],
    // North Pole status, following the calendar.
    status: {
      far: [
        'Der Weihnachtsmann hat Urlaub und liest keine Post.',
        'Der Schlitten ist beim TÜV.',
        'Die Rentiere sind auf Grasdiät.',
        'Die Wichtel lesen endlich die Anleitung.',
        'Der Weihnachtsmann hat sich rasiert. Bitte nicht ansprechen.',
      ],
      soon: [
        'Rudolph hat mit dem Training angefangen.',
        'Der Weihnachtsmann bestellt Geschenkpapier tonnenweise.',
        'Die Wichtel sind aus dem Urlaub zurück. Widerwillig.',
        'Der Schlitten hat den TÜV bestanden. Gerade so.',
        'Der Weihnachtsmann probiert die Hose vom Vorjahr an. Es bleibt spannend.',
      ],
      near: [
        'Der Weihnachtsmann sortiert fleißig: brav oder frech?',
        'Die Wichtel schieben Überstunden.',
        'Rudolph poliert seine Nase.',
        'Der Schlitten ist voll. Da taucht noch ein Paket auf.',
        'Der Weihnachtsmann prüft seine Liste. Wie immer zweimal.',
        'In der Spielzeugwerkstatt ist das Klebeband aus.',
        'Die Rentiere naschen nicht mehr. Meistens.',
      ],
    },
    days: [
      'Der Schneemann hat zweimal im Kalender nachgesehen. Gleiches Ergebnis.',
      'Du kannst noch so oft neu laden, die Erde dreht sich nicht schneller.',
      'Extra die gute Karotte angesteckt. Alles umsonst.',
      'Lebkuchen im Supermarkt zählen nicht.',
      'Er weint nicht. Er taut nur mit Nachdruck.',
      'Schön, dass du so optimistisch bist. Einer muss es ja sein.',
      'Finger weg von den Keksen. Der Besuch lässt auf sich warten.',
      'Die gute Nachricht: Noch kannst du die Geschenke in aller Ruhe vergessen.',
    ],
  },
};

// Positions in `days`, the same in both languages: the wasted carrot and the not crying.
const SAD_JOKES = [2, 4];

// Number of the calendar day. Going through UTC keeps DST's 23 and 25 hour days out of it.
const dayNumber = (year, month, day) => Date.UTC(year, month, day) / 86400000;

export function isChristmas(date) {
  return date.getMonth() === 11 && date.getDate() >= 24 && date.getDate() <= 26;
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november'];

// What the picture shows: 'christmas', the month, or December's stage of anticipation.
export function sceneName(date) {
  if (isChristmas(date)) return 'christmas';
  if (date.getMonth() < 11) return MONTHS[date.getMonth()];
  const day = date.getDate();
  if (day > 26) return 'missed';
  if (day === 23) return 'bursting';
  if (day >= 17) return 'veryexcited';
  return day >= 10 ? 'excited' : 'hopeful';
}

// happy on Christmas, eager in the run-up to it in December, sad on every other day.
export function moodName(date) {
  if (isChristmas(date)) return 'happy';
  return date.getMonth() === 11 && date.getDate() < 24 ? 'eager' : 'sad';
}

export function daysUntilChristmas(date) {
  if (isChristmas(date)) return 0;
  const year = date.getFullYear();
  const next = date.getMonth() === 11 && date.getDate() > 26 ? year + 1 : year;
  return dayNumber(next, 11, 24) - dayNumber(year, date.getMonth(), date.getDate());
}

// Which group of headlines fits a day that isn't Christmas.
export function headlineTier(date) {
  const days = daysUntilChristmas(date);
  if (date.getMonth() === 11 && date.getDate() > 26) return 'missed';
  if (days === 1) return 'eve';
  if (days <= 14) return 'near';
  return days <= 60 ? 'soon' : 'far';
}

// The joke lines a tier picks from. In the long tiers, status lines alternate with the snowman jokes.
export function jokeLines(tier, language) {
  const { days, status, almost, missed } = TEXTS[language];
  if (tier === 'eve') return [almost];
  if (tier === 'near') return status.near;
  if (tier === 'missed') return missed;
  return days.flatMap((joke, i) => [joke, ...status[tier].slice(i, i + 1)]);
}

export function pickLanguage({ param, browser }) {
  if (param === 'de' || param === 'en') return param;
  return /^de\b/i.test(browser ?? '') ? 'de' : 'en';
}

// 'YYYY-MM-DD' as a local date, or null if it isn't a real day.
export function parseDate(text) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text ?? '');
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(year, month - 1, day);
  return date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}

// Everything the page says on the given day. The countdown is null during Christmas.
export function verdict(date, language) {
  const texts = TEXTS[language];
  const { question } = texts;
  if (isChristmas(date)) {
    return { christmas: true, question, answer: texts.yes, line: texts.christmas[date.getDate() - 24], countdown: null };
  }
  const days = daysUntilChristmas(date);
  const today = dayNumber(date.getFullYear(), date.getMonth(), date.getDate());
  const pick = list => list[today % list.length];
  const tier = headlineTier(date);
  // While he looks forward to it (1 to 9 December), the jokes about him being sad don't fit.
  const sadJokes = moodName(date) === 'eager' ? SAD_JOKES.map(i => texts.days[i]) : [];
  const line = pick(jokeLines(tier, language).filter(joke => !sadJokes.includes(joke)));
  const countdown = days === 1 ? texts.dayToGo : texts.daysToGo.replace('{n}', days);
  return { christmas: false, question, answer: pick(texts.headlines[tier]), line, countdown };
}
