/**
 * The pictures of the README and the store (docs/*.png), painted by Kiosko's
 * own compositor with the sample data (a Friday evening over Madrid, made-up
 * flights; Munich's real report and forecast of a foggy December night), at
 * the sizes panels have; and the «Sky» template as a whole page.
 *
 *   node --conditions=source scripts/screenshots.ts
 *   SHOTS=airport node --conditions=source scripts/screenshots.ts   # only those whose file starts so
 */
import { writeFileSync } from 'node:fs';
import { Registry, composePage, composeWidget, normalize } from '@kiosko/core';
import { themeById } from '@kiosko/sdk';
import core from '@kiosko/plugin-core';
import plugin from '../src/index.ts';

const registry = new Registry();
registry.add(core);
registry.add(plugin);
const theme = themeById('midnight');
const now = Date.parse('2026-12-04T19:42:00');

const only = process.env.SHOTS;
const shots: [string, string, number, number, string, Record<string, unknown>?, string?, string?][] = [
  ['radar.png', 'radar', 420, 420, 'en', undefined, 'Overhead'],
  ['radar-small.png', 'radar', 200, 200, 'es'],
  ['closest.png', 'closest', 480, 240, 'en'],
  ['closest-small.png', 'closest', 240, 100, 'es'],
  ['list.png', 'list', 440, 300, 'en', undefined, 'Planes nearby'],
  ['list-small.png', 'list', 240, 120, 'de'],
  ['airport.png', 'airport', 480, 300, 'en', { units: 'aviation' }],
  ['airport-small.png', 'airport', 240, 120, 'es'],
  ['airport-bar.png', 'airport', 1280, 308, 'es'],
  ['airport-kindle.png', 'airport', 600, 800, 'de', undefined, undefined, 'ink'],
];
for (const [file, w, width, height, locale, options, title, themeId] of shots) {
  if (only && !file.startsWith(only)) continue;
  const cfg = normalize({ locale, theme: themeId ?? 'midnight', location: { latitude: 40.4168, longitude: -3.7038, name: 'Madrid' } });
  const r = composeWidget({ cfg, registry, theme: themeId ? themeById(themeId) : theme, type: `flights/${w}`, width, height, now, ...(options ? { options } : {}), ...(title ? { title } : {}) });
  writeFileSync(new URL(`../docs/${file}`, import.meta.url), r.canvas.toBuffer('image/png'));
  console.log(`docs/${file}`);
}

if (only) process.exit(0);

// The «Sky» template, wide, on a 1280×480 panel.
const cfg = normalize({ locale: 'en', theme: 'midnight', location: { latitude: 40.4168, longitude: -3.7038, name: 'Madrid' } });
const [sky] = plugin.templates!;
const GRID = 100;
const page = {
  id: 'sky',
  name: 'Sky',
  grid: { cols: GRID, rows: GRID, gap: 0, padding: 0 },
  gravity: 'none' as const,
  background: { color: theme.colors.bg },
  tiles: sky!.wide.map((t, i) => ({
    id: `t${i}`,
    x: Math.round(t.x * GRID),
    y: Math.round(t.y * GRID),
    w: Math.round(t.w * GRID),
    h: Math.round(t.h * GRID),
    rotateMs: 0,
    chrome: t.chrome ?? ('auto' as const),
    widgets: t.widgets.slice(0, 1).map((x, j) => (typeof x === 'string' ? { id: `w${i}${j}`, type: `flights/${x}`, options: {} } : { id: `w${i}${j}`, type: `flights/${x[0]}`, options: x[1] })),
  })),
};
const r = composePage({ cfg, screen: { width: 1280, height: 480, pixelShift: { enabled: false, amplitude: 0, periodMs: 1 } }, page: page as never, theme, registry, now, working: true, dataOf: () => undefined, sourcesOf: () => ({}), preview: true, demo: true, noShift: true });
writeFileSync(new URL('../docs/sky.png', import.meta.url), r.canvas.toBuffer('image/png'));
console.log('docs/sky.png');
