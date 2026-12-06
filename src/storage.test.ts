import { MOLINA, adsbLol } from './test-helpers.ts';
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs, { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { validate } from '@kiosko/sdk';
import { skyOptions, forgetSky, readSky } from './source.ts';
import { overheadOptions, overheadSource, forgetOverhead } from './watch.ts';
import { FLUSH_MS } from './store.ts';
import type { SkyData } from './types.ts';

/** Every path the plugin writes, renames to or makes a folder at, through node:fs. */
const writes: string[] = [];
const WRITERS = ['writeFileSync', 'appendFileSync', 'renameSync', 'mkdirSync', 'copyFileSync', 'openSync', 'rmSync', 'unlinkSync'] as const;
const originals = new Map<string, unknown>();

beforeEach(() => {
  forgetSky();
  forgetOverhead();
  writes.length = 0;
  const f = fs as unknown as Record<string, (...a: unknown[]) => unknown>;
  for (const name of WRITERS) {
    const orig = f[name]!;
    originals.set(name, orig);
    f[name] = (...a: unknown[]) => {
      // openSync only writes with a flag that says so.
      if (name !== 'openSync' || /[wa+]/.test(String(a[1] ?? 'r'))) writes.push(String(name === 'renameSync' || name === 'copyFileSync' ? a[1] : a[0]));
      return orig.apply(fs, a);
    };
  }
  syncBuiltinESMExports();
});

afterEach(() => {
  const f = fs as unknown as Record<string, unknown>;
  for (const [name, orig] of originals) f[name] = orig;
  syncBuiltinESMExports();
});

const inside = (dir: string, p: string) => {
  const r = relative(dir, p);
  return r === '' || (!r.startsWith('..') && !r.startsWith(sep));
};

test('everything it writes goes to the cache folder (RAM), nothing to the data folder or anywhere else; and little', async () => {
  const root = mkdtempSync(join(tmpdir(), 'flights-'));
  const cacheDir = join(root, 'cache');
  const dataDir = join(root, 'data');
  const place = { latitude: MOLINA.lat, longitude: MOLINA.lon, name: 'Molina de Segura' };
  const sky = validate(skyOptions, { radiusKm: 100 }).value;
  const watch = validate(overheadOptions, { maxDistanceKm: 50, maxAltitude: 15000 }).value;
  // A quota with plenty left: asked every 10 s, the most often it ever asks.
  const f = adsbLol('adsblol-point-1', 7000, 3600);
  const start = Date.parse('2026-12-06T19:40:00Z');
  let quotaWrites = 0;
  let reads = 0;
  // Ten minutes of reads every 10 s, the sky and the alerts' watch, as Kiosko runs them.
  for (let t = 0; t <= 10 * 60_000; t += 10_000) {
    const now = start + t;
    const before = writes.length;
    const s: SkyData = await readSky({ options: sky, location: place, now, cacheDir, dataDir } as never, { fetch: f.fetch });
    await overheadSource.read!({ options: watch, now, cacheDir, dataDir, sources: { 'flights/sky': s } } as never);
    quotaWrites += writes.slice(before).filter((p) => p.endsWith('adsblol-quota.json')).length;
    reads++;
  }
  assert.ok(f.asked.filter((a) => a.url.host === 'api.adsb.lol').length >= 50, 'it did ask at every read it could');
  assert.ok(writes.length > 0, 'it did write something');
  for (const p of writes) assert.ok(inside(cacheDir, p), `written outside the cache folder: ${p}`);
  assert.equal(existsSync(dataDir), false, 'the data folder is not even made');
  assert.deepEqual(readdirSync(root), ['cache']);
  assert.deepEqual(readdirSync(cacheDir).sort(), ['adsblol-quota.json', 'alerted.json', 'routes.json']);
  // Memory first: the quota changes at every answer, the file at most once a minute.
  assert.ok(quotaWrites <= 10 * 60_000 / FLUSH_MS + 1, `${quotaWrites} quota writes in ${reads} reads`);
});
