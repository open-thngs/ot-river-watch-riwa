// SPDX-FileCopyrightText: 2026 Mirko Häberlin
// SPDX-License-Identifier: GPL-3.0-or-later
// Writes the artificial sample data as CSV files, to try "CSV öffnen".
import { mkdir, writeFile } from 'node:fs/promises';
import { iso, toCsv } from './src/csv.js';
import { DEMO_SITES, demoReference, demoSite } from './src/demo.js';

const start = Date.UTC(2026, 8, 1) / 1000;
await mkdir('dist/csv', { recursive: true });
for (const def of DEMO_SITES) await writeFile(`dist/csv/${def.id}.csv`, toCsv(demoSite(def, { start })));
const reference = demoReference(demoSite(DEMO_SITES[0], { start }));
await writeFile(`dist/csv/${reference.site_id}-referenz.csv`, [`# site_id: ${reference.site_id}`, 'time_utc,reference_cm',
  ...reference.readings.map((r) => `${iso(r.t)},${r.cm}`)].join('\n') + '\n');
console.log('dist/csv: sample files written');
