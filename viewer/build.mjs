// SPDX-FileCopyrightText: 2026 Mirko Häberlin
// SPDX-License-Identifier: GPL-3.0-or-later
// Packs everything into one HTML file that works offline.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

const js = await build({
  entryPoints: ['src/app.js'], bundle: true, write: false, format: 'iife', target: 'es2022',
  define: { VERSION: JSON.stringify(JSON.parse(await readFile('package.json', 'utf8')).version) },
  charset: 'utf8', legalComments: 'inline',
});
// Leaflet's default icons are not used, so its images can be dropped.
const leafletCss = (await readFile('node_modules/leaflet/dist/leaflet.css', 'utf8'))
  .replace(/background-image:\s*url\([^)]*\);?/g, '');
const css = [leafletCss, await readFile('node_modules/uplot/dist/uPlot.min.css', 'utf8'),
  await readFile('src/style.css', 'utf8')].join('\n');
const html = (await readFile('src/index.html', 'utf8'))
  .replace('/*CSS*/', () => css)
  .replace('/*JS*/', () => js.outputFiles[0].text.replaceAll('</script', '<\\/script'));
await mkdir('dist', { recursive: true });
await writeFile('dist/riwa-viewer.html', html);
console.log(`dist/riwa-viewer.html: ${Math.round(html.length / 1024)} KB`);
