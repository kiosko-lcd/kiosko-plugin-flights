import { MOLINA, fixture } from './test-helpers.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeFeeds, nowOf, parseAircraft } from './readsb.ts';

test('adsb.lol’s answer: every plane with a position, its fields, its position’s time from `now` and `seen_pos`', () => {
  const body = fixture('adsblol-point-1') as { now: number; ac: unknown[] };
  const planes = parseAircraft(body, MOLINA, 'adsblol', 0);
  assert.equal(planes.length, body.ac.length);
  const rd = planes.find((p) => p.hex === '48c12b')!;
  assert.equal(rd.callsign, 'RYR37DK');
  assert.equal(rd.reg, 'SP-RKL');
  assert.equal(rd.type, 'B738');
  assert.equal(rd.altFt, 10750);
  assert.equal(rd.gsKt, 375.8);
  assert.equal(rd.track, 254.41);
  assert.equal(rd.vrateFpm! < 0, true, 'descending into Alicante');
  assert.equal(rd.at, body.now - 802);
  assert.equal(rd.from, 'adsblol');
  // adsb.lol's own distance (dst, NM from the query's centre) agrees with ours from a point 400 m away.
  const raw = (body.ac as { hex: string; dst: number }[]).find((a) => a.hex === '48c12b')!;
  assert.ok(Math.abs(rd.distKm - raw.dst * 1.852) < 1, `${rd.distKm} vs ${raw.dst * 1.852}`);
  // One without a type: undefined, not "".
  assert.equal(planes.find((p) => p.callsign === 'RAM911T')!.type, undefined);
});

test('a receiver’s aircraft.json: the same planes, its `now` in seconds', () => {
  const body = fixture('receiver-aircraft');
  assert.equal(nowOf(body, 0), Math.round((body as { now: number }).now * 1000));
  const planes = parseAircraft(body, MOLINA, 'receiver', 0);
  assert.equal(planes.length, (fixture('adsblol-point-3') as { ac: unknown[] }).ac.length);
  assert.ok(planes.every((p) => p.from === 'receiver'));
});

test('positions older than a minute, planes without a position and "ground" altitudes', () => {
  const now = 1_800_000_000_000;
  const planes = parseAircraft({ now, ac: [
    { hex: 'AAAAAA', lat: 38, lon: -1, seen_pos: 75, alt_baro: 5000 },
    { hex: 'bbbbbb', alt_baro: 5000 },
    { hex: 'cccccc', lat: 37.8, lon: -1.12, seen_pos: 2, alt_baro: 'ground', gs: 12, flight: '  ' },
  ] }, MOLINA, 'receiver', 0);
  assert.equal(planes.length, 1);
  assert.equal(planes[0]!.ground, true);
  assert.equal(planes[0]!.altFt, 0);
  assert.equal(planes[0]!.callsign, undefined);
  assert.equal(planes[0]!.at, now - 2000);
});

test('two feeds become one list: each plane once, its newest position, what only the other knew kept', () => {
  const [a] = parseAircraft({ now: 1_800_000_100_000, ac: [{ hex: '4ca9e1', lat: 38, lon: -1, seen_pos: 5, flight: 'RYR5TK', t: 'B738', r: 'EI-EBK' }] }, MOLINA, 'adsblol', 0);
  const both = mergeFeeds([a!], parseAircraft({ now: 1_800_000_100, aircraft: [{ hex: '4ca9e1', lat: 38.01, lon: -1.01, seen_pos: 0.5 }, { hex: '3443c4', lat: 38.1, lon: -1.1 }] }, MOLINA, 'receiver', 0));
  assert.equal(both.length, 2);
  const m = both.find((p) => p.hex === '4ca9e1')!;
  assert.equal(m.from, 'receiver', 'the receiver’s is newer (99.5 s vs 95 s)');
  assert.equal(m.lat, 38.01);
  assert.equal(m.callsign, 'RYR5TK', 'the callsign only adsb.lol had');
  assert.equal(m.type, 'B738');
  // The other way round: adsb.lol newer.
  const m2 = mergeFeeds(parseAircraft({ now: 1_800_000_100, aircraft: [{ hex: '4ca9e1', lat: 38.01, lon: -1.01, seen_pos: 9 }] }, MOLINA, 'receiver', 0), [a!]).find((p) => p.hex === '4ca9e1')!;
  assert.equal(m2.from, 'adsblol');
  assert.equal(m2.lat, 38);
});
