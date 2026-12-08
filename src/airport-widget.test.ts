// The airport card with real reports and forecasts (fixtures/awc): that it
// stays in its box at every size, theme, language and kind of units; what it
// says; the forecast's changes in words; the states with nothing to show;
// and the tap to the next airport.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { renderWidget, tapWidget } from '@kiosko/sdk/testing';
import { themeById } from '@kiosko/sdk';
import type { AirportData } from './airport-source.ts';
import { airport, categoryColor, stationShown } from './airport-widget.ts';
import { stationsOf } from './metar.ts';

const fx = (name: string) => JSON.parse(readFileSync(new URL(`fixtures/awc/${name}`, import.meta.url), 'utf8')) as Record<string, unknown>[];
const all = stationsOf([...fx('metar-worldwide.json'), ...fx('metar-unusual.json')], fx('taf-worldwide.json'));
// 8 December 2026, 00:10 UTC: ten minutes after the recorded reports.
const now = Date.parse('2026-12-08T00:10:00Z');
const data = (...ids: string[]): AirportData => ({ stations: ids.map((id) => all.get(id) ?? { id, missing: true }), at: now, okAt: now });
const on = (d: AirportData) => ({ 'flights/airport': d });

test('it stays in its box, at every size, theme, language and kind of units', () => {
  const sizes = [
    { w: 200, h: 90 },
    { w: 240, h: 120 },
    { w: 320, h: 240 },
    { w: 200, h: 400 },
    { w: 480, h: 300 },
    { w: 600, h: 800 },
    { w: 1920, h: 462 },
    { w: 1920, h: 120 },
    { w: 800, h: 200 },
  ];
  const themes = ['midnight', 'paper', 'ink'];
  const locales = ['en', 'es', 'de', 'zh-CN', 'zh-TW'];
  const cases: [string, AirportData, Record<string, unknown>][] = [
    ['Munich in fog', data('EDDM'), {}],
    ['New York, aviation units and UTC, the coded report', data('KJFK'), { units: 'aviation', utc: true, raw: true }],
    ['Paris, sky hidden', data('LFPG', 'LFBL'), { airport: 'LFBL' }],
    ['a thunderstorm, no forecast', data('WMBA'), { raw: true }],
    ['sensors out', data('LIMS'), {}],
    ['an unknown code', data('ZZZZ'), {}],
  ];
  const spills: string[] = [];
  let i = 0;
  for (const [name, d, options] of cases)
    for (const size of sizes) {
      const theme = themes[i % themes.length]!;
      const locale = locales[i++ % locales.length]!;
      const r = renderWidget(airport, { now, size, theme, locale, sources: on(d), options });
      if (r.error || r.outside > 0) spills.push(`${name} ${size.w}×${size.h} ${theme} ${locale}: ${r.error ?? `${r.outside} px out`}`);
    }
  assert.deepEqual(spills, []);
});

test('what it says: the station, the category in words, the weather, wind, visibility, ceiling, temperature, pressure', () => {
  const r = renderWidget(airport, { now, size: { w: 480, h: 300 }, locale: 'en', sources: on(data('EDDM')) });
  for (const t of ['EDDM', 'Munich Intl', 'LIFR', 'Low instrument', 'Freezing fog', 'W 7 mph', '½ mi', 'Overcast 100 ft', '27 °F / 25 °F', '30.56 inHg']) assert.ok(r.texts.includes(t), t);
  const es = renderWidget(airport, { now, size: { w: 480, h: 300 }, locale: 'es', sources: on(data('EDDM')), options: { units: 'metric' } });
  for (const t of ['Instrumental bajo', 'Niebla engelante', 'O 11 km/h', '900 m', 'Cubierto 30 m', '−3 °C / −4 °C', 'QNH 1035 hPa']) assert.ok(es.texts.includes(t), t);
  // The directions the wind swings between, by its label where they fit whole; else the label alone, never cut.
  assert.ok(r.texts.includes('Wind · SW to NW') && es.texts.includes('Viento · de SO a NO'), r.texts.join('|'));
  const tight = renderWidget(airport, { now, size: { w: 240, h: 120 }, locale: 'es', sources: on(data('EDDM')) }).texts;
  assert.ok(!tight.some((t) => t.startsWith('Viento ·') && t.endsWith('…')), tight.join('|'));
  // The forecast's line of time, named by category where it fits.
  assert.ok(es.texts.includes('VFR') && es.texts.includes('MVFR'));
});

test('the forecast’s changes in words: temporary ones with what changes, a BECMG with what it changes, an FM with all of it', () => {
  const r = renderWidget(airport, { now, size: { w: 1920, h: 462 }, locale: 'en', sources: on(data('EDDM')), options: { units: 'aviation', utc: true } });
  assert.ok(r.texts.includes('Temporarily: 700 m · Overcast 100 ft · Freezing fog'), r.texts.join(' | '));
  assert.ok(r.texts.includes('Becoming: 4 km'));
  assert.ok(r.texts.includes('0500Z–0700Z'));
  const jfk = renderWidget(airport, { now, size: { w: 1920, h: 462 }, locale: 'en', sources: on(data('KJFK')), options: { units: 'aviation', utc: true } });
  assert.ok(jfk.texts.includes('290° 16G24 kt · 6+ SM · No clouds'), jfk.texts.join(' | '));
  assert.ok(jfk.texts.includes('0300Z'));
});

test('nothing to show: no place, none near, a code with no reports, no answer', () => {
  const say = (d: AirportData, locale = 'en') => renderWidget(airport, { now, size: { w: 480, h: 300 }, locale, sources: on(d) }).texts.join(' ');
  assert.match(say({ stations: [], at: now, needsPlace: true }), /Type an airport/);
  assert.match(say({ stations: [], at: now, nearest: true, noneNear: true }, 'es'), /Ningún aeropuerto/);
  assert.match(say(data('ZZZZ')), /No recent reports from ZZZZ/);
  // A three-letter code (IATA, as on tickets) gets no reports from the service (it answers 204): the card says what to type.
  assert.match(say(data('MAD')), /MAD is a three-letter code: type the airport’s four-letter ICAO code \(MAD → LEMD\)/);
  assert.match(say(data('MAD'), 'es'), /código OACI de cuatro/);
  const small = renderWidget(airport, { now, size: { w: 200, h: 120 }, locale: 'de', sources: on(data('MAD')) });
  assert.ok(small.texts.length >= 3, 'wrapped, not cut to one line');
  assert.match(say({ stations: [], at: now, error: 'timed out' }, 'de'), /Keine Antwort von aviationweather\.gov/);
  // Data getting old because the last reads failed: a quiet note, the report as it was.
  const old = say({ ...data('EDDM'), okAt: now - 45 * 60_000, error: 'HTTP 503' });
  assert.match(old, /No answer from aviationweather\.gov/);
  assert.match(old, /Freezing fog/);
});

test('several airports: the one its option names, else the first; a tap brings the next', async () => {
  const d = data('LEMD', 'EDDM', 'KJFK');
  assert.equal(stationShown(d, '', undefined).st!.id, 'LEMD');
  assert.equal(stationShown(d, 'kjfk', undefined).st!.id, 'KJFK');
  assert.equal(stationShown(d, 'KJFK', { i: 1 }).st!.id, 'LEMD');
  assert.equal(stationShown(d, 'XXXX', undefined).st!.id, 'LEMD');
  const r = renderWidget(airport, { now, size: { w: 480, h: 300 }, locale: 'en', sources: on(d), options: { airport: 'EDDM' } });
  assert.ok(r.texts.includes('2 of 3 · 20 min'), r.texts.slice(0, 4).join(' | '));
  assert.deepEqual(await tapWidget(airport, { fx: 0.5, fy: 0.5 }, { now, sources: on(d) }), { view: { i: 1 } });
  assert.deepEqual(await tapWidget(airport, { fx: 0.5, fy: 0.5 }, { now, sources: on(d), view: { i: 2 } }), { view: null });
  assert.deepEqual(await tapWidget(airport, { fx: 0.5, fy: 0.5 }, { now, sources: on(data('EDDM')) }), { pass: true });
});

test('the category’s colour comes from the theme; on e-ink, greys from light to black', () => {
  const night = themeById('midnight');
  assert.equal(categoryColor(night, 'VFR'), night.colors.ok);
  assert.equal(categoryColor(night, 'MVFR'), night.colors.info);
  assert.equal(categoryColor(night, 'IFR'), night.colors.alert);
  const ink = themeById('ink');
  assert.equal(categoryColor(ink, 'LIFR'), ink.colors.ink.toLowerCase().slice(0, 7));
  assert.notEqual(categoryColor(ink, 'VFR'), categoryColor(ink, 'IFR'));
});
