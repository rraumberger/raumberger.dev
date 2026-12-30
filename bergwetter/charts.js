import { t } from './i18n.js';
import { RED_KMH, YELLOW_KMH, freeWindAt, zonedParts } from './logic.js';

const two = (n) => String(n).padStart(2, '0');
const hourLabel = (ms, zone) => {
  const { hour, minute } = zonedParts(ms, zone);
  return t().hourLabel(two(hour), two(minute));
};
const fmt = (v, digits = 0) => (typeof v === 'number' ? v.toLocaleString(t().locale, { maximumFractionDigits: digits }) : '–');

// Names of custom properties in style.css, which differ between the light and dark theme.
const COLORS = {
  temp: '--chart-temp', gust: '--chart-gust', free: '--chart-free', rain: '--chart-rain', snow: '--chart-snow', prob: '--chart-prob',
};

export function chartSeries(tab, slots, wind, height) {
  if (tab === 'temp') {
    return [{ label: t().temperature, unit: '°C', color: COLORS.temp, data: slots.map((s) => s.temp), digits: 1 }];
  }
  if (tab === 'precip') {
    // Water equivalent in mm for both, so that the stacked bars share one unit.
    const liquid = slots.map((s) => s.rain);
    return [
      { label: t().rain, unit: 'mm', color: COLORS.rain, data: liquid, type: 'bar', digits: 1 },
      { label: t().snowWater, unit: 'mm', color: COLORS.snow, type: 'bar', digits: 1,
        data: slots.map((s) => (s.snow > 0 ? Math.max(0, (s.precipitation ?? 0) - s.rain) : 0)) },
      { label: t().probability, unit: '%', color: COLORS.prob, data: slots.map((s) => s.probability), axis: 'percent', dashed: true },
    ];
  }
  const series = [{ label: t().gusts, unit: 'km/h', color: COLORS.gust, data: slots.map((s) => s.gust) }];
  if (height != null) {
    const free = slots.map((s) => freeWindAt(wind, height, s.time)?.speed ?? null);
    if (free.some((v) => v !== null)) series.push({ label: t().freeWind, unit: 'km/h', color: COLORS.free, data: free, dashed: true });
  }
  return series;
}

export function renderLegend(list, tab, series) {
  const items = series.map((s) => ({ text: `${s.label} (${s.unit})`, color: s.color, shape: s.type === 'bar' ? 'box' : s.dashed ? 'dashed' : '' }));
  if (tab === 'wind') {
    items.push({ text: t().limitLine(YELLOW_KMH), color: '--chart-yellow', shape: 'dashed' }, { text: t().stormLine(RED_KMH), color: '--chart-red', shape: 'dashed' });
  }
  list.replaceChildren(...items.map((item) => {
    const li = document.createElement('li');
    const mark = document.createElement('i');
    mark.className = item.shape;
    mark.style.color = `var(${item.color})`;
    li.append(mark, item.text);
    return li;
  }));
}

// Painted into the canvas, so that the chart stays readable in browsers that darken the page behind it on their own.
const backdrop = {
  id: 'backdrop',
  beforeDraw(chart, args, opts) {
    const { ctx, width, height } = chart;
    ctx.save();
    ctx.fillStyle = opts.color;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  },
};

const guides = {
  id: 'guides',
  beforeDatasetsDraw(chart, args, opts) {
    const { ctx, chartArea: a, scales: { x, y } } = chart;
    const line = (x1, y1, x2, y2, color, width, dash = []) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.setLineDash(dash);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    };
    ctx.save();
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.fillStyle = opts.colors.text;
    const local = opts.times.map((time) => zonedParts(time, opts.zone));
    opts.times.forEach((time, i) => {
      // A new date, not the hour 0: some zones skip midnight when the clocks change.
      if (i ? local[i].date === local[i - 1].date : local[i].hour !== 0) return;
      const px = x.getPixelForValue(i);
      line(px, a.top, px, a.bottom, opts.colors.day, 2);
      if (px < a.right - 20) ctx.fillText(opts.weekday(time, opts.zone), px + 4, a.top + 12);
    });
    if (opts.zero) line(a.left, y.getPixelForValue(0), a.right, y.getPixelForValue(0), opts.colors.zero, 2);
    if (opts.thresholds) {
      line(a.left, y.getPixelForValue(YELLOW_KMH), a.right, y.getPixelForValue(YELLOW_KMH), opts.colors.yellow, 2, [6, 4]);
      line(a.left, y.getPixelForValue(RED_KMH), a.right, y.getPixelForValue(RED_KMH), opts.colors.red, 2, [6, 4]);
    }
    ctx.restore();
  },
};

let chart = null;
let lastRender = null;
let watching = false;

export function renderChart(canvas, tab, slots, series, zone) {
  lastRender = [canvas, tab, slots, series, zone];
  // The canvas does not follow CSS, so it has to be redrawn when the system theme changes.
  if (!watching) {
    watching = true;
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => renderChart(...lastRender));
  }
  chart?.destroy();
  chart = null;
  if (!window.Chart) return;
  const times = slots.map((s) => s.time);
  const style = getComputedStyle(canvas);
  const css = (name) => style.getPropertyValue(name).trim();
  const text = css('--chart-text');
  const border = { color: css('--chart-axis') };
  const tickFont = { size: 12, weight: 'bold' };
  const scales = {
    x: {
      stacked: true,
      grid: { display: false },
      border,
      ticks: {
        color: text, font: tickFont, maxRotation: 0, autoSkip: false,
        callback: (value, i) => {
          const { hour, minute } = zonedParts(times[i], zone);
          if (hour % 6 !== 0) return null;
          return minute ? `${two(hour)}:${two(minute)}` : two(hour);
        },
      },
    },
    y: {
      stacked: tab === 'precip',
      ticks: { color: text, font: tickFont },
      grid: { color: css('--chart-grid') },
      border,
      ...(tab === 'temp' && { suggestedMin: 0, suggestedMax: 0 }),
      ...(tab === 'wind' && { min: 0, suggestedMax: RED_KMH + 10 }),
      ...(tab === 'precip' && { min: 0, suggestedMax: 2 }),
    },
  };
  if (tab === 'precip') {
    scales.percent = { position: 'right', min: 0, max: 100, grid: { display: false }, border, ticks: { color: css(COLORS.prob), font: tickFont, callback: (v) => `${v}%` } };
  }
  chart = new window.Chart(canvas, {
    data: {
      labels: times.map((time) => `${t().weekday(time, zone)} ${hourLabel(time, zone)}`),
      datasets: series.map((s) => ({
        type: s.type ?? 'line',
        label: `${s.label} (${s.unit})`,
        data: s.data,
        yAxisID: s.axis ?? 'y',
        borderColor: css(s.color),
        backgroundColor: css(s.color),
        borderWidth: s.type === 'bar' ? 0 : 3,
        borderDash: s.dashed ? [6, 4] : [],
        pointRadius: 0,
        pointHoverRadius: 5,
        stack: s.type === 'bar' ? 'precip' : s.label,
        order: s.type === 'bar' ? 2 : 1,
      })),
    },
    options: {
      maintainAspectRatio: false,
      // Without it Chart.js formats tooltips and ticks as the browser does; German keeps doing that.
      ...(t().lang !== 'de' && { locale: t().locale }),
      animation: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? false : { duration: 250 },
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: css('--tooltip-bg'),
          titleColor: css('--tooltip-text'),
          bodyColor: css('--tooltip-text'),
          borderColor: css('--tooltip-border'),
          borderWidth: 1,
          multiKeyBackground: css('--tooltip-key'),
        },
        backdrop: { color: css('--surface') },
        guides: {
          times, zone, weekday: t().weekday, zero: tab === 'temp', thresholds: tab === 'wind',
          colors: {
            text, day: css('--chart-day'), zero: css('--chart-zero'), yellow: css('--chart-yellow'), red: css('--chart-red'),
          },
        },
      },
      scales,
    },
    plugins: [backdrop, guides],
  });
  canvas.setAttribute('aria-label', summary(slots, series));
}

function summary(slots, series) {
  const parts = series.map((s) => {
    const values = s.data.filter((v) => typeof v === 'number');
    if (!values.length) return t().noValues(s.label);
    if (s.type === 'bar') return t().valueSum(s.label, fmt(values.reduce((a, b) => a + b, 0), 1), s.unit);
    return t().valueRange(s.label, fmt(Math.min(...values)), fmt(Math.max(...values)), s.unit);
  });
  return t().chartSummary(slots.length, parts.join('. '));
}

export function renderTable(table, slots, series, zone) {
  const cell = (tag, text) => {
    const el = document.createElement(tag);
    el.textContent = text;
    return el;
  };
  const head = document.createElement('tr');
  head.append(cell('th', t().timeColumn), ...series.map((s) => cell('th', `${s.label} (${s.unit})`)));
  const rows = slots.map((slot, i) => {
    const tr = document.createElement('tr');
    tr.append(cell('td', `${t().weekday(slot.time, zone)} ${hourLabel(slot.time, zone)}`), ...series.map((s) => cell('td', fmt(s.data[i], s.digits))));
    return tr;
  });
  table.replaceChildren(head, ...rows);
}
