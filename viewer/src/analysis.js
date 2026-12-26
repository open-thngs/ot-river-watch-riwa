// SPDX-FileCopyrightText: 2026 Mirko Häberlin
// SPDX-License-Identifier: GPL-3.0-or-later

// Calculations on the raw data. No browser access, tested in test/.

const G = 9.80665;
const R_AIR = 287.05;
const HOUR = 3600;

export const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;

/** Water level in cm above the site's reference point. NaN where a value is missing. */
export function levels(data) {
  const { t, calibrations } = data;
  const out = new Float64Array(t.length).fill(NaN);
  let c = 0;
  for (let i = 0; i < t.length; i++) {
    while (c + 1 < calibrations.length && calibrations[c + 1].from <= t[i]) c++;
    const cal = calibrations[c] ?? { offset_pa: 0, station_height_m: 0, buoy_mount_m: 0 };
    const ps = data.station_pa[i];
    const kelvin = (data.station_c[i] + data.buoy_c[i]) / 2 + 273.15;
    const drop = (data.buoy_pa[i] - ps - cal.offset_pa) * R_AIR * kelvin / (ps * G);
    out[i] = (cal.station_height_m - drop - cal.buoy_mount_m) * 100;
  }
  return out;
}

/** Centred rolling median. NaN where less than a third of the window has values. */
export function smooth(t, y, window, interval) {
  const out = new Float64Array(y.length).fill(NaN);
  const need = Math.max(1, Math.ceil(window / interval / 3));
  const sorted = [];
  const find = (v) => {
    let lo = 0, hi = sorted.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m] < v) lo = m + 1; else hi = m; }
    return lo;
  };
  let a = 0, b = 0;
  for (let i = 0; i < t.length; i++) {
    for (; b < t.length && t[b] <= t[i] + window / 2; b++) {
      if (!Number.isNaN(y[b])) sorted.splice(find(y[b]), 0, y[b]);
    }
    for (; t[a] < t[i] - window / 2; a++) {
      if (!Number.isNaN(y[a])) sorted.splice(find(y[a]), 1);
    }
    const n = sorted.length;
    if (n >= need) out[i] = (sorted[(n - 1) >> 1] + sorted[n >> 1]) / 2;
  }
  return out;
}

/** Index of the last time <= x, or -1. */
export function indexAt(t, x) {
  let lo = 0, hi = t.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (t[m] <= x) lo = m + 1; else hi = m; }
  return lo - 1;
}

/** Change in cm/h, measured over `span` seconds around each point. */
export function rates(t, y, interval, span = 3 * HOUR) {
  const out = new Float64Array(y.length).fill(NaN);
  let a = 0, b = 0;
  for (let i = 0; i < t.length; i++) {
    while (t[a] < t[i] - span / 2) a++;
    while (b + 1 < t.length && t[b + 1] <= t[i] + span / 2) b++;
    const dt = t[b] - t[a];
    if (dt >= span / 2) out[i] = (y[b] - y[a]) / dt * HOUR;
  }
  return out;
}

export function extent(y, from = 0, to = y.length) {
  let min = Infinity, max = -Infinity, iMin = -1, iMax = -1;
  for (let i = from; i < to; i++) {
    if (y[i] < min) { min = y[i]; iMin = i; }
    if (y[i] > max) { max = y[i]; iMax = i; }
  }
  return { min, max, iMin, iMax };
}

/** Rises of at least `minRise` cm. A rise ends when the level has fallen by half of it. */
export function findRises(t, y, rate, minRise) {
  const events = [];
  let low = -1, high = -1;
  const close = (ongoing) => {
    const rise = y[high] - y[low];
    let start = high;
    while (start > low && !(y[start] <= y[low] + 0.1 * rise)) start--;
    events.push({
      start: t[start], peak: t[high], rise, level: y[high], ongoing,
      maxRate: extent(rate, start, high + 1).max,
    });
  };
  for (let i = 0; i < t.length; i++) {
    if (Number.isNaN(y[i])) continue;
    if (high < 0) {
      if (low < 0 || y[i] <= y[low]) low = i;
      else if (y[i] - y[low] >= minRise) high = i;
    } else if (y[i] > y[high]) {
      high = i;
    } else if (y[high] - y[i] >= Math.max(minRise, y[high] - y[low]) / 2) {
      close(false);
      low = i;
      high = -1;
    }
  }
  if (high >= 0) close(true);
  return events;
}

export function correlation(x, y) {
  let n = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
  for (let i = 0; i < x.length; i++) {
    if (Number.isNaN(x[i]) || Number.isNaN(y[i])) continue;
    n++; sx += x[i]; sy += y[i]; sxx += x[i] ** 2; syy += y[i] ** 2; sxy += x[i] * y[i];
  }
  const vx = sxx - sx * sx / n, vy = syy - sy * sy / n, cov = sxy - sx * sy / n;
  return n < 20 || vx <= 0 || vy <= 0 ? { r: NaN, slope: NaN, n }
    : { r: cov / Math.sqrt(vx * vy), slope: cov / vx, n };
}

/** Figures that tell how far the level can be trusted between two times. */
export function quality(data, level, from, to) {
  const { t, site } = data;
  const a = indexAt(t, from - 1e-6) + 1, b = indexAt(t, to) + 1;
  const expected = Math.max(b - a, Math.round((to - from) / site.interval_s) + 1);
  const count = (y) => { let n = 0; for (let i = a; i < b; i++) n += !Number.isNaN(y[i]); return n; };

  // Unsettled: spread within the measuring window far above its usual value.
  const spread = Float64Array.from(data.buoy_sd_pa.subarray(a, b)).filter((v) => !Number.isNaN(v)).sort();
  const usual = spread.length ? spread[spread.length >> 1] : NaN;
  const limit = Math.max(3 * usual, 1);
  const unsettled = spread.length ? spread.filter((v) => v > limit).length / spread.length : NaN;

  // Temperature: compare the daily swings only, slow water level changes are removed.
  const day = 24 * HOUR;
  const swing = (y) => {
    const slow = smooth(t.subarray(a, b), y, day, site.interval_s);
    const fast = smooth(t.subarray(a, b), y, HOUR, site.interval_s);
    return fast.map((v, i) => v - slow[i]);
  };
  const dT = Float64Array.from({ length: b - a }, (_, i) => data.station_c[a + i] - data.buoy_c[a + i]);
  let temperature = { r: NaN, slope: NaN, n: 0, effect: NaN };
  if (to - from >= 2 * day) {
    const dTSwing = swing(dT);
    const found = correlation(dTSwing, swing(level.subarray(a, b)));
    const sorted = dTSwing.filter((v) => !Number.isNaN(v)).sort();
    const usualSwing = sorted[Math.floor(sorted.length * 0.95)] - sorted[Math.floor(sorted.length * 0.05)];
    temperature = { ...found, effect: Math.abs(found.slope) * usualSwing }; // cm per day
  }
  return {
    expected, station: count(data.station_pa) / expected, buoy: count(data.buoy_pa) / expected,
    unsettled, limit, temperature,
  };
}

/** Time in seconds by which b follows a, found where their changes match best. */
export function travelTime(a, b, maxLag = 72 * HOUR) {
  const step = Math.max(a.interval, b.interval);
  const from = Math.max(a.t[0], b.t[0]), to = Math.min(a.t.at(-1), b.t.at(-1));
  const n = Math.floor((to - from) / step) + 1;
  if (!(n * step > 7 * 24 * HOUR)) return { lag: NaN, r: NaN };
  const grid = (s) => Float64Array.from({ length: n }, (_, i) => {
    const x = from + i * step, k = indexAt(s.t, x);
    return k >= 0 && x - s.t[k] < 1.5 * step ? s.rate[k] : NaN;
  });
  const ra = grid(a), rb = grid(b), lags = Math.round(maxLag / step);
  let best = { lag: NaN, r: -1 };
  for (let k = -lags; k <= lags; k++) {
    const { r } = k >= 0 ? correlation(ra.subarray(0, n - k), rb.subarray(k))
      : correlation(ra.subarray(-k), rb.subarray(0, n + k));
    if (r > best.r) best = { lag: k * step, r };
  }
  return best;
}

/** Distance as the crow flies in km. */
export function distanceKm(a, b) {
  const rad = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lon - a.lon) * rad / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

// Used where a file does not state its own values.
export const ASSUMED = {
  tempco_pa_per_k: 0.5, // DPS368 data sheet
  calibration_c: 20,
  offset_u_pa: 1, // standard uncertainty of the pressure offset
};
const DENSITY_LIMIT = 0.01; // humidity is not measured: moist air is up to about 1 % lighter
const TEMPERATURE_LIMIT = 1; // K, sensor temperature against the air column

/**
 * Expanded uncertainty (k = 2, about 95 %) of the smoothed level in cm, after the GUM:
 * the contributions are independent, limits count as rectangular distributions.
 * Wind and wave effects that shift the mean are NOT included.
 */
export function uncertainty(data, level, smoothed, window) {
  const { site, calibrations } = data, n = level.length;
  const used = Object.fromEntries(Object.entries(ASSUMED).map(([k, v]) => [k, Number.isFinite(site[k]) ? site[k] : v]));
  const residuals = level.map((v, i) => Math.abs(v - smoothed[i])).filter((v) => !Number.isNaN(v)).sort();
  const sigma = residuals.length ? 1.4826 * residuals[residuals.length >> 1] : NaN;
  const random = 1.253 * sigma / Math.sqrt(Math.max(1, window / site.interval_s)); // median of a window
  const total = new Float64Array(n).fill(NaN);
  const parts = { offset: [], temperature: [], density: [] };
  let c = 0;
  for (let i = 0; i < n; i++) {
    while (c + 1 < calibrations.length && calibrations[c + 1].from <= data.t[i]) c++;
    const ts = data.station_c[i], tb = data.buoy_c[i], kelvin = (ts + tb) / 2 + 273.15;
    const cm = R_AIR * kelvin / (data.station_pa[i] * G) * 100; // per Pa
    if (Number.isNaN(cm)) continue;
    const drop = Math.abs(data.buoy_pa[i] - data.station_pa[i] - (calibrations[c]?.offset_pa ?? 0)) * cm;
    const u = {
      offset: used.offset_u_pa * cm,
      temperature: used.tempco_pa_per_k * cm * Math.hypot(ts - used.calibration_c, tb - used.calibration_c) / Math.sqrt(3),
      density: drop * Math.hypot(DENSITY_LIMIT, TEMPERATURE_LIMIT / kelvin) / Math.sqrt(3),
    };
    for (const k in parts) parts[k].push(u[k]);
    total[i] = 2 * Math.hypot(random, u.offset, u.temperature, u.density);
  }
  const middle = (a) => a.sort((x, y) => x - y)[a.length >> 1] ?? NaN;
  return { total, sigma, used, parts: { random, ...Object.fromEntries(Object.entries(parts).map(([k, a]) => [k, middle(a)])) } };
}

/** Compare the smoothed level with independent readings. Differences are RiWa minus reference. */
export function compareReference(t, level, interval, readings) {
  const pairs = [];
  for (const r of readings) {
    const k = indexAt(t, r.t + interval / 2);
    if (k >= 0 && Math.abs(t[k] - r.t) <= interval && !Number.isNaN(level[k])) pairs.push({ t: r.t, level: level[k], cm: r.cm });
  }
  const d = pairs.map((p) => p.level - p.cm);
  if (d.length < 3) return { n: d.length };
  const bias = mean(d), sd = Math.sqrt(d.reduce((s, v) => s + (v - bias) ** 2, 0) / (d.length - 1));
  return { n: d.length, bias, sd, rmse: Math.sqrt(mean(d.map((v) => v * v))), low: bias - 1.96 * sd, high: bias + 1.96 * sd, pairs };
}
