<!--
SPDX-FileCopyrightText: 2026 Mirko Häberlin
SPDX-License-Identifier: GPL-3.0-or-later
-->

# RiWa Pegelansicht

Shows and checks RiWa measurements from CSV files. The result is one HTML file
that runs offline on phone and PC. Files stay on the device; only the optional
map picture is loaded from OpenStreetMap, after a tap.

```sh
cd viewer
npm ci
npm test
npm run build      # dist/riwa-viewer.html
npm run demo-csv   # artificial sample files in dist/csv
```

- **Pegel:** level above the lowest measured level, rises, own thresholds, daily values
- **Vergleich:** several sites in one chart, travel time of a flood wave down a river
- **Qualität:** missing values, wind and waves, influence of the temperature
- **Karte:** position and last level of each site
- **Methode:** formula, parameters, uncertainty budget and SHA-256 of the files

## Scientific use

- Raw values are never changed, removed or filled in. Unsettled readings are only flagged.
- Times are UTC unless local time is selected.
- The band is the expanded uncertainty (k = 2) after the GUM: scatter, pressure
  offset, temperature drift and air density. Pressure errors from **wind and
  waves are not included**; only reference readings can show them.
- Without own values in the file the data sheet drift of 0.5 Pa/K is assumed.
  This gives a very wide band. Measure the drift of each pair of boards and
  write it to the header.
- For work over longer times use the fixed zero of the site. The lowest level
  can move when new data arrives.
- "Auswertung speichern" writes the result with all settings and file hashes.
- For comparison: WMO-No. 1044 (section 4.2.3) asks for 3 mm or 0.2 % of the
  effective stage. The air pressure method does not reach that.

Thresholds and the zero point are kept per site in the browser.

## CSV format (draft)

The firmware does not write this file yet. One file holds one site; several
files of the same `site_id` are merged.

```
# riwa-csv 1
# site_id: innbruecke-1
# site_name: Innbrücke
# water: Inn
# water_type: river
# lat: 47.26800
# lon: 11.39300
# river_km: 292.4
# datum_m: 565.20
# interval_s: 600
# calibration: 2026-09-01T00:00:00Z,3.10,3.20,0.10
time_utc,station_pa,station_c,station_sd_pa,buoy_pa,buoy_c,buoy_sd_pa
2026-09-01T00:00:00Z,95508.93,5.14,0.27,95541.10,9.32,0.31
```

| Header | Meaning |
|---|---|
| `water_type` | `river` or `lake`; travel times are calculated for rivers only |
| `river_km` | optional, counted from the mouth; gives order and distance of the sites |
| `datum_m` | optional, surveyed height above sea level of level 0 |
| `station_id`, `buoy_id`, `firmware` | devices and version that measured |
| `window_s` | length of the measuring window |
| `tempco_pa_per_k`, `calibration_c` | measured drift per sensor (limit) and temperature of the calibration |
| `offset_u_pa` | standard uncertainty of the pressure offset |
| `calibration` | valid from, pressure offset in Pa, height of the station above level 0 in m, height of the buoy sensor above the water in m; repeat the line after a new calibration |

Values are the raw averages of one measuring window. Empty cells are missing
values. The viewer calculates the level itself, so a corrected calibration line
is enough to correct all levels.

Reference readings are a second file with the columns `time_utc,reference_cm`
and the line `# site_id: ...`, in cm above level 0 of the site.

Position: a page served by the station over plain HTTP gets no GPS position from
the phone browser, because browsers allow that only on secure pages. The
coordinates have to be copied from a map app or picked in another way.
