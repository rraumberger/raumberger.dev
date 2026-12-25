const CLOUD = '<path d="M7 18h10a4 4 0 0 0 .6-7.96A6 6 0 0 0 6.1 11.2 3.5 3.5 0 0 0 7 18z"/>';
const HIGH_CLOUD = '<path d="M7 14h10a3.5 3.5 0 0 0 .5-6.96A5.5 5.5 0 0 0 6.7 8.1 3 3 0 0 0 7 14z"/>';

const PATHS = {
  clear: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  night: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z"/>',
  partly: '<path d="M8 3v1.5M3 8h1.5M4.5 4.5l1 1M11.5 4.5l-1 1M5.6 10.4A3.5 3.5 0 0 1 11 6.5"/><path d="M9 20h8a3.5 3.5 0 0 0 .5-6.96A5 5 0 0 0 8 14a3 3 0 0 0 1 6z"/>',
  partlyNight: '<path d="M11 9.5A4.5 4.5 0 0 1 6.5 3 4.5 4.5 0 0 0 5 11.5"/><path d="M9 20h8a3.5 3.5 0 0 0 .5-6.96A5 5 0 0 0 8 14a3 3 0 0 0 1 6z"/>',
  cloud: CLOUD,
  fog: `${HIGH_CLOUD}<path d="M4 18h16M6 21.5h12"/>`,
  drizzle: `${HIGH_CLOUD}<path d="M8 18v1M12 18v1M16 18v1M10 21v1M14 21v1"/>`,
  rain: `${HIGH_CLOUD}<path d="M9 17l-2 4M13 17l-2 4M17 17l-2 4"/>`,
  sleet: `${HIGH_CLOUD}<path d="M9 17l-2 4M16 18v4M14 20h4"/>`,
  snow: `${HIGH_CLOUD}<path d="M8 17v4M6 19h4M16 17v4M14 19h4M12 20v2.5"/>`,
  thunder: `${HIGH_CLOUD}<path d="M13 14l-4 5h4l-2 4"/>`,
  arrow: '<path d="M12 21V4M6 10l6-6 6 6"/>',
  star: '<path d="M12 3l2.8 5.8 6.2.9-4.5 4.4 1 6.2-5.5-3-5.5 3 1-6.2L3 9.7l6.2-.9z"/>',
  locate: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
  warning: '<path d="M12 3L2 20h20zM12 10v4M12 17v.5"/>',
  wind: '<path d="M3 8h10a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h6a2.5 2.5 0 1 1-2.5 2.5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5V8"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
};

export function icon(name, className = '') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', `icon ${className}`.trim());
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.innerHTML = PATHS[name] ?? PATHS.cloud;
  return svg;
}
