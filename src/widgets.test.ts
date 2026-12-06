import { MOLINA, adsbLol, fixture } from './test-helpers.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validate } from '@kiosko/sdk';
import { renderWidget, tapWidget, widgetState } from '@kiosko/sdk/testing';
import { closest, shown } from './closest.ts';
import { demoSky } from './demo.ts';
import { CREDIT, CREDIT_SHORT } from './draw.ts';
import { altitude, compass, speed, whereFrom } from './format.ts';
import { list } from './list.ts';
import { MOTION_MS, radar, radarLayout, ringStep } from './radar.ts';
import { forgetSky, readSky, skyOptions, SOURCE } from './source.ts';
import type { SkyData } from './types.ts';

const NOW = Date.parse('2026-12-04T19:42:00');
const LOCALES = ['en', 'es', 'de', 'zh-Hans', 'zh-Hant'];
const of = (sky: SkyData) => ({ [SOURCE]: sky });
const empty = (o: Partial<SkyData> = {}): SkyData => ({ place: { latitude: MOLINA.lat, longitude: MOLINA.lon }, radiusKm: 40, planes: [], at: NOW, feeds: { adsblol: { okAt: NOW } }, ...o });

test('every widget paints its demo at its sizes, inside its box, in each language', () => {
  for (const w of [radar, closest, list]) {
    for (const size of [w.size!.min!, w.size!.preferred!, { w: 1200, h: 300 }, { w: 300, h: 600 }]) {
      for (const locale of LOCALES) {
        const r = renderWidget(w, { now: NOW, locale, size });
        assert.equal(r.error, undefined, `${w.id} ${size.w}×${size.h} ${locale}`);
        assert.equal(r.outside, 0, `${w.id} ${size.w}×${size.h} ${locale}: ${r.outside} px outside`);
      }
    }
  }
});

test('the radar: north, rings in the user’s unit, callsign and altitude by each plane, adsb.lol’s credit', () => {
  const r = renderWidget(radar, { now: NOW, locale: 'es', size: { w: 420, h: 420 } });
  assert.ok(r.texts.includes('N'));
  assert.ok(r.texts.includes('10 km') && r.texts.includes('20 km'), r.texts.join(' | '));
  assert.ok(r.texts.includes('IBE3412 · 3000 m'), r.texts.join(' | '));
  assert.ok(r.texts.includes(CREDIT));
  const en = renderWidget(radar, { now: NOW, locale: 'en', size: { w: 420, h: 420 } });
  assert.ok(en.texts.includes('10 mi') && en.texts.includes('IBE3412 · 9.9k ft'), en.texts.join(' | '));
  // Small: no ring labels, callsigns only, the short credit.
  const small = renderWidget(radar, { now: NOW, locale: 'en', size: { w: 200, h: 200 } });
  assert.ok(!small.texts.some((t) => / mi$/.test(t)));
  assert.ok(small.texts.includes('IBE3412'));
  assert.ok(small.texts.includes(CREDIT) || small.texts.includes(CREDIT_SHORT));
});

test('ring steps: two to four rings of a round distance', () => {
  assert.equal(ringStep(40, 1), 10);
  assert.equal(ringStep(30, 1), 10);
  assert.equal(ringStep(15, 1), 5);
  assert.equal(ringStep(150, 1), 50);
  assert.equal(ringStep(40, 1.609344), 10 * 1.609344);
});

test('the radar moves: as often as its option says, and the planes are where the clock puts them', () => {
  assert.deepEqual(radar.redraw instanceof Function && radar.redraw({ options: validate(radar.options!, {}).value } as never), { everyMs: MOTION_MS.smooth });
  assert.equal(radar.redraw instanceof Function && radar.redraw({ options: validate(radar.options!, { motion: 'still' }).value } as never), 'never');
  const sky = demoSky(NOW);
  const box = { x: 0, y: 0, w: 400, h: 400 };
  const a = radarLayout(box, sky, NOW, undefined).planes.find((p) => p.callsign === 'RYR5TK')!;
  const b = radarLayout(box, sky, NOW + 10_000, undefined).planes.find((p) => p.callsign === 'RYR5TK')!;
  // 452 kt for 10 s is 2.3 km: at 400 px for 80 km, about 11.6 px, to the SSW (track 205°).
  const moved = Math.hypot(b.x - a.x, b.y - a.y);
  assert.ok(Math.abs(moved - 11.6) < 0.5, `${moved} px`);
  assert.ok(b.y > a.y && b.x < a.x, 'south-south-west');
  // The same time, the same picture: animation frames are pure.
  assert.deepEqual(radarLayout(box, sky, NOW + 10_000, undefined).planes.map((p) => [p.x, p.y]), radarLayout(box, sky, NOW + 10_000, undefined).planes.map((p) => [p.x, p.y]));
});

test('a tap on a plane picks it: ringed, its line at the foot; on it again lets it go', async () => {
  const sky = demoSky(NOW);
  const size = { w: 420, h: 420 };
  const lay = radarLayout({ x: 24, y: 24, ...size }, sky, NOW, undefined);
  const ibe = lay.planes.find((p) => p.callsign === 'IBE3412')!;
  const t1 = await tapWidget(radar, { x: ibe.x + 3, y: ibe.y - 2 }, { now: NOW, size });
  assert.deepEqual(t1, { view: { hex: ibe.hex } });
  const r = renderWidget(radar, { now: NOW, locale: 'en', size, view: { hex: ibe.hex } });
  assert.ok(r.texts.includes('IBE3412 · Iberia · Airbus A321neo · BCN → MAD · 9,900 ft'), r.texts.join(' | '));
  const lay2 = radarLayout({ x: 24, y: 24, ...size }, sky, NOW, { hex: ibe.hex });
  const ibe2 = lay2.planes.find((p) => p.callsign === 'IBE3412')!;
  assert.deepEqual(await tapWidget(radar, { x: ibe2.x, y: ibe2.y }, { now: NOW, size, view: { hex: ibe.hex } }), { view: null });
  assert.deepEqual(await tapWidget(radar, { x: 30, y: 30 }, { now: NOW, size }), { view: null }, 'empty sky: back to the plain radar');
});

test('the closest: airline, callsign, altitude big, model and speed, the route with cities, where to look and whether it climbs', () => {
  const r = renderWidget(closest, { now: NOW, locale: 'es', size: { w: 480, h: 240 } });
  assert.ok(r.texts.includes('IBE3412 · Iberia'), r.texts.join(' | '));
  assert.ok(r.texts.includes('3000 m'));
  assert.ok(r.texts.includes('Airbus A321neo · 460 km/h'), r.texts.join(' | '));
  assert.ok(r.texts.includes('Barcelona → Madrid'));
  assert.ok(r.texts.includes('6,4 km al NE · por tu ventana · bajando'), r.texts.join(' | '));
  // Small: callsign, altitude, where.
  const s = renderWidget(closest, { now: NOW, locale: 'en', size: { w: 200, h: 90 } });
  assert.ok(s.texts.some((x) => x.startsWith('IBE3412')), s.texts.join(' | '));
  assert.ok(s.texts.includes('9,900 ft'));
});

test('the closest counts the altitude: a plane overhead at 10,000 ft beats a helicopter 8 km away', () => {
  const { list: order } = shown({ ...demoSky(NOW), window: undefined }, NOW, undefined);
  assert.equal(order[0]!.callsign, 'IBE3412');
  assert.equal(order[1]!.reg, 'EC-KJS');
});

test('with a window, the planes seen through it come first: the Air Europa 29 km east before the helicopter 8 km west', () => {
  const { list: order } = shown(demoSky(NOW), NOW, undefined);
  assert.deepEqual(order.slice(0, 3).map((p) => p.callsign ?? p.reg), ['IBE3412', 'AEA1022', 'EC-KJS']);
  assert.deepEqual(order.map((p) => !!p.inWindow), [true, true, false, false, false, false]);
  // None seen through it: as without a window, the closest first, and nothing said of the window.
  const west = { ...demoSky(NOW), window: { facing: 270, width: 20, minElevation: 5 } };
  assert.equal(shown(west, NOW, undefined).list[0]!.callsign, 'IBE3412');
  const r = renderWidget(closest, { now: NOW, locale: 'es', size: { w: 480, h: 240 }, sources: of(west) });
  assert.ok(r.texts.includes('6,4 km al NE · bajando'), r.texts.join(' | '));
});

test('a tap on the closest shows the next one, and after the last, the first again', async () => {
  assert.deepEqual(await tapWidget(closest, { fx: 0.5, fy: 0.5 }, { now: NOW }), { view: { i: 1 } });
  const n = shown(demoSky(NOW), NOW, undefined).list.length;
  assert.deepEqual(await tapWidget(closest, { fx: 0.5, fy: 0.5 }, { now: NOW, view: { i: n - 1 } }), { view: null });
  const r = renderWidget(closest, { now: NOW, locale: 'en', view: { i: 1 } });
  assert.ok(r.texts.includes('AEA1022 · Air Europa'), r.texts.join(' | '));
  assert.ok(r.texts.includes('2 of 6'));
});

test('the list: nearest first, altitude, where; with room, airline, model and route', () => {
  const r = renderWidget(list, { now: NOW, locale: 'en', size: { w: 440, h: 300 }, options: { layout: 'detailed' } });
  const names = r.texts.filter((t) => /^[A-Z]{3}\d|^EC-/.test(t));
  assert.deepEqual(names.slice(0, 3), ['IBE3412', 'EC-KJS', 'RYR5TK']);
  assert.ok(r.texts.includes('Iberia · Airbus A321neo · Barcelona → Madrid'), r.texts.join(' | '));
  assert.ok(r.texts.includes('4 mi NE'));
  const small = renderWidget(list, { now: NOW, locale: 'de', size: { w: 240, h: 120 } });
  assert.ok(small.texts.some((t) => /^\+\d weitere$/.test(t)), small.texts.join(' | '));
});

test('an empty sky: quiet, "Clear skies", and the widgets pass their turn', () => {
  for (const w of [radar, closest, list]) {
    const r = renderWidget(w, { now: NOW, locale: 'es', sources: of(empty()) });
    assert.ok(r.texts.includes('Cielo despejado'), `${w.id}: ${r.texts.join(' | ')}`);
    assert.equal(widgetState(w, 'empty', { now: NOW, sources: of(empty()) }), true);
    assert.equal(widgetState(w, 'empty', { now: NOW }), false);
  }
});

test('no place: they say where to set it, and are not "empty" (there is something to do)', () => {
  for (const w of [radar, closest, list]) {
    const r = renderWidget(w, { now: NOW, locale: 'en', sources: of({ needsPlace: true, radiusKm: 40, planes: [], at: NOW, feeds: {} }) });
    assert.ok(r.texts.includes('Set your place in Settings'), `${w.id}: ${r.texts.join(' | ')}`);
  }
});

test('a feed failing or out of quota: said quietly, with how old the planes are', () => {
  const stale = empty({ ...demoSky(NOW - 20 * 60_000), at: NOW, feeds: { adsblol: { okAt: NOW - 20 * 60_000, error: 'HTTP 503 from api.adsb.lol' } } });
  const r = renderWidget(list, { now: NOW, locale: 'en', sources: of(stale) });
  assert.ok(r.texts.some((t) => t.startsWith('planes from 20 min ago')), r.texts.join(' | '));
  const limited = empty({ feeds: { adsblol: { okAt: NOW - 60_000, limited: true } } });
  const r2 = renderWidget(radar, { now: NOW, locale: 'es', sources: of(limited) });
  assert.ok(r2.texts.includes('adsb.lol: cupo del día gastado'), r2.texts.join(' | '));
});

test('units by language and by choice; compass points in each language', () => {
  assert.equal(altitude(9850, 'metric', 'es'), '3000 m');
  assert.equal(altitude(9850, 'imperial', 'en'), '9,900 ft');
  assert.equal(altitude(36000, 'metric', 'de'), '10.950 m');
  assert.equal(speed(452, 'aviation', 'en'), '452 kt');
  assert.equal(speed(452, 'metric', 'es'), '835 km/h');
  assert.equal(speed(452, 'imperial', 'en'), '520 mph');
  assert.equal(whereFrom(4.2, 50, 'metric', 'es'), '4,2 km al NE');
  assert.equal(whereFrom(4.2, 50, 'metric', 'zh-Hans'), '东北方 4.2 km');
  assert.deepEqual(['en', 'es', 'de', 'zh-Hant'].map((l) => compass(270, l)), ['W', 'O', 'W', '西']);
});

// The real sky over Murcia (adsb.lol, 6 December 2026) through the source into the widgets.
test('real planes over Molina: through the source to the radar and the list', async () => {
  forgetSky();
  const now = (fixture('adsblol-point-1') as { now: number }).now;
  const sky = await readSky({ options: validate(skyOptions, { radiusKm: 60 }).value, location: { latitude: MOLINA.lat, longitude: MOLINA.lon }, now }, { fetch: adsbLol().fetch });
  const r = renderWidget(list, { now, locale: 'es', sources: of(sky), size: { w: 440, h: 400 }, options: { layout: 'detailed' } });
  assert.ok(r.texts.includes('EZY87AD'), r.texts.join(' | '));
  assert.ok(r.texts.some((t) => t.startsWith('easyJet') && t.includes('Airbus A320')), r.texts.join(' | '));
  assert.ok(!r.texts.some((t) => t.includes('Budapest → Southend')), 'its implausible route is not shown');
  const radarR = renderWidget(radar, { now: now + 30_000, locale: 'es', sources: of(sky), size: { w: 420, h: 420 } });
  assert.equal(radarR.error, undefined);
  assert.equal(radarR.outside, 0);
});
