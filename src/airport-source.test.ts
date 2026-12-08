// Reading aviationweather.gov the way the source does, against its recorded
// answers (fixtures/awc): what it asks (two questions a read, 304 when
// nothing changed), the nearest airport found from a box of whole degrees
// and kept, an unknown code (204), and what it shows when a read fails.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createHttp } from '@kiosko/sdk';
import { boxesOf, codesOf, forgetAirport, http, KEEP_LAST_MS, nearOf, parseStations, pickNearest, readAirport, shortName, STATIONS_KEEP_MS } from './airport-source.ts';
import { forgetStore } from './store.ts';
import { AGENT } from './version.ts';

const fx = (name: string) => readFileSync(new URL(`fixtures/awc/${name}`, import.meta.url), 'utf8');
const API = 'https://aviationweather.gov/api/data';
const pick = (file: string, ids: string[]) => JSON.stringify((JSON.parse(fx(file)) as { icaoId: string }[]).filter((x) => ids.includes(x.icaoId)));

type Answer = { status?: number; body?: string; headers?: Record<string, string> } | (() => Response);
function api(answers: Record<string, Answer>) {
  const asked: { url: string; agent: string; etag?: string }[] = [];
  const fetch = (async (url: string, init: RequestInit = {}) => {
    const headers = init.headers as Record<string, string>;
    asked.push({ url, agent: headers['User-Agent']!, ...(headers['If-None-Match'] ? { etag: headers['If-None-Match'] } : {}) });
    const a = answers[url] ?? { status: 400, body: '{"status":"error","error":"Unexpected query parameter provided"}' };
    if (typeof a === 'function') return a();
    const etag = `W/"${(a.body ?? '').length}"`;
    if (headers['If-None-Match'] === etag) return new Response(null, { status: 304, headers: { etag } });
    if (a.status === 204) return new Response(null, { status: 204 });
    return new Response(a.body ?? '', { status: a.status ?? 200, headers: { 'content-type': 'application/json', etag, ...a.headers } });
  }) as typeof globalThis.fetch;
  let now = Date.parse('2026-12-08T00:10:00Z');
  http.set(createHttp({ agent: AGENT, fetch, now: () => now }));
  forgetAirport();
  forgetStore();
  return { asked, at: (t: number) => (now = t), get now() { return now; } };
}

const MADRID = { latitude: 40.4168, longitude: -3.7038, name: 'Madrid' };

test('the codes typed: upper case, no repeats, four at most; nothing typed and no place, nothing asked', async () => {
  assert.deepEqual(codesOf({ airports: [' lemd', 'LEMD', 'egll', 'x', 'EDDB', 'KJFK', 'ZBAA'] }), ['LEMD', 'EGLL', 'EDDB', 'KJFK']);
  const p = api({});
  assert.deepEqual(await readAirport({ options: { airports: [] } as never, now: p.now }), { stations: [], at: p.now, needsPlace: true });
  assert.equal(p.asked.length, 0);
});

test('two questions a read for all the airports, with the plugin’s User-Agent; 304 when nothing changed', async () => {
  const ids = ['LEMD', 'EDDM'];
  const p = api({
    [`${API}/metar?ids=LEMD,EDDM&format=json`]: { body: pick('metar-worldwide.json', ids) },
    [`${API}/taf?ids=LEMD,EDDM&format=json`]: { body: pick('taf-worldwide.json', ids) },
  });
  const options = { airports: ids } as never;
  const d = await readAirport({ options, now: p.now });
  assert.deepEqual(d.stations.map((s) => [s.id, s.metar?.category, s.taf?.periods.length]), [['LEMD', 'VFR', 2], ['EDDM', 'LIFR', 7]]);
  assert.equal(p.asked.length, 2);
  assert.ok(p.asked.every((a) => a.agent === 'kiosko-plugin-flights/0.2.0 Kiosko (+https://kioskolcd.dev)'));
  p.asked.length = 0;
  p.at(p.now + 10 * 60_000);
  const again = await readAirport({ options, now: p.now });
  assert.ok(p.asked.length === 2 && p.asked.every((a) => a.etag), 'asked with the ETag');
  assert.equal(again.stations[1]!.metar!.raw, d.stations[1]!.metar!.raw);
});

test('a code with no reports (204) is said so; the others are shown', async () => {
  const p = api({
    [`${API}/metar?ids=ZZZZ,EGLL&format=json`]: { body: pick('metar-worldwide.json', ['EGLL']) },
    [`${API}/taf?ids=ZZZZ,EGLL&format=json`]: { status: 204 },
  });
  const d = await readAirport({ options: { airports: ['ZZZZ', 'EGLL'] } as never, now: p.now });
  assert.deepEqual(d.stations.map((s) => [s.id, !!s.missing, !!s.metar, !!s.taf]), [['ZZZZ', true, false, false], ['EGLL', false, true, false]]);
  assert.equal(d.error, undefined);
  assert.equal(p.asked.length, 2);
});

test('none typed: the nearest to the place, from a box of whole degrees (never the place), kept a month and across restarts', async () => {
  // Madrid's degree and the ones round it.
  assert.deepEqual(boxesOf(MADRID, 1), [[39, -5, 42, -2]]);
  const near = parseStations(JSON.parse(fx('stationinfo-madrid.json')));
  assert.equal(near.length, 6);
  // Cuatro Vientos is closer to the centre, Barajas the main airport: Barajas.
  assert.deepEqual(pickNearest(near, MADRID)!.id, 'LEMD');
  assert.deepEqual(pickNearest(near, { latitude: 41.65, longitude: -4.75 })!.id, 'LEVD');
  const dir = mkdtempSync(join(tmpdir(), 'flights-airport-'));
  try {
    const answers = {
      [`${API}/stationinfo?bbox=39,-5,42,-2&format=json`]: { body: fx('stationinfo-madrid.json') },
      [`${API}/metar?ids=LEMD&format=json`]: { body: pick('metar-worldwide.json', ['LEMD']) },
      [`${API}/taf?ids=LEMD&format=json`]: { body: pick('taf-worldwide.json', ['LEMD']) },
    };
    const p = api(answers);
    const d = await readAirport({ options: { airports: [] } as never, location: MADRID, now: p.now, cacheDir: dir });
    assert.equal(d.nearest, true);
    assert.deepEqual([d.stations[0]!.id, d.stations[0]!.name, Math.round(d.stations[0]!.distKm!)], ['LEMD', 'Madrid/Barajas Arpt, M, ES', 14]);
    assert.ok(!p.asked.some((a) => a.url.includes('40.4') || a.url.includes('-3.7')), 'the place never in a question');
    // A restart: the list comes from the cache folder, not asked again.
    const q = api(answers);
    await readAirport({ options: { airports: [] } as never, location: MADRID, now: q.now + 3_600_000, cacheDir: dir });
    assert.deepEqual(q.asked.map((a) => a.url.split('?')[0]!.split('/').at(-1)), ['metar', 'taf']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  // Nowhere near any: a wider box, then nothing.
  const p = api({ [`${API}/stationinfo?bbox=-1,-31,2,-28&format=json`]: { status: 204 }, [`${API}/stationinfo?bbox=-3,-33,4,-26&format=json`]: { status: 204 } });
  assert.deepEqual(await readAirport({ options: { airports: [] } as never, location: { latitude: 0.5, longitude: -29.5 }, now: p.now }), { stations: [], at: p.now, nearest: true, noneNear: true });
});

test('across the 180th meridian: a box each side, so the airport over the line is found', async () => {
  // Savusavu (Fiji), a few km west of the line; Matei, on Taveuni, just east of it (a station made for the test).
  const place = { latitude: -16.8, longitude: 179.9 };
  assert.deepEqual(boxesOf(place, 1), [[-18, 178, -15, 180], [-18, -180, -15, -179]]);
  assert.deepEqual(boxesOf({ latitude: -16.7, longitude: -179.9 }, 1), [[-18, -180, -15, -178], [-18, 179, -15, 180]]);
  assert.deepEqual(boxesOf({ latitude: 0.5, longitude: -29.5 }, 3), [[-3, -33, 4, -26]]);
  const matei = JSON.stringify([{ icaoId: 'NFNM', site: 'Matei', lat: -16.69, lon: -179.88, priority: 3, siteType: ['METAR'] }]);
  const p = api({
    [`${API}/stationinfo?bbox=-18,178,-15,180&format=json`]: { status: 204 },
    [`${API}/stationinfo?bbox=-18,-180,-15,-179&format=json`]: { body: matei },
    [`${API}/metar?ids=NFNM&format=json`]: { status: 204 },
    [`${API}/taf?ids=NFNM&format=json`]: { status: 204 },
  });
  const d = await readAirport({ options: { airports: [] } as never, location: place, now: p.now });
  assert.deepEqual([d.stations[0]?.id, Math.round(d.stations[0]?.distKm ?? 0)], ['NFNM', 26]);
});

test('the stations kept on disk are checked: a broken, timeless or hand-edited file is asked again, never trusted', async () => {
  const now = Date.parse('2026-12-08T00:10:00Z');
  const lemd = { id: 'LEMD', name: 'Madrid', lat: 40.47, lon: -3.56, priority: 0, taf: true };
  assert.deepEqual(nearOf({ '39,-5,42,-2': { stations: [lemd, { id: 'x' }, null], at: now - 1000 } }, now), { '39,-5,42,-2': { stations: [lemd], at: now - 1000 } });
  for (const bad of [null, [], 'x', { '39,-5,42,-2': { stations: [lemd] } }, { '39,-5,42,-2': { stations: 'x', at: now } }, { '39,-5,42,-2': { stations: [lemd], at: now + 30 * 86_400_000 } }, { '39,-5,42,-2': { stations: [lemd], at: now - STATIONS_KEEP_MS - 1 } }, { '../x': { stations: [lemd], at: now } }])
    assert.deepEqual(nearOf(bad, now), {}, JSON.stringify(bad));
  // A file with no time in it (it would never have been asked again) and nonsense for stations: asked again, and Barajas found.
  const dir = mkdtempSync(join(tmpdir(), 'flights-airport-'));
  try {
    writeFileSync(join(dir, 'airports-near.json'), JSON.stringify({ '39,-5,42,-2': { stations: 'x' } }));
    const p = api({
      [`${API}/stationinfo?bbox=39,-5,42,-2&format=json`]: { body: fx('stationinfo-madrid.json') },
      [`${API}/metar?ids=LEMD&format=json`]: { body: pick('metar-worldwide.json', ['LEMD']) },
      [`${API}/taf?ids=LEMD&format=json`]: { body: pick('taf-worldwide.json', ['LEMD']) },
    });
    const d = await readAirport({ options: { airports: [] } as never, location: MADRID, now: p.now, cacheDir: dir });
    assert.equal(d.stations[0]!.id, 'LEMD');
    assert.ok(p.asked.some((a) => a.url.includes('stationinfo')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a read that fails keeps the last answer for a while, says why without the address, and rests when asked to', async () => {
  let down = false;
  const ok = (body: string) => () => (down ? new Response('busy', { status: 503, headers: { 'retry-after': '900' } }) : new Response(body, { status: 200 }));
  const p = api({
    [`${API}/metar?ids=EDDM&format=json`]: ok(pick('metar-worldwide.json', ['EDDM'])),
    [`${API}/taf?ids=EDDM&format=json`]: ok(pick('taf-worldwide.json', ['EDDM'])),
  });
  const logs: string[] = [];
  const read = () => readAirport({ options: { airports: ['EDDM'] } as never, now: p.now, log: (m) => logs.push(m) });
  const first = await read();
  down = true;
  p.at(p.now + 10 * 60_000);
  const kept = await read();
  assert.equal(kept.error, 'asked to wait');
  assert.equal(kept.okAt, first.okAt);
  assert.equal(kept.stations[0]!.metar!.category, 'LIFR');
  assert.deepEqual(logs, ['aviationweather.gov: asked to wait']);
  // Resting: nothing asked until the time it gave.
  p.asked.length = 0;
  p.at(p.now + 5 * 60_000);
  await read();
  assert.equal(p.asked.length, 0);
  // Long after: the stations bare, and why.
  p.at(first.okAt! + KEEP_LAST_MS + 1);
  const gone = await read();
  assert.deepEqual([gone.stations, gone.error], [[{ id: 'EDDM' }], 'asked to wait']);
  assert.ok(!logs.some((l) => l.includes('http')));
});

test('names, shorter', () => {
  assert.equal(shortName('Munich Intl, BY, DE'), 'Munich Intl');
  assert.equal(shortName('Madrid/Barajas Arpt, M, ES'), 'Madrid/Barajas');
});
