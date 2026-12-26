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
| `calibration` | valid from, pressure offset in Pa, height of the station above level 0 in m, height of the buoy sensor above the water in m; repeat the line after a new calibration |

Values are the raw averages of one measuring window. Empty cells are missing
values. The viewer calculates the level itself, so a corrected calibration line
is enough to correct all levels.

Position: a page served by the station over plain HTTP gets no GPS position from
the phone browser, because browsers allow that only on secure pages. The
coordinates have to be copied from a map app or picked in another way.
