// SPDX-FileCopyrightText: 2026 Mirko Häberlin
// SPDX-License-Identifier: GPL-3.0-or-later

// uPlot with German time labels, tooltip, touch gestures and gaps.
import uPlot from 'uplot';

const DAY = 86400;
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Resolve a CSS variable to a colour that a canvas understands (light-dark included). */
export function color(name, host = document.body) {
  const probe = document.createElement('i');
  probe.style.color = `var(${name})`;
  host.append(probe);
  const value = getComputedStyle(probe).color;
  probe.remove();
  return value || css(name);
}

/** All times are shown in UTC or in the time zone of the device. */
export const clock = { utc: true };
const two = (n) => String(n).padStart(2, '0');
const parts = (t) => {
  const d = new Date(t * 1000);
  return clock.utc ? [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes()]
    : [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()];
};
export const zone = () => (clock.utc ? 'UTC' : 'Ortszeit');
export const isoDay = (t) => { const [y, m, d] = parts(t); return `${y}-${two(m)}-${two(d)}`; };
export const dateTime = (t) => { const [, , , h, min] = parts(t); return `${isoDay(t)} ${two(h)}:${two(min)}`; };
export const number = (v, digits = 0) => (Number.isFinite(v)
  ? v.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits }) : '–');

function timeLabels(u, splits, axis, space, step) {
  let last = '';
  return splits.map((t) => {
    if (t === null) return '';
    const [y, m, d, h, min] = parts(t);
    if (step >= 28 * DAY) return `${y}-${two(m)}`;
    const label = `${two(m)}-${two(d)}`, text = `${two(h)}:${two(min)}`;
    if (step >= DAY) return label;
    const out = label === last ? text : `${text}\n${label}`;
    last = label;
    return out;
  });
}

/** Insert an empty point wherever values are missing in time, so no line bridges a gap. */
export function withGaps(t, columns, interval, from, to) {
  const x = [], ys = columns.map(() => []);
  for (let i = from; i < to; i++) {
    if (i > from && t[i] - t[i - 1] > 1.5 * interval) {
      x.push(t[i - 1] + interval);
      ys.forEach((y) => y.push(null));
    }
    x.push(t[i]);
    ys.forEach((y, k) => y.push(Number.isNaN(columns[k][i]) ? null : columns[k][i]));
  }
  return [x, ...ys];
}

/**
 * series: [{ label, color: '--s1', width, tip }]
 * options: { unit, digits, height, lines: () => [{ cm, name }], onRange(from, to), zeroBased, tipTime }
 */
export function chart(root, series, data, options) {
  root.chart?.destroy();
  root.replaceChildren();
  const tip = Object.assign(document.createElement('div'), { className: 'tip', hidden: true });
  const { unit, digits = 0, height = 260, lines = () => [], onRange, zoom = 1 } = options; // zoom enlarges text and lines for figures
  const width = () => Math.max(root.clientWidth, 200);

  const u = new uPlot({
    width: width(), height,
    tzDate: (t) => (clock.utc ? uPlot.tzDate(new Date(t * 1000), 'Etc/UTC') : new Date(t * 1000)),
    bands: options.band ? [{ series: options.band, fill: color('--band', root) }] : [],
    legend: { show: false },
    cursor: { y: false, points: { size: 8 }, drag: { x: true, y: false, setScale: false } },
    scales: {
      y: {
        range: (_, min, max) => {
          if (min === null) return [0, 1];
          for (const l of lines()) max = Math.max(max, l.cm);
          const pad = (max - min || 1) * 0.08;
          return [options.zeroBased ? Math.min(0, min - (min < 0 ? pad : 0)) : min - pad, max + pad];
        },
      },
    },
    axes: [
      { stroke: color('--soft', root), grid: { show: false }, ticks: { stroke: color('--rule', root) }, values: timeLabels, space: 62 * zoom, size: 44 * zoom, gap: 5 * zoom, font: `${13 * zoom}px sans-serif` },
      { stroke: color('--soft', root), grid: { stroke: color('--grid', root), width: zoom }, ticks: { show: false }, size: 48 * zoom, space: 40 * zoom, gap: 5 * zoom, font: `${13 * zoom}px sans-serif`,
        values: (_, v) => { const d = v.length > 1 && v[1] - v[0] < 1 ? 1 : 0; return v.map((n) => number(n, d)); } },
    ],
    series: [{}, ...series.map((s) => ({
      label: s.label, stroke: color(s.color, root), width: (s.width ?? 2) * zoom, points: { show: false }, spanGaps: false,
      ...(s.dots && { paths: () => null, points: { show: true, size: 7 * zoom, width: zoom, fill: color(s.color, root), stroke: color('--bg', root) } }),
    }))],
    hooks: {
      draw: [(u) => {
        const { ctx, bbox } = u, px = devicePixelRatio * zoom;
        ctx.save();
        ctx.font = `600 ${13 * px}px sans-serif`;
        for (const l of lines()) {
          const y = u.valToPos(l.cm, 'y', true);
          ctx.strokeStyle = color('--mark', root); ctx.lineWidth = 1.5 * px; ctx.setLineDash([6 * px, 5 * px]);
          ctx.beginPath(); ctx.moveTo(bbox.left, y); ctx.lineTo(bbox.left + bbox.width, y); ctx.stroke();
          ctx.fillStyle = color('--mark', root); ctx.textAlign = 'left'; ctx.fillText(l.name, bbox.left + 4 * px, y - 5 * px);
        }
        ctx.restore();
      }],
      setCursor: [(u) => {
        if (u.touched && u.cursor.left < 0) return; // keep the values after the finger is lifted
        const i = u.cursor.idx;
        const rows = i === null || i === undefined || u.cursor.left < 0 ? []
          : series.map((s, k) => [s, u.data[k + 1][i]]).filter(([s, v]) => !s.quiet && v !== null && v !== undefined);
        tip.hidden = !rows.length;
        if (!rows.length) return;
        tip.replaceChildren(`${dateTime(u.data[0][i])} ${zone()}`, ...rows.flatMap(([s, v]) => {
          const key = document.createElement('i'), value = document.createElement('b');
          key.style.setProperty('--c', `var(${s.color})`);
          const margin = s.upper ? u.data[s.upper][i] - v : NaN;
          value.textContent = `${number(v, digits)}${Number.isFinite(margin) ? ` ± ${number(margin, digits)}` : ''} ${unit}`;
          return [document.createElement('br'), key, value, ` ${s.label}`];
        }));
        const x = u.cursor.left + u.over.offsetLeft;
        const left = x > root.clientWidth / 2 ? x - tip.offsetWidth - 12 : x + 12;
        tip.style.left = `${Math.max(0, Math.min(left, root.clientWidth - tip.offsetWidth))}px`;
      }],
      setSelect: [(u) => {
        if (u.select.width < 10) return;
        const a = u.posToVal(u.select.left, 'x'), b = u.posToVal(u.select.left + u.select.width, 'x');
        u.setSelect({ left: 0, top: 0, width: 0, height: 0 }, false);
        onRange?.(a, b);
      }],
    },
  }, data, root);
  root.append(tip);
  root.chart = u;
  touch(u, onRange);

  root.resize ??= new ResizeObserver(() => {
    if (root.chart && root.clientWidth && root.chart.width !== width()) root.chart.setSize({ width: width(), height });
  });
  root.resize.observe(root);
  return u;
}

// One finger shows values, two fingers move and zoom. Vertical scrolling stays with the page.
function touch(u, onRange) {
  const fingers = new Map();
  let begin = null;
  const xs = () => [...fingers.values()].sort((a, b) => a - b);
  const local = (e) => e.clientX - u.over.getBoundingClientRect().left;
  u.over.addEventListener('pointerdown', (e) => {
    u.touched = false;
    if (e.pointerType !== 'touch') return;
    fingers.set(e.pointerId, local(e));
    u.touched = true;
    if (fingers.size === 1) u.setCursor({ left: local(e), top: 10 });
    if (fingers.size === 2) begin = xs().map((x) => u.posToVal(x, 'x'));
  });
  u.over.addEventListener('pointermove', (e) => {
    if (!fingers.has(e.pointerId)) return;
    fingers.set(e.pointerId, local(e));
    if (fingers.size === 1 && !begin) u.setCursor({ left: local(e), top: 10 });
    if (fingers.size === 2 && begin) {
      const [x1, x2] = xs(), scale = (begin[1] - begin[0]) / Math.max(x2 - x1, 20);
      const min = begin[0] - x1 * scale;
      u.setScale('x', { min, max: min + u.over.clientWidth * scale });
    }
  });
  for (const type of ['pointerup', 'pointercancel']) {
    u.over.addEventListener(type, (e) => {
      if (!fingers.delete(e.pointerId) || fingers.size || !begin) return;
      begin = null;
      onRange?.(u.scales.x.min, u.scales.x.max);
    });
  }
}
