import { MOLINA, ROUTE_FILES, fixture } from './test-helpers.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAircraft } from './readsb.ts';
import { NO_ROUTE_TTL_MS, ROUTE_TTL_MS, fresh, parseRouteFile, plausibleLeg, prune, routable, routeUrl, withRoutes } from './routes.ts';

test('a route file: its airports in order, with the town they serve', () => {
  const a = parseRouteFile(fixture('route-RYR37DK'));
  assert.deepEqual(a.map((x) => [x.icao, x.iata, x.city]), [['LZIB', 'BTS', 'Bratislava'], ['LEAL', 'ALC', 'Alicante']]);
  assert.equal(parseRouteFile(fixture('route-TVS2BC'))[0]!.city, 'Tenerife', '“Tenerife Island” said as people say it');
  assert.deepEqual(parseRouteFile('<!DOCTYPE html>'), []);
  assert.deepEqual(parseRouteFile({ _airports: [{ icao: 'X' }] }), []);
});

test('only airline callsigns are looked up, in their folder of two letters', () => {
  assert.deepEqual(['RYR37DK', 'IBE3412', 'EC-KJS', 'ECKJS', 'N123AB', '', undefined].map(routable), [true, true, false, false, false, false, false]);
  assert.equal(routeUrl('RYR37DK'), 'https://vrs-standing-data.adsb.lol/routes/RY/RYR37DK.json');
});

// The planes over Murcia on 6 December 2026 and the routes the standing data has for their callsigns: some fit, some are another day's flight.
test('a route is believed only where the plane is on it, flying towards its end', () => {
  const planes = parseAircraft(fixture('adsblol-point-3'), MOLINA, 'adsblol', 0);
  const verdict = Object.fromEntries(
    planes.filter((p) => ROUTE_FILES.includes(p.callsign!)).map((p) => [p.callsign!, plausibleLeg(parseRouteFile(fixture(`route-${p.callsign}`)), p) ? 'yes' : 'no']),
  );
  assert.deepEqual(verdict, {
    WZZ9KC: 'yes', // Málaga → Budapest, cruising north-east
    RAM674K: 'yes', // Tangier → Barcelona
    RAM911T: 'yes', // Istanbul → Casablanca, south-west
    TVS2BC: 'yes', // Tenerife → Prague
    RYR37DK: 'yes', // Bratislava → Alicante, coming in to land
    RYR36SC: 'no', // Pescara → Girona: nowhere near Murcia
    EZY87AD: 'no', // Budapest → Southend: it is climbing out of Alicante
    SWR7XK: 'no', // Berlin → Zurich: also out of Alicante
    RYR8NY: 'no', // Rome → Zagreb
  });
});

test('near either airport any heading fits; a multi-leg flight number gives the leg being flown', () => {
  const A = { icao: 'AAAA', city: 'A', lat: 38, lon: -1 };
  const B = { icao: 'BBBB', city: 'B', lat: 40, lon: -1 };
  const C = { icao: 'CCCC', city: 'C', lat: 42, lon: -1 };
  assert.equal(plausibleLeg([A, B], { lat: 38.1, lon: -1.05, track: 200 })?.to.icao, 'BBBB', 'just took off, still turning');
  assert.equal(plausibleLeg([A, B], { lat: 39, lon: -1, track: 180 }), undefined, 'mid-way, flying back');
  assert.equal(plausibleLeg([A, B, C], { lat: 41, lon: -1.1, track: 2 })?.from.icao, 'BBBB');
});

test('kept: a route for 12 h, "no route" for 6, the newest when there are too many; and put on the planes', () => {
  const now = 1_000_000_000;
  assert.equal(fresh({ airports: parseRouteFile(fixture('route-RYR37DK')), at: now - ROUTE_TTL_MS + 1 }, now), true);
  assert.equal(fresh({ airports: [], at: now - NO_ROUTE_TTL_MS - 1 }, now), false);
  const kept = prune({ OLD: { airports: [], at: now - NO_ROUTE_TTL_MS - 1 }, NEW: { airports: [], at: now } }, now);
  assert.deepEqual(Object.keys(kept), ['NEW']);
  const planes = parseAircraft(fixture('adsblol-point-3'), MOLINA, 'adsblol', 0);
  const routed = withRoutes(planes, { RYR37DK: { airports: parseRouteFile(fixture('route-RYR37DK')), at: now }, EZY87AD: { airports: parseRouteFile(fixture('route-EZY87AD')), at: now } });
  assert.equal(routed.find((p) => p.callsign === 'RYR37DK')!.route?.to.city, 'Alicante');
  assert.equal(routed.find((p) => p.callsign === 'EZY87AD')!.route, undefined);
});
