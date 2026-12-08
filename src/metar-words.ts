/**
 * An airport's weather in words, in the plugin's five languages and the
 * user's units: the flight category, the wind, the visibility, the clouds
 * and the present weather ("-SHRA" → "light rain showers", "chubascos
 * débiles de lluvia", "leichte Regenschauer", "小阵雨").
 *
 * Units: as the rest of the plugin (`units`): metric (km/h, metres), imperial
 * (mph, feet, miles) or aviation (knots, feet; visibility and pressure the
 * way the station itself gives them: miles and inches in the US, metres and
 * hectopascals elsewhere). Cloud heights are over the airport.
 */
import { compass } from './format.ts';
import { L, langOf, nf, pick } from './i18n.ts';
import type { Category, Cloud, Conditions, Metar, Wind } from './metar.ts';
import type { Units } from './types.ts';

type U = Exclude<Units, 'auto'>;
const FT_PER_M = 3.28084;
const KMH_PER_KT = 1.852;
const MPH_PER_KT = 1.150779;
const HPA_PER_INHG = 33.8639;

export const CATEGORY_WORDS: Record<Category, ReturnType<typeof L>> = {
  VFR: L('Visual flight', 'Vuelo visual', 'Sichtflug', '目视飞行', '目視飛行'),
  MVFR: L('Marginal visual', 'Visual marginal', 'Eingeschränkter Sichtflug', '边缘目视', '邊緣目視'),
  IFR: L('Instrument flight', 'Vuelo instrumental', 'Instrumentenflug', '仪表飞行', '儀表飛行'),
  LIFR: L('Low instrument', 'Instrumental bajo', 'Tiefer Instrumentenflug', '低仪表', '低儀表'),
};

export const W = {
  wind: L('Wind', 'Viento', 'Wind', '风', '風'),
  visibility: L('Visibility', 'Visibilidad', 'Sicht', '能见度', '能見度'),
  ceiling: L('Ceiling', 'Techo', 'Untergrenze', '云幂', '雲幕'),
  clouds: L('Clouds', 'Nubes', 'Wolken', '云', '雲'),
  weather: L('Weather', 'Tiempo', 'Wetter', '天气', '天氣'),
  temperature: L('Temperature', 'Temperatura', 'Temperatur', '气温', '氣溫'),
  dew: L('dew point {t}', 'rocío {t}', 'Taupunkt {t}', '露点 {t}', '露點 {t}'),
  calm: L('Calm', 'Calma', 'Windstill', '静风', '靜風'),
  variable: L('Variable', 'Variable', 'Umlaufend', '风向不定', '風向不定'),
  gusts: L('gusts {g}', 'rachas {g}', 'Böen {g}', '阵风 {g}', '陣風 {g}'),
  between: L('{a} to {b}', 'de {a} a {b}', '{a} bis {b}', '{a}至{b}', '{a}至{b}'),
  noClouds: L('No clouds', 'Sin nubes', 'Keine Wolken', '无云', '無雲'),
  noCeiling: L('None', 'Sin techo', 'Keine', '无', '無'),
  obscured: L('Sky obscured', 'Cielo oculto', 'Himmel nicht erkennbar', '天空不明', '天空不明'),
  vertical: L('vertical visibility {h}', 'visibilidad vertical {h}', 'Vertikalsicht {h}', '垂直能见度 {h}', '垂直能見度 {h}'),
  noWeather: L('No significant weather', 'Sin fenómenos', 'Keine Wettererscheinungen', '无重要天气', '無重要天氣'),
};

export const COVER_WORDS: Record<Cloud['cover'], ReturnType<typeof L>> = {
  FEW: L('Few', 'Pocas nubes', 'Gering', '少云', '少雲'),
  SCT: L('Scattered', 'Nubes dispersas', 'Aufgelockert', '疏云', '疏雲'),
  BKN: L('Broken', 'Muy nuboso', 'Durchbrochen', '多云', '多雲'),
  OVC: L('Overcast', 'Cubierto', 'Bedeckt', '阴天', '陰天'),
  OVX: L('Sky obscured', 'Cielo oculto', 'Himmel nicht erkennbar', '天空不明', '天空不明'),
};

const TYPE_WORDS = { CB: L('cumulonimbus', 'cumulonimbos', 'Cumulonimbus', '积雨云', '積雨雲'), TCU: L('towering cumulus', 'cúmulos congestos', 'Cumulus congestus', '浓积云', '濃積雲') };

/** "W 20 km/h, gusts 35", "310° 25G36 kt", "Calm", "Variable 6 km/h". */
export function windText(w: Wind | undefined, units: U, locale: string): string {
  if (!w) return '—';
  const lang = langOf(locale);
  if (w.kt === 0) return pick(W.calm, lang);
  const n = nf(locale);
  const sp = (kt: number) => (units === 'aviation' ? n.format(kt) : units === 'imperial' ? n.format(Math.round(kt * MPH_PER_KT)) : n.format(Math.round(kt * KMH_PER_KT)));
  const unit = units === 'aviation' ? 'kt' : units === 'imperial' ? 'mph' : 'km/h';
  if (units === 'aviation') {
    const dir = w.variable || w.dir === undefined ? 'VRB' : `${String(w.dir).padStart(3, '0')}°`;
    return `${dir} ${sp(w.kt)}${w.gustKt ? `G${sp(w.gustKt)}` : ''} ${unit}`;
  }
  const dir = w.variable || w.dir === undefined ? pick(W.variable, lang) : compass(w.dir, locale);
  const gust = w.gustKt ? `, ${pick(W.gusts, lang).replace('{g}', sp(w.gustKt))}` : '';
  return `${dir} ${sp(w.kt)} ${unit}${gust}`;
}

/** The directions a wind swings between, when the report gives them: "SW to NW", in aviation units "210V300". */
export function windRangeText(w: Wind | undefined, units: U, locale: string): string | undefined {
  if (!w?.range || !w.kt) return undefined;
  if (units === 'aviation') return w.range.map((d) => String(d).padStart(3, '0')).join('V');
  return pick(W.between, langOf(locale)).replace('{a}', compass(w.range[0], locale)).replace('{b}', compass(w.range[1], locale));
}

const FRACTIONS: [number, string][] = [
  [0.25, '¼'],
  [0.5, '½'],
  [0.75, '¾'],
];
/** Miles the way US reports say them: "¼", "1½", "10+". */
function miles(sm: number, plus: boolean | undefined, locale: string): string {
  if (plus) return `${nf(locale).format(sm)}+`;
  const whole = Math.floor(sm);
  const frac = FRACTIONS.find(([f]) => Math.abs(sm - whole - f) < 0.07);
  if (frac) return `${whole || ''}${frac[1]}`;
  return nf(locale, sm < 3 ? 1 : 0).format(sm);
}

/** "10 km+", "4 km", "900 m", "6+ mi", "½ SM". */
export function visibilityText(c: Pick<Conditions, 'visM' | 'visPlus' | 'visSm'>, units: U, locale: string, stationMiles = false): string {
  if (c.visM === undefined) return '—';
  if (units === 'imperial' || (units === 'aviation' && stationMiles)) {
    const sm = c.visSm ?? c.visM / 1609.344;
    return `${miles(sm, c.visPlus, locale)} ${units === 'aviation' ? 'SM' : 'mi'}`;
  }
  if (c.visPlus) return `${nf(locale).format(10)} km+`;
  if (c.visM < 1000) return `${nf(locale).format(c.visM)} m`;
  return `${nf(locale, c.visM < 5000 ? 1 : 0).format(c.visM / 1000)} km`;
}

/** A height over the airport: "1,200 ft", "350 m" (to 10 m under 300 m, else to 50 m). */
export function heightText(ft: number, units: U, locale: string): string {
  if (units === 'metric') {
    const m = ft / FT_PER_M;
    return `${nf(locale).format(Math.round(m / (m < 300 ? 10 : 50)) * (m < 300 ? 10 : 50))} m`;
  }
  return `${nf(locale).format(ft)} ft`;
}

/** The ceiling in words: "Overcast 100 ft", "Sky obscured", or what there is instead ("Few 4,700 ft", "No clouds"). */
export function ceilingText(c: Conditions, units: U, locale: string): { text: string; ceiling: boolean } {
  const lang = langOf(locale);
  const layer = c.clouds?.find((l) => l.baseFt === c.ceilingFt && (l.cover === 'BKN' || l.cover === 'OVC' || l.cover === 'OVX'));
  if (c.ceilingFt !== undefined && layer) {
    const h = heightText(c.ceilingFt, units, locale);
    const text = layer.cover === 'OVX' ? pick(W.vertical, lang).replace('{h}', h) : `${pick(COVER_WORDS[layer.cover], lang)} ${h}`;
    return { text: layer.type ? `${text} ${pick(TYPE_WORDS[layer.type], lang)}` : text, ceiling: true };
  }
  if (c.obscured) return { text: pick(W.obscured, lang), ceiling: true };
  const low = c.clouds?.[0];
  if (low) {
    const h = low.baseFt !== undefined ? ` ${heightText(low.baseFt, units, locale)}` : '';
    return { text: `${pick(COVER_WORDS[low.cover], lang)}${h}${low.type ? ` ${pick(TYPE_WORDS[low.type], lang)}` : ''}`, ceiling: false };
  }
  if (c.clear || c.cavok) return { text: c.cavok ? `${pick(W.noClouds, lang)} (CAVOK)` : pick(W.noClouds, lang), ceiling: false };
  return { text: '—', ceiling: false };
}

/** "−3 °C", "27 °F". */
export function temperatureText(c: number, units: U, locale: string): string {
  const v = units === 'imperial' ? Math.round((c * 9) / 5 + 32) : Math.round(c);
  return `${v < 0 ? '−' : ''}${nf(locale).format(Math.abs(v))} °${units === 'imperial' ? 'F' : 'C'}`;
}

/** "QNH 1035 hPa", "29.92 inHg" (imperial, or aviation at a station that says it so). */
export function pressureText(m: Pick<Metar, 'qnhHpa' | 'inHg'>, units: U, locale: string): string | undefined {
  if (m.qnhHpa === undefined) return undefined;
  if (units === 'imperial' || (units === 'aviation' && m.inHg)) return `${nf(locale, 2).format(Math.round((m.qnhHpa / HPA_PER_INHG) * 100) / 100)} inHg`;
  // Written as pilots read it: four figures, no thousands mark ("QNH 1035", not "1.035").
  return `QNH ${Math.round(m.qnhHpa)} hPa`;
}

/* ---------- present weather ---------- */

type Lang = 'en' | 'es' | 'de' | 'zh-Hans' | 'zh-Hant';
/** A phenomenon: its noun, whether it is plural, and in Chinese its light and heavy forms when they have their own. */
interface Noun {
  w: Record<Lang, string>;
  /** Spanish and German: the noun is plural (adjectives agree). */
  pl?: { es?: boolean; de?: boolean };
  zhLight?: [string, string];
  zhHeavy?: [string, string];
  /** German shower compound ("Regenschauer"). */
  deShower?: string;
}
const N = (en: string, es: string, de: string, hans: string, hant: string, more: Omit<Noun, 'w'> = {}): Noun => ({ w: { en, es, de, 'zh-Hans': hans, 'zh-Hant': hant }, ...more });

const NOUNS: Record<string, Noun> = {
  DZ: N('drizzle', 'llovizna', 'Sprühregen', '毛毛雨', '毛毛雨', { zhLight: ['小毛毛雨', '小毛毛雨'] }),
  RA: N('rain', 'lluvia', 'Regen', '雨', '雨', { zhLight: ['小雨', '小雨'], zhHeavy: ['大雨', '大雨'], deShower: 'Regenschauer' }),
  SN: N('snow', 'nieve', 'Schnee', '雪', '雪', { zhLight: ['小雪', '小雪'], zhHeavy: ['大雪', '大雪'], deShower: 'Schneeschauer' }),
  SG: N('snow grains', 'cinarra', 'Schneegriesel', '米雪', '米雪'),
  IC: N('ice crystals', 'cristales de hielo', 'Eiskristalle', '冰晶', '冰晶', { pl: { es: true, de: true } }),
  PL: N('ice pellets', 'hielo granulado', 'Eiskörner', '冰粒', '冰粒', { pl: { de: true }, deShower: 'Eiskörnerschauer' }),
  GR: N('hail', 'granizo', 'Hagel', '冰雹', '冰雹', { deShower: 'Hagelschauer' }),
  GS: N('small hail', 'granizo menudo', 'Graupel', '霰', '霰', { deShower: 'Graupelschauer' }),
  UP: N('unknown precipitation', 'precipitación desconocida', 'unbekannter Niederschlag', '未知降水', '未知降水'),
  BR: N('mist', 'neblina', 'feuchter Dunst', '轻雾', '輕霧'),
  FG: N('fog', 'niebla', 'Nebel', '雾', '霧'),
  FU: N('smoke', 'humo', 'Rauch', '烟', '煙'),
  VA: N('volcanic ash', 'ceniza volcánica', 'Vulkanasche', '火山灰', '火山灰'),
  DU: N('dust', 'polvo', 'Staub', '浮尘', '浮塵'),
  SA: N('sand', 'arena', 'Sand', '沙', '沙'),
  HZ: N('haze', 'calima', 'trockener Dunst', '霾', '霾'),
  PY: N('spray', 'rociones', 'Sprühwasser', '飞沫', '飛沫', { pl: { es: true } }),
  PO: N('dust whirls', 'remolinos de polvo', 'Staubwirbel', '尘卷风', '塵捲風', { pl: { es: true, de: true } }),
  SQ: N('squalls', 'turbonadas', 'Sturmböen', '飑', '颮', { pl: { es: true, de: true } }),
  FC: N('funnel cloud', 'nube de embudo', 'Trichterwolke', '漏斗云', '漏斗雲'),
  SS: N('sandstorm', 'tempestad de arena', 'Sandsturm', '沙暴', '沙暴'),
  DS: N('duststorm', 'tempestad de polvo', 'Staubsturm', '尘暴', '塵暴'),
};
const TORNADO = N('tornado', 'tornado', 'Tornado', '龙卷', '龍捲');
const DESCRIPTORS = ['MI', 'PR', 'BC', 'DR', 'BL', 'SH', 'TS', 'FZ'] as const;
type Descriptor = (typeof DESCRIPTORS)[number];
const DE_BLOWN: Record<string, [string, string]> = { SN: ['Schneefegen', 'Schneetreiben'], SA: ['Sandfegen', 'Sandtreiben'], DU: ['Staubfegen', 'Staubtreiben'] };

/** Splits a coded group: "+TSRA" → intensity "+", descriptor TS, phenomena [RA]. */
export function splitWeather(code: string): { intensity: '-' | '+' | 'VC' | ''; descriptor?: Descriptor; phenomena: string[] } | null {
  const m = /^(-|\+|VC)?(MI|PR|BC|DR|BL|SH|TS|FZ)?((?:[A-Z]{2})*)$/.exec(code);
  if (!m) return null;
  const phenomena = (m[3] ?? '').match(/[A-Z]{2}/g) ?? [];
  if (phenomena.some((p) => !NOUNS[p])) return null;
  if (!m[2] && !phenomena.length) return null;
  return { intensity: (m[1] ?? '') as '-' | '+' | 'VC' | '', ...(m[2] ? { descriptor: m[2] as Descriptor } : {}), phenomena };
}

const AND: Record<Lang, string> = { en: ' and ', es: ' y ', de: ' und ', 'zh-Hans': '夹', 'zh-Hant': '夾' };

/** One coded group in words, capitalised; the code itself if it isn't one the plugin knows. */
export function weatherText(code: string, locale: string): string {
  const t = weatherPhrase(code, locale);
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** One coded group in words, as it goes in the middle of a sentence ("light rain", "leichter Regen"). */
function weatherPhrase(code: string, locale: string): string {
  const lang = langOf(locale) as Lang;
  const s = splitWeather(code);
  if (!s) return code;
  const { intensity, descriptor: d, phenomena } = s;
  const nouns = d === undefined && phenomena[0] === 'FC' && intensity === '+' ? [TORNADO] : phenomena.map((p) => NOUNS[p]!);
  const zi = lang === 'zh-Hant' ? 1 : 0;
  const light = intensity === '-';
  const heavy = intensity === '+' && !(phenomena[0] === 'FC' && !d);
  const near = intensity === 'VC';
  const noun = (n: Noun) => n.w[lang];
  const joined = nouns.map(noun).join(AND[lang]);
  const plural = (lng: 'es' | 'de') => !!nouns[0]?.pl?.[lng];
  let out: string;
  switch (lang) {
    case 'en': {
      const adj = light ? 'light ' : heavy ? 'heavy ' : '';
      if (d === 'TS') out = nouns.length ? `thunderstorm with ${adj}${joined}` : `${adj}thunderstorm`;
      else if (d === 'SH') out = `${adj}${nouns.length ? `${joined} ` : ''}showers`;
      else out = `${adj}${{ MI: 'shallow ', PR: 'partial ', BC: 'patches of ', DR: 'drifting ', BL: 'blowing ', FZ: 'freezing ', '': '' }[d ?? '']}${joined}`;
      if (near) out = `${out} nearby`;
      break;
    }
    case 'es': {
      const adj = (pl: boolean) => (light ? (pl ? ' débiles' : ' débil') : heavy ? (pl ? ' fuertes' : ' fuerte') : '');
      if (d === 'TS') out = nouns.length ? `tormenta con ${joined}${adj(plural('es'))}` : `tormenta${adj(false)}`;
      else if (d === 'SH') out = `chubascos${adj(true)}${nouns.length && phenomena[0] !== 'RA' ? ` de ${joined}` : ''}`;
      else if (d === 'FZ') out = `${joined} engelante${adj(false)}`;
      else if (d === 'DR' || d === 'BL') out = `ventisca ${d === 'DR' ? 'baja' : 'alta'} de ${joined}`;
      else if (d === 'BC') out = `bancos de ${joined}`;
      else if (d === 'MI') out = `${joined} baja`;
      else if (d === 'PR') out = `${joined} parcial`;
      else out = `${joined}${adj(plural('es'))}`;
      if (near) out = `${out} en las proximidades`;
      break;
    }
    case 'de': {
      const adjNom = (pl: boolean) => (light ? (pl ? 'leichte ' : 'leichter ') : heavy ? (pl ? 'starke ' : 'starker ') : '');
      if (d === 'TS') out = nouns.length ? `Gewitter mit ${light ? 'leichtem ' : heavy ? 'starkem ' : ''}${joined}` : `${heavy ? 'starkes ' : light ? 'leichtes ' : ''}Gewitter`;
      else if (d === 'SH') out = `${adjNom(true)}${nouns.length === 1 && nouns[0]!.deShower ? nouns[0]!.deShower : nouns.length ? `Schauer (${joined})` : 'Schauer'}`;
      else if (d === 'FZ') out = `${adjNom(false)}gefrierender ${joined}`;
      else if ((d === 'DR' || d === 'BL') && phenomena.length === 1 && DE_BLOWN[phenomena[0]!]) out = DE_BLOWN[phenomena[0]!]![d === 'DR' ? 0 : 1];
      else if (d === 'BC') out = `stellenweise ${joined}`;
      else if (d === 'PR') out = `teilweise ${joined}`;
      else if (d === 'MI') out = `flacher ${joined}`;
      else if (d === 'DR' || d === 'BL') out = `${joined} (${d === 'DR' ? 'fegend' : 'treibend'})`;
      else out = `${adjNom(plural('de'))}${joined}`;
      if (near) out = `${out} in der Nähe`;
      break;
    }
    default: {
      const one = nouns.length === 1 ? nouns[0]! : undefined;
      const word = (n: Noun) => (light && n.zhLight ? n.zhLight[zi] : heavy && n.zhHeavy ? n.zhHeavy[zi] : `${light ? '弱' : heavy ? (zi ? '強' : '强') : ''}${noun(n)}`);
      const plain = one ? word(one) : `${light ? '弱' : heavy ? (zi ? '強' : '强') : ''}${joined}`;
      if (d === 'TS') out = `${zi ? '雷暴' : '雷暴'}${nouns.length ? `伴${plain}` : ''}`;
      else if (d === 'SH') {
        const base = one && (phenomena[0] === 'RA' || phenomena[0] === 'SN') ? `${zi ? '陣' : '阵'}${noun(one)}` : `${zi ? '陣性' : '阵性'}${joined || (zi ? '降水' : '降水')}`;
        out = `${light ? '小' : heavy ? (zi ? '強' : '强') : ''}${base}`;
      } else if (d === 'FZ') out = `${light ? '弱' : heavy ? (zi ? '強' : '强') : ''}${zi ? '凍' : '冻'}${joined}`;
      else if (d) out = `${{ MI: '浅', PR: '部分', BC: '散片', DR: '低吹', BL: '高吹' }[d]}${joined}`;
      else out = plain;
      if (near) out = `附近${out}`;
    }
  }
  return out;
}

/** All of it: "Light rain, mist"; for a forecast, "No significant weather" when it ends. */
export function weatherList(wx: string[] | undefined, locale: string): string | undefined {
  if (!wx) return undefined;
  if (!wx.length) return pick(W.noWeather, langOf(locale));
  const lang = langOf(locale);
  const parts = wx.map((c, i) => (i === 0 ? weatherText(c, locale) : weatherPhrase(c, locale)));
  return parts.join(lang.startsWith('zh') ? '，' : ', ');
}
