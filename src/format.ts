/**
 * How a plane is said: its altitude, speed and distance in the user's units,
 * the compass point to look at, and its airline and model in words.
 */
import { cityName } from './cities.ts';
import { compassIndex, KM_PER_NM } from './geo.ts';
import { L, langOf, LOCALES, pick } from './i18n.ts';
import { AIRLINES, TYPES } from './tables.ts';
import type { Plane, Units } from './types.ts';

export const FT_PER_M = 3.28084;
const KM_PER_MI = 1.609344;
const KMH_PER_KT = 1.852;

/** The units the user's language usually has: feet and miles in English, metres elsewhere. */
export function unitsFor(units: Units | undefined, locale: string): Exclude<Units, 'auto'> {
  if (units && units !== 'auto') return units;
  return langOf(locale) === 'en' ? 'imperial' : 'metric';
}

const nf = (locale: string, digits = 0) => new Intl.NumberFormat(LOCALES[langOf(locale)] ?? 'en', { maximumFractionDigits: digits, minimumFractionDigits: 0 });

/** "3.000 m" / "9,800 ft": rounded to 50 m or 100 ft, as one would say it. */
export function altitude(ft: number | undefined, units: Exclude<Units, 'auto'>, locale: string, ground = false): string {
  if (ground) return pick(L('on the ground', 'en tierra', 'am Boden', '在地面', '在地面'), langOf(locale));
  if (ft === undefined) return '—';
  if (units === 'metric') return `${nf(locale).format(Math.round(ft / FT_PER_M / 50) * 50)} m`;
  return `${nf(locale).format(Math.round(ft / 100) * 100)} ft`;
}

/** Short, for the radar's labels: "2900 m" (to 50 m, as the other widgets), "9.8k ft" / "35k ft". */
export function altitudeShort(ft: number | undefined, units: Exclude<Units, 'auto'>, locale: string): string {
  if (ft === undefined) return '';
  if (units === 'metric') return `${nf(locale).format(Math.round(ft / FT_PER_M / 50) * 50)} m`;
  const k = ft / 1000;
  return `${nf(locale, k < 10 ? 1 : 0).format(k < 10 ? Math.round(k * 10) / 10 : Math.round(k))}k ft`;
}

export function speed(kt: number | undefined, units: Exclude<Units, 'auto'>, locale: string): string {
  if (kt === undefined) return '—';
  if (units === 'aviation') return `${nf(locale).format(Math.round(kt))} kt`;
  if (units === 'imperial') return `${nf(locale).format(Math.round((kt * KMH_PER_KT) / KM_PER_MI / 5) * 5)} mph`;
  return `${nf(locale).format(Math.round((kt * KMH_PER_KT) / 5) * 5)} km/h`;
}

export function distance(km: number, units: Exclude<Units, 'auto'>, locale: string): string {
  const [v, u] = units === 'aviation' ? [km / KM_PER_NM, 'NM'] : units === 'imperial' ? [km / KM_PER_MI, 'mi'] : [km, 'km'];
  return `${nf(locale, v < 10 ? 1 : 0).format(v < 10 ? Math.round(v * 10) / 10 : Math.round(v))} ${u}`;
}

const POINTS: Record<string, string[]> = {
  en: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'],
  es: ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'],
  de: ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'],
  'zh-Hans': ['北', '东北', '东', '东南', '南', '西南', '西', '西北'],
  'zh-Hant': ['北', '東北', '東', '東南', '南', '西南', '西', '西北'],
};

/** "NE", "SO", "东北": the compass point of a bearing in the user's language. */
export const compass = (bearing: number, locale: string) => POINTS[langOf(locale)]![compassIndex(bearing)]!;

const WHERE = L('{d} {p}', '{d} al {p}', '{d} {p}', '{p}方 {d}', '{p}方 {d}');
/** "4 km NE", "4 km al NE", "东北方 4 km". */
export const whereFrom = (km: number, bearing: number, units: Exclude<Units, 'auto'>, locale: string) =>
  pick(WHERE, langOf(locale)).replace('{d}', distance(km, units, locale)).replace('{p}', compass(bearing, locale));

const LOOK = L('look {p}', 'mira al {p}', 'Blick nach {p}', '看向{p}方', '看向{p}方');
/** "look NE": which way to look from home. */
export const lookTo = (bearing: number, locale: string) => pick(LOOK, langOf(locale)).replace('{p}', compass(bearing, locale));

/** The airline of a callsign ("RYR37DK" → "Ryanair"), or the operator the feed says; nothing for a registration callsign. */
export function airlineOf(p: Pick<Plane, 'callsign' | 'operator'>): string | undefined {
  const code = p.callsign && /^[A-Z]{3}[0-9]/.test(p.callsign) ? p.callsign.slice(0, 3) : undefined;
  return (code && AIRLINES[code]) || p.operator || undefined;
}

/** "Boeing 737-800"; the feed's own words when it has them and the table doesn't; else the code. */
export function modelOf(p: Pick<Plane, 'type' | 'desc'>): string | undefined {
  if (p.type && TYPES[p.type]) return TYPES[p.type];
  if (p.desc) return p.desc.replace(/\b([A-Z])([A-Z]+)\b/g, (_, a: string, b: string) => a + b.toLowerCase());
  return p.type;
}

/** What to call it: its callsign, else its registration, else its address. */
export const nameOf = (p: Pick<Plane, 'callsign' | 'reg' | 'hex'>) => p.callsign ?? p.reg ?? p.hex.toUpperCase();

/** A helicopter, by its emitter category (A7) or the table. */
export const isRotorcraft = (p: Pick<Plane, 'category' | 'type'>) => p.category === 'A7' || /^(EC\d\d|AS\d\d|A1[0-6]9|A139|H160|S76|S92|B412|NH90|EH10|R44|R22)$/.test(p.type ?? '');

/** Whether it is going up (1), down (-1) or level (0): more than 300 ft a minute either way. */
export const trend = (p: Pick<Plane, 'vrateFpm'>) => (p.vrateFpm === undefined ? 0 : p.vrateFpm > 300 ? 1 : p.vrateFpm < -300 ? -1 : 0);

/** "MAD → ALC" short, "Madrid → Alicante" long, the towns in the user's language ("Roma", "Rom", "罗马"). */
export function routeText(p: Pick<Plane, 'route'>, long: boolean, locale: string): string | undefined {
  const r = p.route;
  if (!r) return undefined;
  return long ? `${cityName(r.from.city, locale)} → ${cityName(r.to.city, locale)}` : `${r.from.iata ?? r.from.icao} → ${r.to.iata ?? r.to.icao}`;
}

/** Emergency codes: 7500 hijack, 7600 radio failure, 7700 emergency. */
export const EMERGENCY_SQUAWKS = ['7500', '7600', '7700'];
export const SQUAWK_TEXT: Record<string, ReturnType<typeof L>> = {
  '7700': L('declares an emergency', 'declara emergencia', 'meldet einen Notfall', '宣布紧急情况', '宣布緊急情況'),
  '7600': L('has lost its radio', 'sin radio', 'hat Funkausfall', '无线电失效', '無線電失效'),
  '7500': L('signals unlawful interference', 'señala interferencia ilícita', 'meldet eine Entführung', '发出非法干扰信号', '發出非法干擾信號'),
};
