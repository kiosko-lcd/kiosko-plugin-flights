// Airports' reports and forecasts as aviationweather.gov gave them on 8
// December 2026 around midnight UTC (fixtures/awc): 40 airports round the
// world, 22 odd ones of Europe and Southeast Asia (fog with the sky hidden,
// sensors out, cumulonimbus, a thunderstorm) and 12 forecasts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { categoryOf, forecastLine, parseMetar, parseTaf, roundVisibility, stationsOf, visibilityOf, type Metar } from './metar.ts';

const fx = (name: string) => JSON.parse(readFileSync(new URL(`fixtures/awc/${name}`, import.meta.url), 'utf8')) as Record<string, unknown>[];
const metars = [...fx('metar-worldwide.json'), ...fx('metar-unusual.json')];
const metar = (id: string): Metar => parseMetar(metars.find((m) => m.icaoId === id)!)!.metar;
const taf = (id: string) => parseTaf(fx('taf-worldwide.json').find((t) => t.icaoId === id)!)!.taf;

test('the flight category worked out here is the API’s, on every report that has one', () => {
  const graded = metars.filter((m) => typeof m.fltCat === 'string');
  assert.ok(graded.length >= 55);
  const differ = graded.filter((m) => categoryOf(parseMetar({ ...m, fltCat: undefined })!.metar) !== m.fltCat).map((m) => `${m.icaoId as string}: ${m.fltCat as string}`);
  assert.deepEqual(differ, []);
  // A report with its visibility sensor out has none: no guess.
  assert.equal(metar('EHPG').category, undefined);
  assert.equal(metar('LIMS').category, undefined);
});

test('Munich in freezing fog: wind and its range, visibility in metres, the ceiling, the weather, temperature and pressure', () => {
  const m = metar('EDDM');
  assert.deepEqual(m.wind, { kt: 6, dir: 260, range: [210, 300] });
  assert.equal(m.visM, 900);
  assert.equal(m.ceilingFt, 100);
  assert.deepEqual(m.clouds, [{ cover: 'OVC', baseFt: 100 }]);
  assert.deepEqual(m.wx, ['FZFG']);
  assert.deepEqual([m.tempC, m.dewC, m.qnhHpa, m.category], [-3, -4, 1035, 'LIFR']);
  assert.equal(m.at, Date.parse('2026-12-07T23:50:00Z'));
  assert.ok(!m.inHg && !m.miles);
});

test('the US way (miles, inches, gusts), CAVOK, a variable wind, a calm, a SPECI', () => {
  const jfk = metar('KJFK');
  assert.deepEqual(jfk.wind, { kt: 25, dir: 310, gustKt: 36 });
  assert.deepEqual([jfk.visM, jfk.visPlus, jfk.visSm, jfk.inHg, jfk.miles], [10_000, true, 10, true, true]);
  assert.equal(Math.round(jfk.qnhHpa! * 10) / 10, 1013.3);
  const mad = metar('LEMD');
  assert.deepEqual([mad.cavok, mad.clear, mad.visPlus, mad.category, mad.clouds], [true, true, true, 'VFR', undefined]);
  assert.deepEqual(metar('LSZH').wind, { kt: 1, variable: true });
  assert.deepEqual(metar('LJLJ').wind, { kt: 0 });
  assert.equal(metar('CYYT').speci, true);
});

test('a wind range only right after the wind (not a ceiling that varies in the remarks); any visibility in miles marks a forecast in miles', () => {
  // Every recorded range is still read, in knots or in metres per second.
  const ranged = metars.filter((m) => /\s\d{3}V\d{3}\s/.test(` ${m.rawOb as string} `));
  assert.ok(ranged.length >= 10);
  for (const m of ranged) assert.ok(parseMetar(m)!.metar.wind!.range, m.icaoId as string);
  assert.deepEqual(metar('ZBAA').wind!.range, [360, 60]);
  // "CIG 005V010": the ceiling between 500 and 1,000 ft, as US stations add in their remarks.
  const den = metars.find((m) => m.icaoId === 'KDEN')!;
  assert.equal(parseMetar({ ...den, rawOb: `${den.rawOb as string} CIG 005V010` })!.metar.wind!.range, undefined);
  // A US forecast with only fractions of a mile is in miles too.
  const sfo = fx('taf-worldwide.json').find((t) => t.icaoId === 'KSFO')!;
  for (const vis of ['1/2SM', 'M1/4SM', '1 1/2SM', '3SM']) assert.equal(parseTaf({ ...sfo, rawTAF: (sfo.rawTAF as string).replaceAll('P6SM', vis) })!.taf.miles, true, vis);
  assert.ok(!taf('EDDM').miles);
});

test('the sky hidden: VV/// has no height, VV001 is a ceiling of 100 ft; cumulonimbus read from the report', () => {
  const lfbl = metar('LFBL');
  assert.deepEqual([lfbl.obscured, lfbl.ceilingFt, lfbl.category], [true, undefined, 'LIFR']);
  const ellx = metar('ELLX');
  assert.equal(ellx.ceilingFt, 100);
  assert.ok(!ellx.obscured);
  assert.deepEqual(metar('WMBA').clouds![0], { cover: 'FEW', baseFt: 1700, type: 'CB' });
  assert.deepEqual(metar('WMBA').wx, ['-TSRA']);
});

test('visibility as reports give it, from the API’s miles', () => {
  assert.deepEqual([0.03, 0.06, 0.43, 0.93, 2.49, 3.73, 5.59].map((sm) => visibilityOf(sm).visM), [50, 100, 700, 1500, 4000, 6000, 9000]);
  assert.deepEqual(visibilityOf('6+'), { visSm: 6, visM: 10_000, visPlus: true });
  assert.deepEqual(visibilityOf(''), {});
  assert.equal(roundVisibility(1609.344 * 1.5), 2400);
});

test('Munich’s forecast: fog lifting by midday (4 km at seven, but the cloud still at 200 ft), light snow in the evening, as stretches and spells', () => {
  const t = taf('EDDM');
  assert.equal(t.corrected, true);
  const { stretches, spells } = forecastLine(t);
  const hour = (at: number) => new Date(at).toISOString().slice(8, 13);
  assert.deepEqual(stretches.map((s) => [hour(s.from), s.category, !!s.becoming]), [
    ['08T00', 'LIFR', false],
    ['08T05', 'LIFR', true],
    ['08T07', 'LIFR', false],
    ['08T10', 'LIFR', true],
    ['08T13', 'VFR', false],
    ['08T16', 'MVFR', true],
    ['08T18', 'MVFR', false],
  ]);
  // A BECMG keeps what it doesn't change.
  assert.deepEqual(stretches[2]!.conditions.wind, { kt: 5, dir: 240 });
  assert.deepEqual(spells.map((s) => [hour(s.from), s.change, s.prob, s.category]), [
    ['08T00', 'TEMPO', undefined, 'LIFR'],
    ['08T17', 'TEMPO', undefined, 'IFR'],
    ['09T03', 'TEMPO', 40, 'IFR'],
  ]);
  // A spell changes only what it says: the snow's visibility and clouds, over the wind that prevails.
  assert.deepEqual(spells[1]!.changes.wx, ['-SN']);
  assert.equal(spells[1]!.changes.wind, undefined);
  assert.deepEqual(spells[1]!.conditions.wind, { kt: 5, dir: 240 });
  assert.equal(spells[2]!.conditions.visM, 10_000);
});

test('other forecasts: FM groups start afresh, PROB alone, the weather ending (NSW), amendments, the sky hidden', () => {
  const jfk = forecastLine(taf('KJFK'));
  assert.equal(jfk.stretches.length, 6);
  assert.ok(jfk.stretches.every((s) => s.change !== 'BECMG' && s.category === 'VFR'));
  assert.deepEqual(jfk.stretches[0]!.conditions.wind, { kt: 22, dir: 300, gustKt: 33 });
  const eham = forecastLine(taf('EHAM'));
  const prob = eham.spells.find((s) => s.change === 'PROB')!;
  assert.deepEqual([prob.prob, prob.changes.wx], [30, []]);
  const loww = taf('LOWW');
  assert.equal(loww.amended, true);
  const gusty = forecastLine(loww).spells.find((s) => s.changes.wind?.gustKt)!;
  assert.deepEqual([gusty.changes.wind, gusty.changes.visM, gusty.conditions.visM], [{ kt: 22, dir: 320, gustKt: 32 }, undefined, 10_000]);
  const lfpg = taf('LFPG');
  assert.equal(lfpg.periods.find((p) => p.change === 'TEMPO')!.obscured, true);
  assert.equal(forecastLine(lfpg).stretches[0]!.category, 'LIFR');
});

test('stations: the newest report and forecast of each, its name from either', () => {
  const m = fx('metar-worldwide.json');
  const older = { ...m.find((x) => x.icaoId === 'EGLL')!, obsTime: 1796680000, rawOb: 'METAR EGLL 072150Z 27010KT 9999 SCT030 08/04 Q1037' };
  const s = stationsOf([older, ...m, older], fx('taf-worldwide.json'));
  assert.equal(s.size, 40);
  const lhr = s.get('EGLL')!;
  assert.equal(lhr.metar!.at, Date.parse('2026-12-07T23:50:00Z'));
  assert.equal(lhr.taf!.issued, Date.parse('2026-12-07T22:57:00Z'));
  assert.equal(lhr.name, 'London/Heathrow Intl, EN, GB');
  // Only a forecast: its name from it.
  assert.equal(stationsOf([], fx('taf-worldwide.json')).get('ZBAA')!.name, 'Beijing Intl');
});
