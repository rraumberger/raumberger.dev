import { TEXTS, moodName, parseDate, pickLanguage, sceneName, verdict } from './christmas.js';

// What falls or drifts in a scene: [kind, how many, seconds per crossing if not the kind's usual].
const PARTICLES = {
  christmas: ['snow', 60],
  hopeful: ['snow', 10, [12, 22]],
  excited: ['snow', 25],
  veryexcited: ['snow', 40],
  bursting: ['snow', 50],
  february: ['wind', 14],
  april: ['rain', 40],
  may: ['petal', 24],
  october: ['leaf', 22],
  november: ['rain', 60],
};
const SECONDS = { snow: [7, 16], rain: [0.8, 1.4], wind: [1.6, 3.5], petal: [9, 18], leaf: [8, 15] };
const params = new URLSearchParams(location.search);
const language = pickLanguage({ param: params.get('lang'), browser: navigator.language });
// ?date=YYYY-MM-DD shows another day; anything invalid means today.
const preview = parseDate(params.get('date'));
const particles = document.getElementById('particles');
let shownDay;

const between = (min, max) => min + Math.random() * (max - min);

function makeParticles([kind, count, seconds = SECONDS[kind]] = []) {
  particles.className = kind ?? '';
  return Array.from({ length: count ?? 0 }, () => {
    const particle = document.createElement('span');
    const duration = between(...seconds);
    for (const [name, value] of [
      ['--x', `${between(0, 100)}%`],
      ['--y', `${between(0, 100)}%`],
      ['--size', `${between(3, 9)}px`],
      ['--drift', `${between(-8, 8)}vw`],
      ['--duration', `${duration}s`],
      // A negative delay starts with particles already all over the sky.
      ['--delay', `${-between(0, duration)}s`],
      ['--opacity', between(0.45, 0.95)],
    ]) particle.style.setProperty(name, value);
    return particle;
  });
}

function show(id, text) {
  const node = document.getElementById(id);
  node.textContent = text ?? '';
  node.hidden = !text;
}

function render() {
  const date = preview ?? new Date();
  if (date.toDateString() === shownDay) return;
  shownDay = date.toDateString();

  const { question, answer, line, countdown } = verdict(date, language);
  document.documentElement.lang = language;
  const scene = sceneName(date);
  document.documentElement.className = `${moodName(date)} ${scene}`;
  document.title = question;
  show('question', question);
  show('answer', answer);
  show('line', line);
  show('countdown', countdown);
  show('donate', TEXTS[language].donate);
  show('impressum', TEXTS[language].impressum);
  particles.replaceChildren(...makeParticles(PARTICLES[scene]));
}

render();
setInterval(render, 60000);
document.addEventListener('visibilitychange', render);
