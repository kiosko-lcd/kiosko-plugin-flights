import { MOLINA, fixture } from './test-helpers.ts';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validate } from '@kiosko/sdk';
import { sourceAlerts } from '@kiosko/sdk/testing';
import { bearingDeg, destination, distanceKm } from './geo.ts';
import { parseAircraft } from './readsb.ts';
import type { Plane, SkyData } from './types.ts';
import { forgetOverhead, inQuietHours, overheadAlerts, overheadOptions, overheadSource, PASS_SHOW_MS, watchSky } from './watch.ts';

const NOW = new Date(2026, 11, 6, 19, 40).getTime();
const opts = (o: Record<string, unknown> = {}) => validate(overheadOptions, o).value;

function plane(o: Partial<Plane> & { bearing: number; km: number }): Plane {
  const pos = destination(MOLINA, o.bearing, o.km);
  return { hex: '4ca9e1', callsign: 'RYR5TK', type: 'B738', altFt: 9000, gsKt: 250, track: 180, at: NOW, from: 'adsblol', trail: [], ...o, lat: pos.lat, lon: pos.lon, distKm: distanceKm(MOLINA, pos), bearing: bearingDeg(MOLINA, pos) };
}
const sky = (planes: Plane[]): SkyData => ({ place: { latitude: MOLINA.lat, longitude: MOLINA.lon }, radiusKm: 40, planes, at: NOW, feeds: {} });

beforeEach(() => forgetOverhead());

test('one low and close: "Look out of the window", with its airline, model and where to look; in each language with its units', () => {
  const data = watchSky(sky([plane({ bearing: 45, km: 3, altFt: 9850 })]), opts(), NOW);
  const [a, ...rest] = overheadAlerts(data, NOW);
  assert.equal(rest.length, 0);
  assert.equal(a!.level, 'info');
  assert.equal(a!.source, 'adsb.lol');
  assert.equal(a!.sound, 'chime');
  assert.equal(a!.expiresAt, NOW + PASS_SHOW_MS);
  const title = a!.title as Record<string, string>;
  const text = a!.text as Record<string, string>;
  assert.equal(title.es, 'Mira por la ventana: pasa uno a 3000 m');
  assert.equal(title.en, 'Look out of the window: one at 9,900 ft');
  assert.equal(title['zh-Hans'], '看窗外：一架飞机在 3,000 m 飞过');
  assert.equal(text.es, 'Ryanair · Boeing 737-800 · mira al NE · 3 km');
  assert.equal(text.en, 'Ryanair · Boeing 737-800 · look NE · 1.9 mi');
  assert.equal(text.de, 'Ryanair · Boeing 737-800 · Blick nach NO · 3 km');
});

test('not for one too high or too far; the thresholds are the options', () => {
  const passes = (p: Plane, o = opts()) => (forgetOverhead(), watchSky(sky([p]), o, NOW).passes.length);
  assert.equal(passes(plane({ bearing: 0, km: 3, altFt: 20_000 })), 0);
  assert.equal(passes(plane({ bearing: 0, km: 12, altFt: 5000 })), 0);
  assert.equal(passes(plane({ bearing: 0, km: 12, altFt: 5000 }), opts({ maxDistanceKm: 15 })), 1);
  assert.equal(passes(plane({ bearing: 0, km: 3, altFt: 0, ground: true })), 0, 'not one on the ground');
});

test('once per plane: no second alert while it is in its cool-down, again after it (and remembered across a restart)', () => {
  const cacheDir = join(mkdtempSync(join(tmpdir(), 'flights-')), 'cache');
  // The same plane circling: always 2 km east, seen just now.
  const s = (t: number) => sky([plane({ bearing: 90, km: 2, gsKt: 0, at: t })]);
  const first = watchSky(s(NOW), opts(), NOW, cacheDir);
  assert.equal(first.passes.length, 1);
  const id = overheadAlerts(first, NOW)[0]!.id;
  assert.equal(watchSky(s(NOW + 10_000), opts(), NOW + 10_000, cacheDir).passes.length, 1, 'the same pass, not a new one');
  const t3 = NOW + PASS_SHOW_MS + 1;
  assert.equal(overheadAlerts(watchSky(s(t3), opts(), t3, cacheDir), t3).length, 0, 'gone after 3 min, and not raised again');
  forgetOverhead();
  const t30 = NOW + 30 * 60_000;
  assert.equal(watchSky(s(t30), opts(), t30, cacheDir).passes.length, 0, 'still cooling down after a restart');
  const t61 = NOW + 61 * 60_000;
  const later = watchSky(s(t61), opts(), t61, cacheDir);
  assert.equal(later.passes.length, 1);
  assert.notEqual(overheadAlerts(later, t61)[0]!.id, id, 'a new id for a new pass');
});

test('the planes are moved on to now: one that has flown into the circle since the last answer alerts', () => {
  // 10 km south, flying north at 300 kt, seen 80 s ago: it is overhead now.
  const p = plane({ bearing: 180, km: 10, track: 0, gsKt: 300, altFt: 6000, at: NOW - 80_000 });
  assert.equal(watchSky(sky([p]), opts(), NOW - 80_000).passes.length, 0);
  forgetOverhead();
  assert.equal(watchSky(sky([p]), opts(), NOW).passes.length, 1);
});

test('quiet hours (across midnight): no plane alerts, emergencies still do', () => {
  const o = opts({ quietStart: '23:00', quietEnd: '07:30' });
  assert.equal(inQuietHours(o, new Date(2026, 11, 6, 23, 30).getTime()), true);
  assert.equal(inQuietHours(o, new Date(2026, 11, 7, 7, 29).getTime()), true);
  assert.equal(inQuietHours(o, new Date(2026, 11, 7, 7, 30).getTime()), false);
  assert.equal(inQuietHours(opts(), NOW), false, 'empty: never');
  const night = new Date(2026, 11, 7, 2, 0).getTime();
  const s = { ...sky([plane({ bearing: 0, km: 2, at: night }), plane({ hex: '34000a', callsign: 'IBE31', squawk: '7700', bearing: 225, km: 25, altFt: 12000, at: night })]), at: night };
  const data = watchSky(s, o, night);
  assert.deepEqual(data.passes.map((x) => x.kind), ['emergency']);
  const [a] = overheadAlerts(data, night);
  assert.equal(a!.level, 'warn');
  assert.equal(a!.icon, 'siren');
  assert.equal((a!.title as Record<string, string>).en, 'IBE31 squawks 7700');
  assert.equal((a!.text as Record<string, string>).es, 'declara emergencia · 25 km al SO · 3650 m');
});

test('emergencies can be turned off', () => {
  const s = sky([plane({ squawk: '7700', bearing: 200, km: 25, altFt: 12000 })]);
  assert.equal(watchSky(s, opts({ includeEmergencies: false }), NOW).passes.length, 0);
});

test('the real sky over Murcia: cruising traffic raises nothing; the source watches only when the user says, from the sky’s data', () => {
  const planes = parseAircraft(fixture('adsblol-point-1'), MOLINA, 'adsblol', 0);
  const now = (fixture('adsblol-point-1') as { now: number }).now;
  assert.equal(watchSky({ ...sky(planes), radiusKm: 120, at: now }, opts(), now).passes.length, 0);
  assert.equal(overheadSource.background, true);
  assert.deepEqual(overheadSource.sources, ['flights/sky']);
  assert.deepEqual(sourceAlerts(overheadSource, { data: { passes: [], units: 'auto' }, options: opts(), now }), []);
});
