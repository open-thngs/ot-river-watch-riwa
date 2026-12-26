// SPDX-FileCopyrightText: 2026 Mirko Häberlin
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict';
import test from 'node:test';
import { compareReference, distanceKm, extent, findRises, indexAt, levels, quality, rates, smooth, travelTime, uncertainty } from '../src/analysis.js';
import { mergeData, parseCsv, parseReference, toCsv } from '../src/csv.js';
import { DEMO_SITES, demoReference, demoSite } from '../src/demo.js';

const HOUR = 3600, DAY = 24 * HOUR;
const start = Date.UTC(2026, 8, 1) / 1000;
const sites = DEMO_SITES.map((def) => {
  const data = demoSite(def, { start });
  const level = levels(data);
  const smoothed = smooth(data.t, level, 3 * HOUR, 600);
  return { data, level, smoothed, t: data.t, interval: 600, rate: rates(data.t, smoothed, 600) };
});

function errorCm(site, percentile = 0.95) {
  const e = Array.from(site.smoothed, (v, i) => Math.abs(v - site.data.truth[i]))
    .filter((v) => !Number.isNaN(v)).sort((a, b) => a - b);
  return e[Math.floor(e.length * percentile)];
}

test('level follows the known truth at the river sites', () => {
  for (const s of sites.slice(0, 3)) assert.ok(errorCm(s) < 6, `${s.data.site.site_id}: ${errorCm(s)}`);
});

test('exact level from exact pressures', () => {
  const data = parseCsv(`# calibration: 2026-01-01T00:00:00Z,2,3,0.1
time_utc,station_pa,station_c,station_sd_pa,buoy_pa,buoy_c,buoy_sd_pa
2026-01-01T00:00:00Z,100000,15,0,${100000 + 2 + 2.4 * 100000 * 9.80665 / (287.05 * 288.15)},15,0
2026-01-01T00:10:00Z,100000,15,0,,,`);
  const level = levels(data);
  assert.ok(Math.abs(level[0] - 50) < 1e-6);
  assert.ok(Number.isNaN(level[1]));
});

test('a newer calibration applies from its date on', () => {
  const row = (time) => `${time},100000,15,0,100000,15,0`;
  const data = parseCsv(`# calibration: 2026-01-02T00:00:00Z,0,2,0
# calibration: 2026-01-01T00:00:00Z,0,1,0
time_utc,station_pa,station_c,station_sd_pa,buoy_pa,buoy_c,buoy_sd_pa
${row('2026-01-01T12:00:00Z')}
${row('2026-01-02T00:00:00Z')}`);
  assert.deepEqual([...levels(data)], [100, 200]);
});

test('CSV survives a round trip and merging overlapping files', () => {
  const { data } = sites[0];
  const back = parseCsv(toCsv(data));
  assert.equal(back.t.length, data.t.length);
  assert.equal(back.site.lat, data.site.lat);
  const a = levels(back), b = levels(data);
  assert.ok(a.every((v, i) => Number.isNaN(v) === Number.isNaN(b[i]) && !(Math.abs(v - b[i]) > 0.2)));
  assert.equal(mergeData(back, back).t.length, back.t.length);
  assert.equal(mergeData(back, back).calibrations.length, 1);
});

test('foreign or empty files give a readable error', () => {
  assert.throws(() => parseCsv('a,b\n1,2'), /es fehlt: time_utc/);
  assert.throws(() => parseCsv(''), /keine Messwerte/);
});

test('smoothing: median ignores outliers, gaps stay empty', () => {
  const t = Float64Array.from({ length: 20 }, (_, i) => i * 600);
  const y = new Float64Array(20).fill(5);
  y[4] = 500;
  y.fill(NaN, 10, 20);
  const s = smooth(t, y, 3000, 600);
  assert.equal(s[4], 5);
  assert.ok(Number.isNaN(s[15]));
});

test('finds the simulated floods with time and height', () => {
  const s = sites[0];
  const rises = findRises(s.t, s.smoothed, s.rate, 20);
  const days = rises.map((r) => Math.round((r.start - start) / DAY));
  assert.deepEqual(days, [9, 23, 38, 41, 59, 77]);
  assert.ok(Math.abs(rises[2].rise - 95) < 10, `rise ${rises[2].rise}`);
  assert.ok(Math.abs(rises[2].peak - (start + 38.25 * DAY)) < 3 * HOUR);
});

test('a rise that has not ended is marked as ongoing', () => {
  const t = Float64Array.from({ length: 50 }, (_, i) => i * 600);
  const y = t.map((v) => v / 600);
  assert.equal(findRises(t, y, rates(t, y, 600), 20)[0].ongoing, true);
});

test('travel time between river sites', () => {
  const near = (lag, hours) => assert.ok(Math.abs(lag / HOUR - hours) < 2.5, `${lag / HOUR} h`);
  near(travelTime(sites[0], sites[1]).lag, 4.5);
  near(travelTime(sites[0], sites[2]).lag, 10.5);
  near(travelTime(sites[2], sites[0]).lag, -10.5);
});

test('quality: temperature drift is noticed only where it exists', () => {
  const q = sites.map((s) => quality(s.data, s.level, s.t[0], s.t.at(-1)));
  assert.ok(Math.abs(q[3].temperature.r) > 0.6, `lake ${q[3].temperature.r}`);
  assert.ok(Math.abs(q[3].temperature.slope) > 2.5 && Math.abs(q[3].temperature.slope) < 5.5);
  assert.ok(q[3].temperature.effect > 25, `lake ${q[3].temperature.effect} cm`);
  assert.ok(q[0].temperature.effect < 10, `river ${q[0].temperature.effect} cm`);
  assert.ok(q[0].buoy < q[0].station && q[0].station < 1);
});

test('missing rows count as missing, not only empty cells', () => {
  const { data } = sites[0];
  const cut = parseCsv(toCsv(data).split('\n').filter((_, i) => i < 20 || i % 2).join('\n'));
  const q = quality(cut, levels(cut), cut.t[0], cut.t.at(-1));
  assert.ok(Math.abs(q.station - 0.5) < 0.02);
});

test('the stated uncertainty covers the real error in about 95 % of the time', () => {
  for (const s of sites) {
    const { total } = uncertainty(s.data, s.level, s.smoothed, 3 * HOUR);
    const e = Array.from(s.smoothed, (v, i) => Math.abs(v - s.data.truth[i]) / total[i]).filter((v) => !Number.isNaN(v));
    const covered = e.filter((v) => v <= 1).length / e.length;
    assert.ok(covered > 0.93, `${s.data.site.site_id}: ${covered}`);
  }
});

test('without own values the data sheet drift is assumed', () => {
  const s = sites[0], data = { ...s.data, site: { ...s.data.site, tempco_pa_per_k: undefined } };
  const own = uncertainty(s.data, s.level, s.smoothed, 3 * HOUR), assumed = uncertainty(data, s.level, s.smoothed, 3 * HOUR);
  assert.equal(assumed.used.tempco_pa_per_k, 0.5);
  assert.ok(assumed.parts.temperature > 5 * own.parts.temperature);
});

test('reference comparison finds a known offset and scatter', () => {
  const s = sites[0], { readings } = demoReference(s.data);
  const c = compareReference(s.t, s.smoothed, 600, readings.map((r) => ({ ...r, cm: r.cm - 7 })));
  assert.ok(c.n > 80 && Math.abs(c.bias - 7) < 3 && c.sd < 4, JSON.stringify([c.n, c.bias, c.sd]));
  assert.equal(compareReference(s.t, s.smoothed, 600, [{ t: 0, cm: 1 }]).n, 0);
  const file = parseReference('# site_id: x\ntime_utc,reference_cm\n2026-01-01T00:00:00Z,5\nbad,1');
  assert.deepEqual([file.site_id, file.readings.length], ['x', 1]);
  assert.equal(parseReference('time_utc,station_pa\n'), null);
});

test('helpers', () => {
  assert.equal(indexAt([1, 2, 3], 0), -1);
  assert.equal(indexAt([1, 2, 3], 2.5), 1);
  assert.equal(extent([3, NaN, 1]).min, 1);
  assert.ok(Math.abs(distanceKm({ lat: 47, lon: 11 }, { lat: 48, lon: 11 }) - 111.2) < 0.2);
});
