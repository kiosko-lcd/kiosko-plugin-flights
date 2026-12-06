import { MOLINA, fixture } from './test-helpers.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { angleBetween, bearingDeg, blurPlace, compassIndex, crossAlong, deadReckon, destination, distanceKm, toXY } from './geo.ts';
import { paintedAt, GLIDE_MS } from './motion.ts';
import { parseAircraft } from './readsb.ts';

const near = (a: number, b: number, tol: number, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} ≉ ${b} (±${tol})`);
const LEMI = { lat: 37.8031, lon: -1.1252 }; // Región de Murcia airport (Corvera)
const LEAL = { lat: 38.2822, lon: -0.5582 }; // Alicante

test('distances and bearings from Molina: Corvera to the south, Alicante to the east-north-east', () => {
  near(distanceKm(MOLINA, LEMI), 28.6, 0.5, 'Molina–LEMI');
  near(bearingDeg(MOLINA, LEMI), 166, 2, 'bearing LEMI');
  near(distanceKm(MOLINA, LEAL), 61.5, 1, 'Molina–LEAL');
  near(bearingDeg(MOLINA, LEAL), 65, 2, 'bearing LEAL');
  // Madrid–Barcelona, a known great circle: about 483 km.
  near(distanceKm({ lat: 40.4719, lon: -3.5626 }, { lat: 41.2971, lon: 2.0785 }), 483, 3, 'MAD–BCN');
});

test('destination and distance undo each other', () => {
  for (const [b, km] of [[0, 10], [45, 33.3], [200, 120], [359, 0.5]] as const) {
    const p = destination(MOLINA, b, km);
    near(distanceKm(MOLINA, p), km, 1e-6, `${b}° ${km} km`);
    near(angleBetween(bearingDeg(MOLINA, p), b), 0, 1e-6, 'bearing');
  }
});

test('compass points, and the angle between two headings the short way round', () => {
  assert.deepEqual([0, 22, 23, 90, 180, 225, 337, 338, 359].map(compassIndex), [0, 0, 1, 2, 4, 5, 7, 0, 0]);
  assert.equal(angleBetween(350, 10), 20);
  assert.equal(angleBetween(90, 270), 180);
});

test('cross-track and along-track distance to the path between two airports', () => {
  const mid = destination(LEMI, bearingDeg(LEMI, LEAL), distanceKm(LEMI, LEAL) / 2);
  const off = destination(mid, bearingDeg(LEMI, LEAL) + 90, 10);
  const r = crossAlong(off, LEMI, LEAL);
  near(r.crossKm, 10, 0.05, 'right of the path');
  near(r.alongKm, distanceKm(LEMI, LEAL) / 2, 0.1, 'half way');
  assert.ok(crossAlong(destination(LEMI, bearingDeg(LEMI, LEAL) + 180, 20), LEMI, LEAL).alongKm < 0, 'behind the first airport');
});

test('the place is sent to the network rounded to two decimals, the circle widened by what the rounding moved it', () => {
  const b = blurPlace({ lat: 38.05437, lon: -1.20712 }, 40);
  assert.deepEqual([b.lat, b.lon], [38.05, -1.21]);
  const moved = distanceKm({ lat: 38.05437, lon: -1.20712 }, { lat: 38.05, lon: -1.21 });
  assert.ok(b.radiusNm * 1.852 >= 40 + moved, `${b.radiusNm} NM covers 40 km + ${moved.toFixed(2)} km`);
  assert.ok(b.radiusNm * 1.852 < 40 + moved + 2.5, 'and not much more');
  assert.equal(blurPlace(MOLINA, 1000).radiusNm, 250, 'never over adsb.lol’s 250 NM');
});

test('the radar’s flat map: north up, east right, km', () => {
  const n = toXY(MOLINA, destination(MOLINA, 0, 20));
  near(n.x, 0, 1e-6);
  near(n.y, 20, 0.01);
  const e = toXY(MOLINA, destination(MOLINA, 90, 20));
  near(e.x, 20, 0.05);
  near(e.y, 0, 0.05);
});

// Three answers of adsb.lol 20 s apart (src/fixtures): moving the first on by speed and heading lands where the next says.
test('dead reckoning on real planes: 20 and 41 s ahead, within a few hundred metres for straight flights', () => {
  const [s1, s2, s3] = ['adsblol-point-1', 'adsblol-point-2', 'adsblol-point-3'].map((f) => parseAircraft(fixture(f), MOLINA, 'adsblol', 0));
  let checked = 0;
  for (const p of s1!) {
    for (const later of [s2!, s3!]) {
      const q = later.find((x) => x.hex === p.hex);
      if (!q || q.at === p.at) continue;
      // A plane turning (track changing more than 2°) can't be told by a straight line.
      if (angleBetween(p.track!, q.track!) > 2) continue;
      const guess = deadReckon(p, q.at);
      const err = distanceKm(guess, q);
      const flown = distanceKm(p, q);
      assert.ok(err < Math.max(0.35, flown * 0.06), `${p.callsign}: ${err.toFixed(3)} km off after ${((q.at - p.at) / 1000).toFixed(0)} s (${flown.toFixed(1)} km flown)`);
      checked++;
    }
  }
  assert.ok(checked >= 12, `${checked} pairs checked`);
});

test('dead reckoning stands still without speed or heading, and never runs backwards', () => {
  const p = { lat: 38, lon: -1, at: 1000, gsKt: 400, track: 90 };
  assert.deepEqual(deadReckon(p, 500), { lat: 38, lon: -1 });
  assert.deepEqual(deadReckon({ ...p, gsKt: undefined }, 60_000), { lat: 38, lon: -1 });
  near(distanceKm(p, deadReckon(p, 1000 + 3_600_000)), 400 * 1.852, 0.01, 'an hour at 400 kt');
});

test('the glide: from where the radar had it to the new position, in GLIDE_MS, smoothly', () => {
  const p = { lat: 38, lon: -1, at: 0, gsKt: 0, track: 0, fix: { dLat: 0.01, dLon: 0, at: 0 } };
  assert.deepEqual(paintedAt(p, 0), { lat: 38.01, lon: -1 });
  const mid = paintedAt(p, GLIDE_MS / 2);
  near(mid.lat, 38.005, 1e-9, 'half way at half time');
  assert.deepEqual(paintedAt(p, GLIDE_MS), { lat: 38, lon: -1 });
  assert.deepEqual(paintedAt(p, GLIDE_MS * 3), { lat: 38, lon: -1 });
});
