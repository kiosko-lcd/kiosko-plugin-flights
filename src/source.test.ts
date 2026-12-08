import { MOLINA, adsbLol, fakeFetch, fixture, json } from './test-helpers.ts';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { validate } from '@kiosko/sdk';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { skyOptions, forgetSky, readSky, ADSBLOL_KEEP_MS, MARGIN_KM } from './source.ts';
import { gapMs } from './budget.ts';
import { planesNow } from './pick.ts';

const NOW = (fixture('adsblol-point-1') as { now: number }).now;
const opts = (o: Record<string, unknown> = {}) => validate(skyOptions, { radiusKm: 100, ...o }).value;
const place = { latitude: MOLINA.lat, longitude: MOLINA.lon, name: 'Molina de Segura' };
const dirs = () => {
  const d = mkdtempSync(join(tmpdir(), 'flights-'));
  return { dataDir: join(d, 'data'), cacheDir: join(d, 'cache') };
};

beforeEach(() => forgetSky());

test('one question to adsb.lol around the rounded place, a polite User-Agent, the routes of the planes it brought', async () => {
  const f = adsbLol();
  const sky = await readSky({ options: opts(), location: place, now: NOW, ...dirs() }, { fetch: f.fetch });
  const api = f.asked.filter((a) => a.url.host === 'api.adsb.lol');
  assert.equal(api.length, 1);
  // 38.054, -1.207 goes out as 38.05, -1.21; 100 km + the 30 km margin, widened for the rounding: 71 NM.
  assert.equal(api[0]!.url.pathname, '/v2/point/38.05/-1.21/71');
  assert.match(api[0]!.headers['user-agent']!, /^kiosko-plugin-flights\/\d+\.\d+\.\d+ Kiosko \(\+https:\/\/kioskolcd\.dev\)$/);
  assert.equal(api[0]!.headers['x-api-key'], undefined);
  assert.equal(sky.planes.length, 9);
  assert.deepEqual(sky.planes.map((p) => p.distKm), [...sky.planes.map((p) => p.distKm)].sort((a, b) => a - b), 'nearest first');
  assert.equal(sky.feeds.adsblol?.okAt, NOW);
  // Routes: one file per airline callsign, none for the rest.
  const routes = f.asked.filter((a) => a.url.host === 'vrs-standing-data.adsb.lol').map((a) => a.url.pathname);
  assert.equal(routes.length, 6, 'six a read at most');
  assert.ok(routes.every((p) => /^\/routes\/[A-Z]{2}\/[A-Z0-9]+\.json$/.test(p)));
  assert.equal(sky.planes.find((p) => p.callsign === 'RYR37DK')?.route?.to.city, 'Alicante');
});

test('it waits for its turn: no second question before the quota’s pace allows, the planes moved on meanwhile', async () => {
  const f = adsbLol('adsblol-point-1', 480, 43_200);
  const d = dirs();
  const first = await readSky({ options: opts(), location: place, now: NOW, ...d }, { fetch: f.fetch });
  const gap = gapMs({ remaining: 480, resetAt: NOW + 43_200_000 }, NOW);
  assert.ok(gap > 90_000 && gap < 95_000, `${gap} ms between questions with 480 left for 12 h`);
  for (let t = 10_000; t < gap; t += 10_000) {
    await readSky({ options: opts(), location: place, now: NOW + t, ...d }, { fetch: f.fetch });
  }
  assert.equal(f.asked.filter((a) => a.url.host === 'api.adsb.lol').length, 1);
  // The same data, not asked again: the radar moves the planes on by itself.
  const later = await readSky({ options: opts(), location: place, now: NOW + gap - 1000, ...d }, { fetch: f.fetch });
  assert.equal(later.planes.length, first.planes.length);
  await readSky({ options: opts(), location: place, now: NOW + gap, ...d }, { fetch: f.fetch });
  assert.equal(f.asked.filter((a) => a.url.host === 'api.adsb.lol').length, 2);
  // The quota is kept across restarts of Kiosko (it is the IP’s for the day), in the cache folder.
  const kept = JSON.parse(readFileSync(join(d.cacheDir, 'adsblol-quota.json'), 'utf8'));
  assert.equal(kept.ip.remaining, 480);
});

test('routes are asked once per callsign: a route and "no route" (404) are both kept, in the cache folder', async () => {
  const f = adsbLol();
  const d = dirs();
  for (let i = 0; i < 4; i++) await readSky({ options: opts(), location: place, now: NOW + i * 200_000, ...d }, { fetch: f.fetch });
  const routes = f.asked.filter((a) => a.url.host === 'vrs-standing-data.adsb.lol').map((a) => a.url.pathname);
  assert.equal(routes.length, new Set(routes).size, 'never the same twice');
  assert.equal(routes.length, 9, 'the nine airline callsigns, FRO1989 (no file) among them');
  assert.ok(existsSync(join(d.cacheDir, 'routes.json')));
  const kept = JSON.parse(readFileSync(join(d.cacheDir, 'routes.json'), 'utf8'));
  assert.deepEqual(kept.FRO1989.airports, []);
});

test('the second answer: trails grow and each plane glides from where the radar had it', async () => {
  const d = dirs();
  const a = await readSky({ options: opts(), location: place, now: NOW, ...d }, { fetch: adsbLol('adsblol-point-1').fetch });
  const now2 = (fixture('adsblol-point-2') as { now: number }).now + 120_000;
  const b = await readSky({ options: opts(), location: place, now: now2, ...d }, { fetch: adsbLol('adsblol-point-2', 470, 43_000).fetch });
  const wz = b.planes.find((p) => p.callsign === 'WZZ9KC')!;
  assert.equal(wz.trail.length, 1);
  assert.equal(wz.trail[0]![2], a.planes.find((p) => p.callsign === 'WZZ9KC')!.at);
  // Straight and level: the radar had it almost where the new answer puts it.
  if (wz.fix) assert.ok(Math.hypot(wz.fix.dLat, wz.fix.dLon) < 0.01, JSON.stringify(wz.fix));
});

test('with a key: sent as x-api-key, never written down as it is', async () => {
  const f = adsbLol();
  const d = dirs();
  await readSky({ options: opts({ apiKey: 'secret-key-123' }), location: place, now: NOW, ...d }, { fetch: f.fetch });
  assert.equal(f.asked.find((a) => a.url.host === 'api.adsb.lol')!.headers['x-api-key'], 'secret-key-123');
  const file = readFileSync(join(d.cacheDir, 'adsblol-quota.json'), 'utf8');
  assert.ok(!file.includes('secret-key-123'));
  assert.match(file, /"key:[0-9a-f]{12}"/);
});

test('out of quota (429): said quietly, the last planes kept, nothing asked until the server’s time', async () => {
  const d = dirs();
  await readSky({ options: opts(), location: place, now: NOW, ...d }, { fetch: adsbLol().fetch });
  const refused = fakeFetch([[/^api\.adsb\.lol\//, () => json({ detail: 'quota' }, 429, { 'retry-after': '3600' })]]);
  const t1 = NOW + 400_000;
  const sky = await readSky({ options: opts(), location: place, now: t1, ...d }, { fetch: refused.fetch });
  assert.equal(sky.feeds.adsblol?.limited, true);
  assert.equal(sky.feeds.adsblol?.okAt, NOW);
  assert.equal(sky.feeds.adsblol?.nextAt, t1 + 3_600_000);
  assert.equal(sky.planes.length, 9, 'the last answer is still shown (and moved on)');
  await readSky({ options: opts(), location: place, now: t1 + 60_000, ...d }, { fetch: refused.fetch });
  assert.equal(refused.asked.filter((a) => a.url.host === 'api.adsb.lol').length, 1);
  // Too old at last: dropped.
  const old = await readSky({ options: opts(), location: place, now: NOW + ADSBLOL_KEEP_MS + 1, ...d }, { fetch: refused.fetch });
  assert.equal(old.planes.length, 0);
});

test('a receiver alone: read at every update, no adsb.lol', async () => {
  const f = fakeFetch([[/^192\.168\.1\.50:8080\/data\/aircraft\.json$/, () => json(fixture('receiver-aircraft'))]]);
  const now = Math.round((fixture('receiver-aircraft') as { now: number }).now * 1000) + 1500;
  const o = opts({ useAdsbLol: false, receiverUrl: 'http://192.168.1.50:8080/data/aircraft.json' });
  const d = dirs();
  const sky = await readSky({ options: o, location: place, now, ...d }, { fetch: f.fetch });
  await readSky({ options: o, location: place, now: now + 10_000, ...d }, { fetch: f.fetch });
  assert.equal(f.asked.filter((a) => a.url.host === '192.168.1.50:8080').length, 2);
  assert.equal(f.asked.filter((a) => a.url.host === 'api.adsb.lol').length, 0);
  assert.ok(sky.planes.length > 0 && sky.planes.every((p) => p.from === 'receiver'));
  assert.equal(sky.feeds.adsblol, undefined);
});

test('a receiver that fails: said in its feed, adsb.lol’s planes still shown', async () => {
  const api = adsbLol();
  const f = fakeFetch([[/^192\.168\.1\.50/, () => new Response('nope', { status: 500 })], [/./, (u) => (api.fetch as (u: URL) => Promise<Response>)(u) as unknown as Response]]);
  const sky = await readSky({ options: opts({ receiverUrl: 'http://192.168.1.50:8080/data/aircraft.json' }), location: place, now: NOW, ...dirs() }, { fetch: f.fetch });
  assert.match(sky.feeds.receiver?.error ?? '', /HTTP 500/);
  assert.equal(sky.planes.length, 9);
});

test('without a place: nothing asked, the widgets say where to set it', async () => {
  const f = adsbLol();
  const sky = await readSky({ options: opts(), now: NOW, ...dirs() }, { fetch: f.fetch });
  assert.equal(sky.needsPlace, true);
  assert.equal(f.asked.length, 0);
});

test('only the circle (and a margin to fly in from) is kept; the radar shows the circle only', async () => {
  const sky = await readSky({ options: opts({ radiusKm: 20 }), location: place, now: NOW, ...dirs() }, { fetch: adsbLol().fetch });
  assert.ok(sky.planes.every((p) => p.distKm <= 20 + MARGIN_KM));
  assert.ok(planesNow(sky, NOW).every((p) => p.nowKm <= 20));
});
