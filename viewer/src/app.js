// SPDX-FileCopyrightText: 2026 Mirko Häberlin
// SPDX-License-Identifier: GPL-3.0-or-later

import L from 'leaflet';
import { distanceKm, extent, findRises, indexAt, levels, mean, quality, rates, smooth, travelTime } from './analysis.js';
import { chart, color, dateTime, day, number, withGaps } from './chart.js';
import { mergeData, parseCsv } from './csv.js';
import { DEMO_SITES, demoSite } from './demo.js';

const HOUR = 3600, DAY = 24 * HOUR;
const COLORS = ['--s1', '--s2', '--s3', '--s4', '--s5', '--s6', '--s7', '--s8'];
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

const state = { sites: [], current: null, tab: 'level', from: 0, to: 0, days: 30, window: 3, minRise: 20, hidden: new Set(), demo: true };

// ---- saved per site in this browser

const KEY = 'riwa-viewer-1';
let saved = { sites: {} };
try { saved = { sites: {}, ...JSON.parse(localStorage.getItem(KEY)) }; } catch { /* storage not available */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* not kept */ } };
const prefs = (site) => (saved.sites[site.id] ??= { marks: [], zero: null, depth: 0 });

// ---- data

function analyse(site) {
  const { data } = site;
  site.interval = data.site.interval_s;
  site.t = data.t;
  site.absolute = levels(data);
  site.smoothed = smooth(site.t, site.absolute, state.window * HOUR, site.interval);
  site.rate = rates(site.t, site.smoothed, site.interval);
  site.low = extent(site.smoothed);
  const p = prefs(site);
  site.zero = p.zero ?? (site.low.iMin < 0 ? 0 : site.low.min);
  site.raw = site.absolute.map((v) => v - site.zero);
  site.level = site.smoothed.map((v) => v - site.zero);
  site.last = site.level.length - 1;
  while (site.last > 0 && Number.isNaN(site.level[site.last])) site.last--;
  const { r, effect } = quality(site.data, site.absolute, site.t.at(-1) - 14 * DAY, site.t.at(-1)).temperature;
  site.drifting = isDrift(r, effect);
}

// A daily swing that follows the temperature by 10 cm or more is not trusted.
const isDrift = (r, effect) => effect >= 10 && Math.abs(r) >= 0.5;

function setSites(dataSets) {
  state.sites = dataSets.map((data, i) => ({ id: data.site.site_id, name: data.site.site_name, data, color: COLORS[i % COLORS.length] }));
  state.sites.forEach(analyse);
  state.current = state.sites[0];
  state.hidden.clear();
  $('site').replaceChildren(...state.sites.map((s) => el('option', { value: s.id, textContent: [s.name, s.data.site.water].filter(Boolean).join(', ') })));
  $('demo').hidden = !state.demo;
  travelCache = null;
  map?.remove();
  map = null;
  showPeriod(state.days);
}

function loadDemo() {
  const start = Math.floor(Date.now() / 1000 / DAY) * DAY - 90 * DAY;
  setSites(DEMO_SITES.map((def) => demoSite(def, { start })));
}

async function openFiles(files) {
  const errors = [], found = new Map(state.demo ? [] : state.sites.map((s) => [s.id, s.data]));
  let added = 0;
  for (const file of files) {
    try {
      const data = parseCsv(await file.text());
      const id = data.site.site_id;
      found.set(id, found.has(id) ? mergeData(found.get(id), data) : data);
      added++;
      if (data.skipped) errors.push(`${file.name}: ${data.skipped} unlesbare Zeilen übersprungen`);
    } catch (error) {
      errors.push(`${file.name}: ${error.message}`);
    }
  }
  $('message').hidden = !errors.length;
  $('message').textContent = errors.join('. ');
  if (added) {
    state.demo = false;
    setSites([...found.values()]);
  }
}

// ---- period

const bounds = () => {
  const shown = state.tab === 'compare' ? state.sites : [state.current];
  return [Math.min(...shown.map((s) => s.t[0])), Math.max(...shown.map((s) => s.t.at(-1)))];
};

function setRange(from, to, days = null) {
  const [first, last] = bounds();
  const span = Math.max(HOUR, Math.min(to - from, last - first));
  state.from = Math.max(first, Math.min(from, last - span));
  state.to = state.from + span;
  state.days = days;
  render();
}

function showPeriod(days) {
  const [first, last] = bounds();
  setRange(days ? last - days * DAY : first, last, days);
}

const slice = (site, pad = 1) => [
  Math.max(0, indexAt(site.t, state.from) + 1 - pad), Math.min(site.t.length, indexAt(site.t, state.to) + 1 + pad)];

// ---- header

const trend = (rate) => (Number.isNaN(rate) ? ['', 'Entwicklung unbekannt'] : rate > 1 ? ['▲', `steigt um ${number(rate, 1)} cm pro Stunde`]
  : rate < -1 ? ['▼', `fällt um ${number(-rate, 1)} cm pro Stunde`] : ['●', 'gleichbleibend']);

function drawHeader() {
  const s = state.current, now = s.level[s.last], [icon, text] = trend(s.rate[s.last]);
  $('site').value = s.id;
  $('now').textContent = number(now);
  $('now-text').textContent = `${icon} ${text}`;
  const datum = s.data.site.datum_m;
  $('now-time').textContent = dateTime(s.t[s.last]);
  $('now-datum').textContent = Number.isFinite(datum) ? `${number(datum + s.smoothed[s.last] / 100, 2)} m über Meer` : '';
  $('drift').hidden = !s.drifting;

  // Staff gauge, one block per 10 cm. The water stands at the current level.
  const svg = $('gauge'), w = svg.clientWidth || 86, h = svg.clientHeight || 230;
  const { min, max } = extent(s.level);
  const step = Math.max(10, Math.ceil((max - Math.min(0, min)) / 12 / 10) * 10);
  const bottom = Math.floor(Math.min(0, min) / step) * step, top = Math.ceil((max * 1.1) / step) * step || step;
  const y = (cm) => 8 + (h - 8) * (1 - (cm - bottom) / (top - bottom));
  const board = w * 0.5, size = y(0) - y(step);
  let out = `<rect x="0" y="0" width="${board}" height="${h}" fill="#fff"/>`;
  for (let cm = bottom, i = 0; cm < top; cm += step, i++) {
    const yy = y(cm + step);
    out += `<path d="M${i % 2 ? board / 2 : 0} ${yy}h${board / 2}v${size}h-${board / 2}z" fill="#10222b"/>`;
    if (i % 2 === 0) out += `<text x="${board + 6}" y="${Math.min(y(cm) + 4, h - 5)}" fill="#fff" font-size="13">${cm}</text>`;
  }
  if (Number.isFinite(now)) {
    out += `<rect x="0" y="${y(now)}" width="${w}" height="${h - y(now)}" fill="#3aa7c9" opacity=".62"/>`
      + `<rect x="0" y="${y(now) - 1.5}" width="${w}" height="3" fill="#ffd23f"/>`;
  }
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.innerHTML = out; // numbers only
}

// ---- tables

function fillTable(table, heads, rows, empty) {
  const cells = (tag, values) => values.map((v, i) => {
    const cell = el(tag, { className: heads[i].startsWith('>') ? 'n' : '' });
    cell.append(v);
    return cell;
  });
  table.replaceChildren(
    el('thead', {}, el('tr', {}, ...cells('th', heads.map((h) => h.replace('>', ''))))),
    el('tbody', {}, ...(rows.length ? rows.map((r) => el('tr', {}, ...cells('td', r)))
      : [el('tr', {}, el('td', { colSpan: heads.length, className: 'empty', textContent: empty }))])));
}

const duration = (seconds) => {
  const minutes = Math.round(Math.abs(seconds) / 600) * 10;
  return minutes >= 48 * 60 ? `${number(minutes / 1440, 1)} Tage` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
};

// ---- level

function drawLevel() {
  const s = state.current, p = prefs(s), [a, b] = slice(s);
  const lines = () => p.marks.map((m) => ({ cm: m.cm, name: m.name }));
  const u = chart($('chart-level'), [
    { label: 'Einzelwert', color: '--raw', width: 1 }, { label: 'geglättet', color: s === state.current ? '--s1' : s.color },
  ], withGaps(s.t, [s.raw, s.level], s.interval, a, b), { unit: 'cm', digits: 0, height: innerWidth < 760 ? 280 : 360, lines, onRange: setRange, zeroBased: true });
  u.setScale('x', { min: state.from, max: state.to });

  const [i, j] = slice(s, 0), e = extent(s.level, i, j), values = s.level.subarray(i, j).filter((v) => !Number.isNaN(v));
  const fastest = extent(s.rate, i, j);
  const tile = (name, value, note) => el('div', {}, el('dt', { textContent: name }), el('dd', { textContent: value }, el('small', { textContent: note })));
  $('tiles').replaceChildren(
    tile('Höchster Stand', `${number(e.max)} cm`.replace('–∞', '–'), e.iMax < 0 ? '' : dateTime(s.t[e.iMax])),
    tile('Niedrigster Stand', `${number(e.min)} cm`, e.iMin < 0 ? '' : dateTime(s.t[e.iMin])),
    tile('Mittelwert', values.length ? `${number(mean(values))} cm` : '–', 'im Zeitraum'),
    tile('Stärkster Anstieg', `${number(fastest.max, 1)} cm/h`, fastest.iMax < 0 ? '' : dateTime(s.t[fastest.iMax])));

  const rises = findRises(s.t, s.level, s.rate, state.minRise).filter((r) => r.peak >= state.from && r.start <= state.to).reverse();
  fillTable($('rises'), ['Beginn', '>Anstieg', '>Höchster Stand', '>Dauer', '>Schnellster', ''], rises.map((r) => [
    dateTime(r.start), `${number(r.rise)} cm`, `${number(r.level)} cm`, r.ongoing ? 'läuft noch' : duration(r.peak - r.start), `${number(r.maxRate, 1)} cm/h`,
    el('button', { type: 'button', textContent: 'Ansehen', onclick: () => { setRange(r.start - DAY, r.peak + 2 * DAY); $('chart-level').scrollIntoView({ block: 'center' }); } }),
  ]), `Kein Anstieg ab ${number(state.minRise)} cm im Zeitraum.`);

  $('marks').replaceChildren(...p.marks.map((m, k) => {
    let hours = 0;
    for (let n = i; n < j; n++) hours += (s.level[n] >= m.cm) * s.interval / HOUR;
    return el('li', {}, el('span', { textContent: `${m.name}: ${number(m.cm)} cm, im Zeitraum ${hours ? `${duration(hours * HOUR)} erreicht` : 'nicht erreicht'}` }),
      el('button', { type: 'button', textContent: 'Löschen', onclick: () => { p.marks.splice(k, 1); save(); render(); } }));
  }));
  $('zero').value = p.depth;
  $('zero-reset').hidden = p.zero === null;

  const days = new Map();
  for (let n = i; n < j; n++) {
    if (Number.isNaN(s.level[n])) continue;
    const key = new Date(s.t[n] * 1000).toDateString();
    if (!days.has(key)) days.set(key, { t: s.t[n], v: [] });
    days.get(key).v.push(s.level[n]);
  }
  const list = [...days.values()].reverse();
  fillTable($('days'), ['Tag', '>Niedrigster', '>Mittel', '>Höchster'], list.slice(0, 31).map((d) => [
    day(d.t), `${number(Math.min(...d.v))} cm`, `${number(mean(d.v))} cm`, `${number(Math.max(...d.v))} cm`]), 'Keine Werte im Zeitraum.');
  if (list.length > 31) $('days').append(el('tfoot', {}, el('tr', {}, el('td', { colSpan: 4, className: 'empty', textContent: `Die letzten 31 von ${list.length} Tagen.` }))));
}

// ---- comparison

let travelCache = null;

function drawCompare() {
  $('picks').replaceChildren(...state.sites.map((s) => {
    const box = el('input', { type: 'checkbox', checked: !state.hidden.has(s.id), onchange: () => { state.hidden[box.checked ? 'delete' : 'add'](s.id); render(); } });
    const key = el('i');
    key.style.setProperty('--c', `var(${s.color})`);
    return el('label', {}, box, key, s.name);
  }));
  const shown = state.sites.filter((s) => !state.hidden.has(s.id));
  // All sites on one time grid; the grid is as fine as the finest interval.
  const step = Math.max(Math.min(...state.sites.map((s) => s.interval)), (state.to - state.from) / 3000);
  const n = Math.floor((state.to - state.from) / step) + 1;
  const x = Array.from({ length: n }, (_, i) => state.from + i * step);
  const ys = shown.map((s) => x.map((t) => {
    const k = indexAt(s.t, t);
    return k < 0 || t - s.t[k] > 1.5 * s.interval || Number.isNaN(s.level[k]) ? null : s.level[k];
  }));
  chart($('chart-compare'), shown.map((s) => ({ label: s.name, color: s.color })), [x, ...ys],
    { unit: 'cm', height: innerWidth < 760 ? 300 : 380, onRange: setRange, zeroBased: true });

  travelCache ??= travelRows();
  fillTable($('travel'), ['Strecke', '>Laufzeit', '>Entfernung', '>Tempo', 'Übereinstimmung'], travelCache,
    'Dafür braucht es mindestens zwei Messstellen am selben Fluss mit Position und einer gemeinsamen Woche.');
}

function travelRows() {
  const rows = [], waters = new Map();
  for (const s of state.sites) {
    if (s.data.site.water_type !== 'river' || !s.data.site.water) continue;
    waters.set(s.data.site.water, [...(waters.get(s.data.site.water) ?? []), s]);
  }
  for (const sites of waters.values()) {
    sites.sort((a, b) => (b.data.site.river_km || 0) - (a.data.site.river_km || 0)); // river km count from the mouth
    for (let i = 1; i < sites.length; i++) {
      const a = sites[i - 1], b = sites[i], { lag, r } = travelTime(a, b);
      const byRiver = a.data.site.river_km - b.data.site.river_km;
      const km = Number.isFinite(byRiver) ? byRiver : distanceKm(a.data.site, b.data.site);
      const clear = r >= 0.6;
      rows.push([`${a.name} → ${b.name}`, clear ? `${lag < 0 ? '−' : ''}${duration(lag)}` : 'nicht erkennbar',
        Number.isFinite(km) ? `${number(km, 1)} km${Number.isFinite(byRiver) ? '' : ' Luftlinie'}` : '–',
        clear && lag > 0 && km > 0 ? `${number(km / (lag / HOUR), 1)} km/h` : '–',
        r >= 0.8 ? 'hoch' : clear ? 'mittel' : 'gering']);
    }
  }
  return rows;
}

// ---- quality

function drawQuality() {
  const s = state.current, d = s.data, q = quality(d, s.raw, state.from, state.to), [a, b] = slice(s);
  const percent = (v) => `${number(v * 100, v > 0.99 && v < 1 ? 1 : 0)} %`;
  const items = [];
  const add = (ok, text, note) => items.push(el('li', { className: ok ? '' : 'bad' }, text, el('small', { textContent: note })));
  add(q.station >= 0.98, `Station: ${percent(q.station)} der Messungen vorhanden`, `${number(Math.round(q.station * q.expected))} von ${number(q.expected)}`);
  add(q.buoy >= 0.95, `Boje: ${percent(q.buoy)} der Messungen vorhanden`, 'Fehlende Werte deuten auf Funkprobleme oder einen leeren Akku hin.');
  if (Number.isFinite(q.unsettled)) {
    add(q.unsettled < 0.2, `Unruhig: ${percent(q.unsettled)} der Messungen`, `Wind oder Wellen, Schwankung über ${number(q.limit, 1)} Pa.`);
  }
  const { r, effect } = q.temperature;
  if (Number.isFinite(effect)) {
    const suspicious = isDrift(r, effect);
    add(!suspicious, suspicious ? `Der Pegel schwankt täglich um etwa ${number(effect)} cm mit der Temperatur` : 'Kein deutlicher Temperatureinfluss',
      suspicious ? 'Das ist wahrscheinlich Sensordrift. Ausnahme: Gewässer, die wirklich täglich schwanken, etwa durch Schneeschmelze.'
        : `Rechnerisch höchstens etwa ${number(Math.max(1, effect))} cm pro Tag.`);
  } else {
    add(true, 'Temperatureinfluss nicht geprüft', 'Dafür muss der Zeitraum mindestens zwei Tage lang sein.');
  }
  items.forEach((li) => { li.dataset.icon = li.className ? '!' : '✓'; });
  $('verdict').replaceChildren(...items);

  const draw = (id, series, columns, options) => {
    const u = chart($(id), series, withGaps(s.t, columns, s.interval, a, b), { height: 210, onRange: setRange, ...options });
    u.setScale('x', { min: state.from, max: state.to });
  };
  const pair = [{ label: 'Station', color: '--s2' }, { label: 'Boje', color: '--s1' }];
  draw('chart-pressure', pair, [d.station_pa.map((v) => v / 100), d.buoy_pa.map((v) => v / 100)], { unit: 'hPa', digits: 2 });
  draw('chart-temperature', pair, [d.station_c, d.buoy_c], { unit: '°C', digits: 1 });
  draw('chart-spread', [{ label: 'Schwankung', color: '--s1', width: 1.5 }], [d.buoy_sd_pa], { unit: 'Pa', digits: 1, zeroBased: true });
  for (const id of ['chart-pressure', 'chart-temperature']) {
    $(id).append(el('p', { className: 'legend' }, ...pair.map((p) => {
      const key = el('i');
      key.style.setProperty('--c', `var(${p.color})`);
      return el('span', {}, key, p.label);
    })));
  }
}

// ---- map

let map = null;

function drawMap() {
  const placed = state.sites.filter((s) => Number.isFinite(s.data.site.lat) && Number.isFinite(s.data.site.lon));
  const text = (s) => `${number(s.level[s.last])} cm ${trend(s.rate[s.last])[0]}`;
  if (!map) {
    map = L.map('leaflet', { attributionControl: true, zoomSnap: 0.25 });
    map.attributionControl.setPrefix('Leaflet');
    L.control.scale({ imperial: false }).addTo(map);
    const middle = mean(placed.map((s) => s.data.site.lat));
    placed.forEach((s) => {
      const above = s.data.site.lat >= middle;
      const label = el('span', {}, s.name, el('br'), text(s));
      L.circleMarker([s.data.site.lat, s.data.site.lon], { radius: 10, weight: 3, color: color('--bg'), fillColor: color('--s1'), fillOpacity: 1 })
        .addTo(map).on('click', () => select(s))
        .bindTooltip(label, { permanent: true, direction: above ? 'top' : 'bottom', offset: [0, above ? -10 : 10], className: 'place' });
    });
    if (placed.length) map.fitBounds(L.latLngBounds(placed.map((s) => [s.data.site.lat, s.data.site.lon])).pad(0.35), { maxZoom: 15 });
    else map.setView([48, 11], 5);
    $('tiles-on').hidden = false;
    $('tiles-hint').textContent = 'Lädt Bilder von OpenStreetMap. Dabei erfährt der Dienst den angezeigten Ausschnitt.';
  }
  map.invalidateSize();
  $('places').replaceChildren(...state.sites.map((s) => el('li', {}, el('button', { type: 'button', onclick: () => select(s) },
    el('span', {}, s.name, el('small', { textContent: [s.data.site.water, placed.includes(s) ? '' : 'ohne Position'].filter(Boolean).join(', ') })), el('strong', { textContent: text(s) })))));
}

function loadTiles() {
  let failed = false;
  $('tiles-on').hidden = true;
  $('tiles-hint').textContent = 'Kartenbild wird geladen.';
  const layer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap-Mitwirkende' });
  layer.on('tileload', () => { $('tiles-hint').textContent = ''; });
  layer.on('tileerror', () => {
    if (failed) return;
    failed = true;
    layer.remove();
    $('tiles-on').hidden = false;
    $('tiles-hint').textContent = 'Das Kartenbild ist hier nicht verfügbar. Die Positionen stimmen trotzdem.';
  });
  layer.addTo(map);
}

function select(site) {
  state.current = site;
  showTab('level');
  scrollTo(0, 0);
}

// ---- page

function render() {
  drawHeader();
  for (const b of document.querySelectorAll('[data-days]')) b.setAttribute('aria-pressed', String(Number(b.dataset.days) === state.days));
  $('range').textContent = `${dateTime(state.from)} bis ${dateTime(state.to)}`;
  $('period').hidden = state.tab === 'map';
  ({ level: drawLevel, compare: drawCompare, quality: drawQuality, map: drawMap })[state.tab]();
}

function showTab(tab) {
  state.tab = tab;
  for (const b of document.querySelectorAll('[data-tab]')) {
    b.setAttribute('aria-selected', String(b.dataset.tab === tab));
    $(b.dataset.tab).hidden = b.dataset.tab !== tab;
  }
  setRange(state.from, state.to, state.days);
}

function reanalyse() {
  state.sites.forEach(analyse);
  travelCache = null;
  map?.remove();
  map = null;
  render();
}

document.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
document.querySelectorAll('[data-days]').forEach((b) => b.addEventListener('click', () => showPeriod(Number(b.dataset.days))));
document.querySelectorAll('[data-move]').forEach((b) => b.addEventListener('click', () => {
  const span = (state.to - state.from) * Number(b.dataset.move);
  setRange(state.from + span, state.to + span, state.days);
}));
$('site').addEventListener('change', (e) => { state.current = state.sites.find((s) => s.id === e.target.value); setRange(state.from, state.to, state.days); });
$('file').addEventListener('change', (e) => { openFiles([...e.target.files]); e.target.value = ''; });
$('window').addEventListener('change', (e) => { state.window = Number(e.target.value); reanalyse(); });
$('min-rise').addEventListener('change', (e) => { if (e.target.valueAsNumber > 0) { state.minRise = e.target.valueAsNumber; render(); } });
$('zero').addEventListener('change', (e) => {
  const depth = e.target.valueAsNumber, s = state.current;
  if (!Number.isFinite(depth) || s.low.iMin < 0) return;
  Object.assign(prefs(s), { depth, zero: s.low.min - depth });
  save();
  reanalyse();
});
$('zero-reset').addEventListener('click', () => { Object.assign(prefs(state.current), { depth: 0, zero: null }); save(); reanalyse(); });
$('mark-form').addEventListener('submit', (e) => {
  e.preventDefault();
  prefs(state.current).marks.push({ name: $('mark-name').value.trim(), cm: $('mark-cm').valueAsNumber });
  save();
  e.target.reset();
  render();
});
$('tiles-on').addEventListener('click', loadTiles);
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); openFiles([...e.dataTransfer.files]); });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', render);
new MutationObserver(render).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

loadDemo();
showTab('level');
