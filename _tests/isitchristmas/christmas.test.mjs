// A zone with DST, so that the countdown is tested across 23 and 25 hour days.
process.env.TZ = 'Europe/Vienna';

import test from 'node:test';
import assert from 'node:assert/strict';
import { TEXTS, daysUntilChristmas, headlineTier, isChristmas, jokeLines, moodName, parseDate, pickLanguage, sceneName, verdict } from '../../isitchristmas/christmas.js';

const at = (y, m, d, h = 12, min = 0) => new Date(y, m - 1, d, h, min);

test('Christmas is 24 to 26 December in local time', () => {
  assert.equal(isChristmas(at(2026, 12, 23, 23, 59)), false);
  assert.equal(isChristmas(at(2026, 12, 24, 0, 0)), true);
  assert.equal(isChristmas(at(2026, 12, 26, 23, 59)), true);
  assert.equal(isChristmas(at(2026, 12, 27, 0, 0)), false);
  assert.equal(isChristmas(at(2026, 11, 25)), false);
});

test('countdown counts calendar days to the next 24 December', () => {
  assert.equal(daysUntilChristmas(at(2026, 12, 23, 23, 59)), 1);
  assert.equal(daysUntilChristmas(at(2026, 12, 25)), 0);
  assert.equal(daysUntilChristmas(at(2026, 12, 27, 0, 0)), 362);
  assert.equal(daysUntilChristmas(at(2027, 1, 1)), 357);
  assert.equal(daysUntilChristmas(at(2027, 12, 27)), 363); // 2028 is a leap year
  assert.equal(daysUntilChristmas(at(2028, 1, 1)), 358);
});

test('countdown is not disturbed by DST changes', () => {
  assert.notEqual(at(2026, 3, 28).getTimezoneOffset(), at(2026, 3, 30).getTimezoneOffset());
  for (const [month, day, expected] of [[3, 28, 271], [3, 29, 270], [3, 30, 269], [10, 24, 61], [10, 25, 60], [10, 26, 59]]) {
    for (const [hour, minute] of [[0, 0], [23, 59]]) {
      assert.equal(daysUntilChristmas(at(2026, month, day, hour, minute)), expected);
    }
  }
});

test('language: ?lang= wins, then a German browser, else English', () => {
  assert.equal(pickLanguage({ param: 'en', browser: 'de-AT' }), 'en');
  assert.equal(pickLanguage({ param: 'de', browser: 'en-US' }), 'de');
  assert.equal(pickLanguage({ param: 'fr', browser: 'de' }), 'de');
  assert.equal(pickLanguage({ param: null, browser: 'DE-CH' }), 'de');
  assert.equal(pickLanguage({ param: null, browser: 'fr-FR' }), 'en');
  assert.equal(pickLanguage({ param: null, browser: undefined }), 'en');
});

test('preview dates: only real days', () => {
  assert.equal(parseDate('2026-12-24').toDateString(), at(2026, 12, 24).toDateString());
  for (const bad of [null, '', 'today', '2026-13-01', '2026-02-29', '2026-12-24T10:00', '24.12.2026']) {
    assert.equal(parseDate(bad), null, String(bad));
  }
});

test('both languages have the same texts and the same number of jokes', () => {
  const shape = value => {
    if (Array.isArray(value)) return value.length;
    if (typeof value !== 'object') return typeof value;
    return Object.entries(value).map(([key, entry]) => [key, shape(entry)]);
  };
  assert.deepEqual(shape(TEXTS.de), shape(TEXTS.en));
  assert.equal(TEXTS.en.christmas.length, 3);
  assert.doesNotMatch(JSON.stringify(TEXTS), /\u2014/);
});

test('the donation link is labelled in both languages', () => {
  assert.equal(TEXTS.en.donate, '🥕 Buy the snowman a carrot');
  assert.equal(TEXTS.de.donate, '🥕 Spendier dem Schneemann eine Karotte');
});

test('the legal notice link is labelled in both languages', () => {
  assert.equal(TEXTS.en.impressum, 'Legal notice');
  assert.equal(TEXTS.de.impressum, 'Impressum');
});

test('verdict on normal days', () => {
  assert.equal(verdict(at(2026, 12, 23), 'en').countdown, '1 day to go');
  assert.equal(verdict(at(2026, 12, 23), 'de').countdown, 'Noch 1 Tag');
  assert.equal(verdict(at(2026, 12, 23), 'en').line, TEXTS.en.almost);
  assert.equal(verdict(at(2026, 12, 27), 'de').countdown, 'Noch 362 Tage');
  for (const day of [27, 31]) assert.ok(TEXTS.en.missed.includes(verdict(at(2026, 12, day), 'en').line));
  const july = verdict(at(2026, 7, 1, 0, 0), 'en');
  assert.ok(TEXTS.en.headlines.far.includes(july.answer));
  assert.equal(july.answer, verdict(at(2026, 7, 1, 23, 59), 'en').answer);
  assert.equal(july.line, verdict(at(2026, 7, 1, 23, 59), 'en').line);
  assert.notEqual(july.line, verdict(at(2026, 7, 2), 'en').line);
});

test('verdict on Christmas: one line per day and no countdown', () => {
  [24, 25, 26].forEach((day, i) => {
    const result = verdict(at(2026, 12, day), 'de');
    assert.equal(result.answer, 'JA!');
    assert.equal(result.line, TEXTS.de.christmas[i]);
    assert.equal(result.countdown, null);
  });
});

test('headline tiers change on the right days', () => {
  for (const [month, day, tier] of [
    [1, 1, 'far'], [10, 24, 'far'], [10, 25, 'soon'], [12, 9, 'soon'], [12, 10, 'near'],
    [12, 22, 'near'], [12, 23, 'eve'], [12, 27, 'missed'], [12, 31, 'missed'],
  ]) {
    assert.equal(headlineTier(at(2026, month, day)), tier, `${day}.${month}.`);
  }
});

test('every day of a normal and a leap year has a headline that fits its tier', () => {
  for (const year of [2027, 2028]) {
    for (let date = at(year, 1, 1); date.getFullYear() === year; date.setDate(date.getDate() + 1)) {
      for (const language of ['de', 'en']) {
        const { christmas, answer, line } = verdict(date, language);
        const allowed = christmas ? [TEXTS[language].yes] : TEXTS[language].headlines[headlineTier(date)];
        assert.ok(answer && allowed.includes(answer), `${date.toDateString()} ${language}`);
        assert.ok(line && !line.includes(answer), `${date.toDateString()} ${language}: ${answer} / ${line}`);
      }
    }
  }
});

test('each tier picks from its own lines', () => {
  for (const language of ['de', 'en']) {
    const { days, status, almost, missed } = TEXTS[language];
    assert.deepEqual(jokeLines('eve', language), [almost]);
    assert.deepEqual(jokeLines('near', language), status.near);
    assert.deepEqual(jokeLines('missed', language), missed);
    for (const tier of ['far', 'soon']) {
      assert.deepEqual(jokeLines(tier, language).toSorted(), [...days, ...status[tier]].toSorted());
    }
  }
});

test('every line shows up within its tier over a few years, and stays for the whole day', () => {
  for (const language of ['de', 'en']) {
    const seen = {};
    for (let date = at(2026, 1, 1); date.getFullYear() < 2029; date.setDate(date.getDate() + 1)) {
      if (isChristmas(date)) continue;
      const [y, m, d] = [date.getFullYear(), date.getMonth() + 1, date.getDate()];
      const { line } = verdict(date, language);
      assert.equal(verdict(at(y, m, d, 0, 0), language).line, line);
      assert.equal(verdict(at(y, m, d, 23, 59), language).line, line);
      (seen[headlineTier(date)] ??= new Set()).add(line);
    }
    for (const tier of ['far', 'soon', 'near', 'eve', 'missed']) {
      assert.deepEqual([...seen[tier]].toSorted(), jokeLines(tier, language).toSorted(), `${tier} ${language}`);
    }
  }
});

test('a scene per month and a mood for it', () => {
  const months = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november'];
  months.forEach((name, i) => {
    const first = at(2027, i + 1, 1, 0, 0);
    const last = at(2027, i + 2, 0, 23, 59);
    for (const date of [first, last]) {
      assert.equal(sceneName(date), name);
      assert.equal(moodName(date), 'sad');
    }
  });
});

test('December stages change on the right days', () => {
  for (const [year, month, day, scene, mood] of [
    [2027, 11, 30, 'november', 'sad'], [2027, 12, 1, 'hopeful', 'eager'], [2027, 12, 9, 'hopeful', 'eager'],
    [2027, 12, 10, 'excited', 'eager'], [2027, 12, 16, 'excited', 'eager'], [2027, 12, 17, 'veryexcited', 'eager'],
    [2027, 12, 22, 'veryexcited', 'eager'], [2027, 12, 23, 'bursting', 'eager'], [2027, 12, 24, 'christmas', 'happy'],
    [2027, 12, 26, 'christmas', 'happy'], [2027, 12, 27, 'missed', 'sad'], [2027, 12, 31, 'missed', 'sad'],
    [2028, 1, 1, 'january', 'sad'],
  ]) {
    for (const [hour, minute] of [[0, 0], [23, 59]]) {
      const date = at(year, month, day, hour, minute);
      assert.deepEqual([sceneName(date), moodName(date)], [scene, mood], `${day}.${month}.`);
    }
  }
});

test('no jokes about a sad snowman while he looks forward to Christmas', () => {
  for (let year = 2026; year < 2040; year++) {
    for (let day = 1; day <= 23; day++) {
      assert.doesNotMatch(verdict(at(year, 12, day), 'en').line, /crying|For nothing/);
      assert.doesNotMatch(verdict(at(year, 12, day), 'de').line, /weint|umsonst/);
    }
  }
});
