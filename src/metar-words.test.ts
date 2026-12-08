// The weather in words and units, in the five languages: the codes the
// recorded reports carry (fixtures/awc) and the usual others.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { nf } from './i18n.ts';
import { parseMetar } from './metar.ts';
import { ceilingText, pressureText, splitWeather, temperatureText, visibilityText, weatherList, weatherText, windRangeText, windText } from './metar-words.ts';

const fx = (name: string) => JSON.parse(readFileSync(new URL(`fixtures/awc/${name}`, import.meta.url), 'utf8')) as Record<string, unknown>[];
const metars = [...fx('metar-worldwide.json'), ...fx('metar-unusual.json')];
const metar = (id: string) => parseMetar(metars.find((m) => m.icaoId === id)!)!.metar;

test('every weather code of the recorded reports is said in words, in every language', () => {
  const codes = [...new Set(metars.flatMap((m) => String(m.wxString ?? '').split(/\s+/).filter(Boolean)))];
  assert.ok(codes.length >= 10, codes.join(' '));
  for (const locale of ['en', 'es', 'de', 'zh-CN', 'zh-TW']) for (const c of codes) assert.notEqual(weatherText(c, locale), c, `${c} in ${locale}`);
});

test('the usual codes, as one would say them', () => {
  const say = (code: string) => ['en', 'es', 'de', 'zh-CN', 'zh-TW'].map((l) => weatherText(code, l));
  assert.deepEqual(say('FZFG'), ['Freezing fog', 'Niebla engelante', 'Gefrierender Nebel', '冻雾', '凍霧']);
  assert.deepEqual(say('-SHRA'), ['Light rain showers', 'Chubascos débiles', 'Leichte Regenschauer', '小阵雨', '小陣雨']);
  assert.deepEqual(say('-TSRA'), ['Thunderstorm with light rain', 'Tormenta con lluvia débil', 'Gewitter mit leichtem Regen', '雷暴伴小雨', '雷暴伴小雨']);
  assert.deepEqual(say('+SN'), ['Heavy snow', 'Nieve fuerte', 'Starker Schnee', '大雪', '大雪']);
  assert.deepEqual(say('VCSH'), ['Showers nearby', 'Chubascos en las proximidades', 'Schauer in der Nähe', '附近阵性降水', '附近陣性降水']);
  assert.deepEqual(say('BCFG'), ['Patches of fog', 'Bancos de niebla', 'Stellenweise Nebel', '散片雾', '散片霧']);
  assert.deepEqual(say('BLSN'), ['Blowing snow', 'Ventisca alta de nieve', 'Schneetreiben', '高吹雪', '高吹雪']);
  assert.deepEqual(say('+FC'), ['Tornado', 'Tornado', 'Tornado', '龙卷', '龍捲']);
  assert.equal(weatherText('RE//', 'en'), 'RE//', 'unknown: the code as it is');
  assert.equal(splitWeather('-SNRA')!.phenomena.join(), 'SN,RA');
  assert.equal(weatherText('-SNRA', 'es'), 'Nieve y lluvia débil');
  // A list: the first capitalised, the rest as in a sentence; the forecast’s end of it.
  assert.equal(weatherList(['-RA', '-DZ', 'BR'], 'en'), 'Light rain, light drizzle, mist');
  assert.equal(weatherList(['-RA', 'BR'], 'de'), 'Leichter Regen, feuchter Dunst');
  assert.equal(weatherList([], 'es'), 'Sin fenómenos');
  assert.equal(weatherList(undefined, 'es'), undefined);
});

test('wind, visibility, clouds, temperature and pressure in each kind of units', () => {
  const muc = metar('EDDM');
  const jfk = metar('KJFK');
  assert.deepEqual([windText(muc.wind, 'metric', 'es'), windText(muc.wind, 'imperial', 'en'), windText(muc.wind, 'aviation', 'en')], ['O 11 km/h', 'W 7 mph', '260° 6 kt']);
  assert.deepEqual([windText(jfk.wind, 'metric', 'de'), windText(jfk.wind, 'aviation', 'en')], ['NW 46 km/h, Böen 67', '310° 25G36 kt']);
  // The directions it swings between, from the report (the card's wind tile says them by its label).
  assert.deepEqual([windRangeText(muc.wind, 'metric', 'es'), windRangeText(muc.wind, 'imperial', 'en'), windRangeText(muc.wind, 'aviation', 'en'), windRangeText(muc.wind, 'metric', 'zh-CN'), windRangeText(muc.wind, 'metric', 'de')], ['de SO a NO', 'SW to NW', '210V300', '西南至西北', 'SW bis NW']);
  assert.equal(windRangeText(jfk.wind, 'metric', 'de'), undefined);
  // One number format per language and decimals, made once: painting asks for them many times a second.
  assert.equal(nf('es-ES', 1), nf('es', 1));
  assert.notEqual(nf('es', 1), nf('es', 0));
  assert.equal(nf('de', 1).format(4.1), '4,1');
  assert.deepEqual([windText(metar('LJLJ').wind, 'metric', 'zh-CN'), windText(metar('LSZH').wind, 'metric', 'es')], ['静风', 'Variable 2 km/h']);
  assert.deepEqual([visibilityText(muc, 'metric', 'es'), visibilityText(muc, 'imperial', 'en'), visibilityText(metar('EDDB'), 'metric', 'de')], ['900 m', '½ mi', '4,1 km']);
  assert.deepEqual([visibilityText(jfk, 'metric', 'en'), visibilityText(jfk, 'aviation', 'en', true), visibilityText(metar('LEMD'), 'aviation', 'es')], ['10 km+', '10+ SM', '10 km+']);
  assert.deepEqual(ceilingText(muc, 'metric', 'es'), { text: 'Cubierto 30 m', ceiling: true });
  assert.deepEqual(ceilingText(muc, 'aviation', 'en'), { text: 'Overcast 100 ft', ceiling: true });
  assert.deepEqual(ceilingText(metar('LFBL'), 'metric', 'de'), { text: 'Himmel nicht erkennbar', ceiling: true });
  assert.deepEqual(ceilingText(metar('ELLX'), 'aviation', 'en'), { text: 'vertical visibility 100 ft', ceiling: true });
  assert.deepEqual(ceilingText(metar('WMBA'), 'aviation', 'en'), { text: 'Few 1,700 ft cumulonimbus', ceiling: false });
  assert.deepEqual(ceilingText(metar('LEMD'), 'metric', 'zh-TW'), { text: '無雲 (CAVOK)', ceiling: false });
  assert.deepEqual([temperatureText(-3, 'metric', 'es'), temperatureText(-3, 'imperial', 'en')], ['−3 °C', '27 °F']);
  assert.deepEqual([pressureText(muc, 'metric', 'de'), pressureText(jfk, 'aviation', 'en'), pressureText(muc, 'aviation', 'en'), pressureText(muc, 'imperial', 'en')], ['QNH 1035 hPa', '29.92 inHg', 'QNH 1035 hPa', '30.56 inHg']);
});
