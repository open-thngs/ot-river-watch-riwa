// SPDX-FileCopyrightText: 2026 Mirko Häberlin
// SPDX-License-Identifier: GPL-3.0-or-later
// Writes the artificial sample data as CSV files, to try "CSV öffnen".
import { mkdir, writeFile } from 'node:fs/promises';
import { toCsv } from './src/csv.js';
import { DEMO_SITES, demoSite } from './src/demo.js';

const start = Date.UTC(2026, 8, 1) / 1000;
await mkdir('dist/csv', { recursive: true });
for (const def of DEMO_SITES) await writeFile(`dist/csv/${def.id}.csv`, toCsv(demoSite(def, { start })));
console.log('dist/csv: sample files written');
