// SPDX-FileCopyrightText: 2026 Mirko Häberlin
// SPDX-License-Identifier: GPL-3.0-or-later

// Reads and writes the RiWa CSV format, see README.md.

export const COLUMNS = [
  'station_pa', 'station_c', 'station_sd_pa', 'buoy_pa', 'buoy_c', 'buoy_sd_pa',
];
const NUMERIC_HEADERS = new Set(['lat', 'lon', 'river_km', 'interval_s', 'datum_m',
  'window_s', 'tempco_pa_per_k', 'calibration_c', 'offset_u_pa']);

function number(text) {
  return text === undefined || text.trim() === '' ? NaN : Number(text);
}

export function parseCsv(text) {
  const site = { site_id: '', site_name: '', water: '', water_type: '', interval_s: 600 };
  const calibrations = [];
  const rows = [];
  let columns = null;
  let skipped = 0;

  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#')) {
      const match = /^#\s*([a-z_]+)\s*:\s*(.*)$/.exec(line);
      if (!match) continue;
      const [, key, value] = match;
      if (key === 'calibration') {
        const [from, offset, height, mount] = value.split(',');
        const c = {
          from: Date.parse(from) / 1000,
          offset_pa: number(offset),
          station_height_m: number(height),
          buoy_mount_m: number(mount),
        };
        if (Object.values(c).every(Number.isFinite)) calibrations.push(c);
      } else {
        site[key] = NUMERIC_HEADERS.has(key) ? number(value) : value;
      }
      continue;
    }
    const cells = line.split(',');
    if (!columns) {
      columns = cells.map((c) => c.trim());
      const missing = ['time_utc', ...COLUMNS].filter((c) => !columns.includes(c));
      if (missing.length) throw new Error(`Keine RiWa-Datei, es fehlt: ${missing.join(', ')}`);
      continue;
    }
    const t = Date.parse(cells[columns.indexOf('time_utc')]) / 1000;
    const values = COLUMNS.map((c) => number(cells[columns.indexOf(c)]));
    if (!Number.isFinite(t) || values.some((v) => v === Infinity || v === -Infinity)) {
      skipped++;
      continue;
    }
    rows.push([t, ...values]);
  }
  if (!rows.length) throw new Error('Die Datei enthält keine Messwerte');
  if (!(site.interval_s > 0)) site.interval_s = 600;
  if (!site.site_id) site.site_id = site.site_name || 'unbenannt';
  if (!site.site_name) site.site_name = site.site_id;
  return fromRows(site, calibrations, rows, skipped);
}

function fromRows(site, calibrations, rows, skipped = 0) {
  rows.sort((a, b) => a[0] - b[0]);
  const unique = rows.filter((r, i) => i === rows.length - 1 || r[0] !== rows[i + 1][0]);
  const data = { site, calibrations, skipped, t: Float64Array.from(unique, (r) => r[0]) };
  COLUMNS.forEach((c, i) => { data[c] = Float64Array.from(unique, (r) => r[i + 1]); });
  data.calibrations.sort((a, b) => a.from - b.from);
  return data;
}

/** Independent readings of the same site: time_utc,reference_cm. Null for other files. */
export function parseReference(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const head = lines.find((l) => !l.startsWith('#'))?.split(',').map((c) => c.trim()) ?? [];
  const time = head.indexOf('time_utc'), value = head.indexOf('reference_cm');
  if (time < 0 || value < 0) return null;
  const site = lines.map((l) => /^#\s*site_id\s*:\s*(.*)$/.exec(l)?.[1]).find(Boolean) ?? '';
  const readings = lines.filter((l) => !l.startsWith('#')).slice(1).map((l) => l.split(','))
    .map((c) => ({ t: Date.parse(c[time]) / 1000, cm: number(c[value]) }))
    .filter((r) => Number.isFinite(r.t) && Number.isFinite(r.cm)).sort((a, b) => a.t - b.t);
  return { site_id: site, readings };
}

/** Combine two files of the same site. For equal times the second file wins. */
export function mergeData(a, b) {
  const rows = [a, b].flatMap((d) =>
    Array.from(d.t, (t, i) => [t, ...COLUMNS.map((c) => d[c][i])]));
  const calibrations = new Map([...a.calibrations, ...b.calibrations].map((c) => [c.from, c]));
  return fromRows({ ...a.site, ...b.site }, [...calibrations.values()], rows, a.skipped + b.skipped);
}

export function toCsv(data) {
  const lines = ['# riwa-csv 1'];
  for (const [key, value] of Object.entries(data.site)) {
    if (value !== '' && value !== undefined && !Number.isNaN(value)) lines.push(`# ${key}: ${value}`);
  }
  for (const c of data.calibrations) {
    lines.push(`# calibration: ${iso(c.from)},${c.offset_pa},${c.station_height_m},${c.buoy_mount_m}`);
  }
  lines.push(['time_utc', ...COLUMNS].join(','));
  const digits = [2, 2, 2, 2, 2, 2];
  for (let i = 0; i < data.t.length; i++) {
    lines.push([iso(data.t[i]), ...COLUMNS.map((c, k) =>
      Number.isNaN(data[c][i]) ? '' : data[c][i].toFixed(digits[k]))].join(','));
  }
  return lines.join('\n') + '\n';
}

export function iso(seconds) {
  return new Date(seconds * 1000).toISOString().replace('.000Z', 'Z');
}
