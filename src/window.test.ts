import { MOLINA } from './test-helpers.ts';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { validate } from '@kiosko/sdk';
import { cityName } from './cities.ts';
import { destination, distanceKm, bearingDeg } from './geo.ts';
import { FT_PER_M, routeText } from './format.ts';
import { planesNow } from './pick.ts';
import { skyOptions } from './source.ts';
import type { Plane, SkyData } from './types.ts';
import { forgetOverhead, overheadAlerts, overheadOptions, watchSky, whereToLook } from './watch.ts';
import { elevationDeg, inSector, offsetDeg, seenThrough, windowOf, type SkyWindow } from './window.ts';

const NOW = new Date(2026, 11, 6, 21, 0).getTime();
const ft = (m: number) => m * FT_PER_M;
const near = (a: number, b: number, tol: number, what: string) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a.toFixed(2)}, not ${b} ± ${tol}`);
const EAST: SkyWindow = { facing: 90, width: 100, minElevation: 5 };

beforeEach(() => forgetOverhead());

test('elevation over the horizon: straight up, the curve of the Earth, and a cruising airliner far away', () => {
  near(elevationDeg(0, ft(3000)), 90, 1e-9, 'right above');
  near(elevationDeg(3, ft(3000)), 45, 0.1, '3 km off at 3 km up');
  // At 11,000 m: high at 19 km, low at 80 km, at 5° by 120 km, under the horizon by 500 km.
  near(elevationDeg(19, ft(11000)), 30, 0.3, '19 km');
  near(elevationDeg(80, ft(11000)), 7.6, 0.2, '80 km');
  near(elevationDeg(120, ft(11000)), 4.8, 0.2, '120 km');
  assert.ok(elevationDeg(500, ft(11000)) < 0, 'beyond the horizon');
  // Flat-Earth would say 5.2° for 1,000 m at 11 km; the curve takes a little off.
  assert.ok(elevationDeg(11, ft(1000)) < (Math.atan2(1, 11) * 180) / Math.PI);
  near(elevationDeg(12, ft(1000)), 4.7, 0.1, 'a light plane at 1,000 m, 12 km away');
});

test('the sector: centred on where the window faces, its edges in, a window across the north too', () => {
  assert.equal(offsetDeg(45, 90), -45, 'NE from an east window: to the left');
  assert.equal(offsetDeg(135, 90), 45, 'SE: to the right');
  assert.equal(offsetDeg(350, 10), -20);
  assert.equal(offsetDeg(10, 350), 20);
  assert.ok(inSector(40, EAST) && inSector(140, EAST), 'its edges');
  assert.ok(!inSector(39, EAST) && !inSector(141, EAST) && !inSector(270, EAST));
  // A window to the north, 90° wide: from NW to NE, across 0°.
  const north: SkyWindow = { facing: 0, width: 90, minElevation: 5 };
  for (const b of [315, 330, 359, 0, 1, 30, 45]) assert.ok(inSector(b, north), `${b}° in`);
  for (const b of [314, 46, 90, 180, 270]) assert.ok(!inSector(b, north), `${b}° out`);
  // Facing 350°, 60° wide: 320° to 20°.
  const nnw: SkyWindow = { facing: 350, width: 60, minElevation: 5 };
  assert.ok(inSector(15, nnw) && inSector(325, nnw) && !inSector(25, nnw) && !inSector(315, nnw));
});

test('seen through it: in the sector and high enough; never on the ground or without an altitude', () => {
  assert.ok(seenThrough({ km: 30, bearing: 90, altFt: ft(10000) }, EAST));
  assert.ok(!seenThrough({ km: 30, bearing: 270, altFt: ft(10000) }, EAST), 'behind the house');
  assert.ok(!seenThrough({ km: 130, bearing: 90, altFt: ft(11000) }, EAST), 'too low over the horizon');
  assert.ok(!seenThrough({ km: 5, bearing: 90, altFt: 0, ground: true }, EAST));
  assert.ok(!seenThrough({ km: 5, bearing: 90 }, EAST));
  assert.ok(seenThrough({ km: 130, bearing: 90, altFt: ft(11000) }, { ...EAST, minElevation: 2 }), 'a lower limit lets it in');
});

test('the options: none by default, a compass point or degrees, the width and the elevation; in five languages', () => {
  const o = (v: Record<string, unknown>) => validate(skyOptions, v).value;
  assert.equal(windowOf(o({})), undefined);
  assert.deepEqual(windowOf(o({ window: 'e' })), { facing: 90, width: 100, minElevation: 5 });
  assert.deepEqual(windowOf(o({ window: 'nw', windowWidth: 60 })), { facing: 315, width: 60, minElevation: 5 });
  assert.deepEqual(windowOf(o({ window: 'degrees', windowDegrees: 100, windowElevation: 8 })), { facing: 100, width: 100, minElevation: 8 });
  assert.equal(windowOf(o({ windowDegrees: 100 })), undefined, 'degrees alone are not a window');
  for (const f of ['window', 'windowDegrees', 'windowWidth', 'windowElevation'] as const) {
    const label = (skyOptions.props[f] as unknown as { label: Record<string, string> }).label;
    assert.deepEqual(Object.keys(label).sort(), ['de', 'en', 'es', 'zh-Hans', 'zh-Hant'], f);
  }
});

function plane(o: Partial<Plane> & { bearing: number; km: number }): Plane {
  const pos = destination(MOLINA, o.bearing, o.km);
  return { hex: o.hex ?? '4ca9e1', callsign: 'RYR5TK', type: 'B738', altFt: 9000, gsKt: 250, track: 180, at: NOW, from: 'adsblol', trail: [], ...o, lat: pos.lat, lon: pos.lon, distKm: distanceKm(MOLINA, pos), bearing: bearingDeg(MOLINA, pos) };
}
const sky = (planes: Plane[], window?: SkyWindow): SkyData => ({ place: { latitude: MOLINA.lat, longitude: MOLINA.lon }, radiusKm: 100, planes, at: NOW, feeds: {}, ...(window ? { window } : {}) });

test('planes now: each marked seen or not, and how far off the window’s middle; nothing marked without a window', () => {
  const planes = [plane({ hex: 'a', bearing: 60, km: 20, altFt: ft(9000) }), plane({ hex: 'b', bearing: 200, km: 10 }), plane({ hex: 'c', bearing: 100, km: 95, altFt: ft(3000) })];
  const seen = planesNow(sky(planes, EAST), NOW);
  const by = Object.fromEntries(seen.map((p) => [p.hex, p]));
  assert.equal(by.a!.inWindow, true);
  near(by.a!.windowOffset!, -30, 0.5, 'a, to the left');
  assert.equal(by.b!.inWindow, false);
  assert.equal(by.c!.inWindow, false, 'in the sector, but 1.3° over the horizon');
  for (const p of planesNow(sky(planes), NOW)) assert.equal(p.inWindow, undefined);
});

test('alerts: only those seen through the window by default, said from the window; all of them if turned off', () => {
  const opts = (o: Record<string, unknown> = {}) => validate(overheadOptions, o).value;
  const behind = plane({ hex: 'b', callsign: 'IBE1', bearing: 270, km: 3, altFt: ft(1500) });
  const left = plane({ hex: 'a', bearing: 50, km: 4, altFt: ft(2000) });
  const both = sky([behind, left], EAST);
  const a = overheadAlerts(watchSky(both, opts(), NOW), NOW);
  assert.equal(a.length, 1);
  assert.equal((a[0]!.text as Record<string, string>).es, 'Ryanair · Boeing 737-800 · por tu ventana, a la izquierda (NE) · 4 km');
  assert.equal((a[0]!.text as Record<string, string>).en, 'Ryanair · Boeing 737-800 · out of your window, to the left (NE) · 2.5 mi');
  forgetOverhead();
  const all = overheadAlerts(watchSky(both, opts({ onlyWindow: false }), NOW), NOW);
  assert.equal(all.length, 2);
  const iberia = all.find((x) => (x.text as Record<string, string>).es!.startsWith('Iberia'))!;
  assert.match((iberia.text as Record<string, string>).es!, /mira al O/, 'not through the window: the compass point, as before');
  // No window at all: as before, whatever the option.
  forgetOverhead();
  assert.equal(overheadAlerts(watchSky(sky([behind, left]), opts(), NOW), NOW).length, 2);
});

test('where to look from the window, in each language', () => {
  assert.equal(whereToLook(92, 2, 'es', 'es'), 'justo enfrente de tu ventana');
  assert.equal(whereToLook(130, 40, 'es', 'es'), 'por tu ventana, a la derecha (SE)');
  assert.equal(whereToLook(130, 40, 'de', 'de'), 'durch dein Fenster, rechts (SO)');
  assert.equal(whereToLook(50, -40, 'zh-Hans', 'zh-CN'), '窗外偏左（东北方）');
  assert.equal(whereToLook(50, undefined, 'es', 'es'), 'mira al NE');
});

test('towns in the user’s language: the table for exonyms, the route data’s own name otherwise', () => {
  assert.equal(cityName('Rome', 'es'), 'Roma');
  assert.equal(cityName('Rome', 'de'), 'Rom');
  assert.equal(cityName('Rome', 'zh-Hant'), '羅馬');
  assert.equal(cityName('Rome', 'en'), 'Rome');
  assert.equal(cityName('Malaga', 'es'), 'Málaga', 'accents or not');
  assert.equal(cityName('Málaga', 'zh-Hans'), '马拉加');
  assert.equal(cityName('Seville', 'de'), 'Sevilla');
  assert.equal(cityName('Nürnberg', 'es'), 'Núremberg', 'the route data’s own-language name too');
  assert.equal(cityName('Nürnberg', 'de'), 'Nürnberg');
  assert.equal(cityName('Kaunas', 'es'), 'Kaunas', 'not in the table: as it comes');
  const p = { route: { from: { icao: 'LIRF', iata: 'FCO', city: 'Rome', lat: 41.8, lon: 12.25 }, to: { icao: 'LEMG', iata: 'AGP', city: 'Málaga', lat: 36.67, lon: -4.5 } } };
  assert.equal(routeText(p, true, 'es'), 'Roma → Málaga');
  assert.equal(routeText(p, true, 'zh-Hans'), '罗马 → 马拉加');
  assert.equal(routeText(p, false, 'es'), 'FCO → AGP');
});
