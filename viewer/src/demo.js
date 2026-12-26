// SPDX-FileCopyrightText: 2026 Mirko Häberlin
// SPDX-License-Identifier: GPL-3.0-or-later

// Artificial measurements with a known water level, for the demo and the tests.

const HOUR = 3600, DAY = 24 * HOUR;
const G = 9.80665, R_AIR = 287.05;

function random(seed) { // mulberry32
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
const gauss = (rnd) => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());

// Rain events: day, rise in cm at the first river site.
const FLOODS = [[9, 45], [23, 28], [38, 95], [41, 40], [59, 60], [77, 35]];

function riverLevel(t, { delay, scale, stretch }) {
  let level = 32 - 10 * Math.sin(2 * Math.PI * (t / DAY - 10) / 160);
  for (const [day, rise] of FLOODS) {
    const x = (t - day * DAY - delay) / (6 * HOUR * stretch);
    if (x > 0) level += rise * scale * (x < 1 ? Math.sin(x * Math.PI / 2) ** 2 : Math.exp(-(x - 1) / 7));
  }
  return level;
}

function lakeLevel(t) {
  let level = 55 - 0.12 * t / DAY;
  for (const [day, rise] of FLOODS) {
    const x = (t - day * DAY) / DAY;
    if (x > 0) level += rise * 0.35 * (1 - Math.exp(-x / 1.5)) * Math.exp(-x / 25);
  }
  return level;
}

export const DEMO_SITES = [
  { id: 'demo-oben', name: 'Obere Brücke', water: 'Demofluss', type: 'river', lat: 47.3890, lon: 11.7710,
    km: 24.0, height: 3.2, datum: 531.2, drift: 0.05, delay: 0, scale: 1, stretch: 1 },
  { id: 'demo-mitte', name: 'Mühlwehr', water: 'Demofluss', type: 'river', lat: 47.4310, lon: 11.8620,
    km: 14.5, height: 2.6, datum: 519.8, drift: 0.05, delay: 4 * HOUR, scale: 0.85, stretch: 1.2 },
  { id: 'demo-unten', name: 'Auwald', water: 'Demofluss', type: 'river', lat: 47.4790, lon: 11.9560,
    km: 3.0, height: 2.9, datum: 508.1, drift: 0.05, delay: 9.5 * HOUR, scale: 0.7, stretch: 1.5 },
  { id: 'demo-see', name: 'Bootssteg', water: 'Demosee', type: 'lake', lat: 47.4550, lon: 11.7050,
    km: NaN, height: 1.8, datum: NaN, drift: 0.5, delay: 0, scale: 0, stretch: 1 },
];

/** Returns the data as from a CSV file, plus `truth`: the real level in cm. */
export function demoSite(def, { start, days = 90, interval = 600, seed = 1 } = {}) {
  const n = Math.round(days * DAY / interval);
  const rnd = random(seed * 7919 + def.id.length * 104729 + def.lat * 1000);
  const data = {
    site: {
      site_id: def.id, site_name: def.name, water: def.water, water_type: def.type,
      lat: def.lat, lon: def.lon, river_km: def.km, datum_m: def.datum, interval_s: interval,
      station_id: 'demo-station', buoy_id: 'demo-boje', firmware: 'demo', window_s: 2,
      tempco_pa_per_k: def.drift, calibration_c: 15, offset_u_pa: 0.1,
    },
    calibrations: [{ from: start, offset_pa: 3.1, station_height_m: def.height, buoy_mount_m: 0.1 }],
    skipped: 0,
    t: new Float64Array(n),
    truth: new Float64Array(n),
  };
  for (const c of ['station_pa', 'station_c', 'station_sd_pa', 'buoy_pa', 'buoy_c', 'buoy_sd_pa']) {
    data[c] = new Float64Array(n).fill(NaN);
  }
  let wind = 2, weather = 0, clouds = 0;
  const stationGap = [[52.3, 52.9]], buoyGap = [[17.1, 17.6], [66.2, 67.8]];
  const inside = (gaps, day) => gaps.some(([a, b]) => day >= a && day < b);

  for (let i = 0; i < n; i++) {
    const s = i * interval, day = s / DAY;
    const sun = Math.sin(2 * Math.PI * (day - 0.375)); // warmest in the afternoon
    wind = Math.max(0, wind + 0.05 * (2.5 + 1.5 * sun - wind) + 0.35 * gauss(rnd));
    weather = 0.9995 * weather + 12 * gauss(rnd);
    clouds = 0.998 * clouds + 0.09 * gauss(rnd);
    data.t[i] = start + s;
    const level = def.type === 'lake' ? lakeLevel(s) : riverLevel(s, def);
    data.truth[i] = level;
    if (inside(stationGap, day)) continue;

    const air = 11 + 7 * sun + 1.5 * clouds, water = 9 + 0.6 * sun + 0.4 * clouds;
    const pressure = 95500 + weather;
    const kelvin = (air + water) / 2 + 273.15;
    const drop = def.height - 0.1 - level / 100;
    const gust = 0.5 * 1.2 * wind ** 2;
    const measured = pressure + def.drift * (air - 15) + 0.1 * gauss(rnd);
    data.station_pa[i] = measured;
    data.station_c[i] = air + 0.02 * gauss(rnd);
    data.station_sd_pa[i] = Math.abs(0.25 + 0.03 * gust * rnd());
    if (inside(buoyGap, day) || rnd() < 0.01) continue;
    data.buoy_pa[i] = pressure + drop * pressure * G / (R_AIR * kelvin) + 3.1
      + 0.1 * gauss(rnd) + 0.02 * gust * gauss(rnd);
    data.buoy_c[i] = water + 0.02 * gauss(rnd);
    data.buoy_sd_pa[i] = Math.abs(0.3 + 0.12 * gust * rnd());
  }
  return data;
}

/** Artificial manual readings: one a day, with 1 cm reading error. */
export function demoReference(data, seed = 5) {
  const rnd = random(seed), readings = [];
  for (let i = 72; i < data.t.length; i += 144) readings.push({ t: data.t[i], cm: Math.round(data.truth[i] + gauss(rnd)) });
  return { site_id: data.site.site_id, readings };
}
