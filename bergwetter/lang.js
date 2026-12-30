// Chooses the language and translates the static page. German is what index.html already says.
import { pickLanguage, setLanguage, t } from './i18n.js';
import * as store from './store.js';

setLanguage(pickLanguage({
  param: new URLSearchParams(location.search).get('lang'),
  stored: store.read('lang'),
  browser: navigator.language,
}));

// Only a click saves the choice: opening someone's ?lang= link must not change it.
for (const link of document.querySelectorAll('[data-lang]')) {
  if (link.dataset.lang === t().lang) link.setAttribute('aria-current', 'true');
  link.addEventListener('click', () => store.write('lang', link.dataset.lang));
}

if (t().lang !== 'de') {
  document.documentElement.lang = t().lang;
  for (const node of document.querySelectorAll('[data-i18n]')) node.textContent = t()[node.dataset.i18n];
  for (const attribute of ['aria-label', 'placeholder', 'title', 'content', 'href']) {
    for (const node of document.querySelectorAll(`[data-i18n-${attribute}]`)) {
      node.setAttribute(attribute, t()[node.getAttribute(`data-i18n-${attribute}`)]);
    }
  }
}
