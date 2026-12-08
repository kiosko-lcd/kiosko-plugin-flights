/**
 * `flights/airport`: the weather at the user's airports, from the Aviation
 * Weather Center of the US National Weather Service (aviationweather.gov),
 * which serves every airport's reports and forecasts, worldwide, with no key.
 *
 * - The airports the user types (ICAO codes), up to four; with none, the
 *   one nearest to their place that issues reports, preferring the main ones
 *   (`priority` in the station list). To find it, the station list is asked
 *   for a box of whole degrees around the place (about 330 × 330 km): never
 *   the place itself. That list is kept 30 days, in memory and in the cache
 *   folder.
 * - Two questions a read, however many airports and widgets: the latest
 *   METAR of each (`metar?ids=…`) and its TAF (`taf?ids=…`). Every 10
 *   minutes (most stations report once an hour, some every half hour, and a
 *   SPECI when the weather changes), with the ETag of the last answer, so
 *   that an answer that hasn't changed comes back empty (304).
 * - Polite: its own User-Agent (the API asks for one), a rest when it says
 *   so (429/503), and the last answer kept when a read fails.
 */
import { createHttp, defineSource, HttpError, locationOptions, placeOf, t, type HttpClient, type Infer } from '@kiosko/sdk';
import { demoAirport } from './airport-demo.ts';
import { distanceKm } from './geo.ts';
import { L } from './i18n.ts';
import { stationsOf, type Station } from './metar.ts';
import { keep, loadCached } from './store.ts';
import { AGENT } from './version.ts';

export const AIRPORT = 'flights/airport';
export const AWC_HOST = 'aviationweather.gov';
const API = `https://${AWC_HOST}/api/data`;
export const MAX_AIRPORTS = 4;
/** The station list near a place: a month. */
export const STATIONS_KEEP_MS = 30 * 24 * 3_600_000;
/** A failed read shows the last answer for this long (its reports are as old as they say). */
export const KEEP_LAST_MS = 3 * 3_600_000;
const MAX_BYTES = 1024 * 1024;

export const airportOptions = t.object({
  airports: t.list(t.string({ placeholder: 'LEMD', maxLength: 4 }), {
    max: MAX_AIRPORTS,
    label: L('Airports', 'Aeropuertos', 'Flughäfen', '机场', '機場'),
    help: L(
      'Their ICAO codes, four letters: LEMD (Madrid), EGLL (London Heathrow), EDDB (Berlin), KJFK (New York), ZBAA (Beijing). Empty: the one nearest to your place that issues reports.',
      'Sus códigos OACI, de cuatro letras: LEMD (Madrid), EGLL (Londres-Heathrow), EDDB (Berlín), KJFK (Nueva York), ZBAA (Pekín). Vacío: el más cercano a tu lugar que da partes.',
      'Ihre ICAO-Codes, vier Buchstaben: LEMD (Madrid), EGLL (London-Heathrow), EDDB (Berlin), KJFK (New York), ZBAA (Peking). Leer: der deinem Ort nächste, der Meldungen ausgibt.',
      '机场的 ICAO 四字代码：LEMD（马德里）、EGLL（伦敦希思罗）、EDDB（柏林）、KJFK（纽约）、ZBAA（北京）。留空：离你所在位置最近、发布报文的机场。',
      '機場的 ICAO 四字代碼：LEMD（馬德里）、EGLL（倫敦希斯洛）、EDDB（柏林）、KJFK（紐約）、ZBAA（北京）。留空：離你所在位置最近、發布報文的機場。',
    ),
  }),
  ...locationOptions(),
});
export type AirportOptions = Infer<typeof airportOptions>;

export interface AirportData {
  /** In the user's order (the nearest one alone when none was typed). */
  stations: (Station & { missing?: boolean; distKm?: number })[];
  at: number;
  /** Found as the nearest to the user's place. */
  nearest?: boolean;
  /** No airport typed and no place to look near. */
  needsPlace?: boolean;
  /** No airport near the place. */
  noneNear?: boolean;
  /** The last read failed: why, in a few words; the stations are the last answer's. */
  error?: string;
  okAt?: number;
}

/** The codes typed, as the API wants them: upper case, letters and digits, no repeats. */
export function codesOf(o: Pick<AirportOptions, 'airports'>): string[] {
  const out: string[] = [];
  for (const c of o.airports ?? []) {
    const id = String(c).trim().toUpperCase();
    if (/^[A-Z0-9]{3,4}$/.test(id) && !out.includes(id)) out.push(id);
  }
  return out.slice(0, MAX_AIRPORTS);
}

/* ---------- the station nearest to the place ---------- */

interface NearStation {
  id: string;
  name: string;
  lat: number;
  lon: number;
  priority: number;
  taf: boolean;
}

type Box = [number, number, number, number];

/**
 * The box of whole degrees around a place, `r` degrees out: what is asked
 * instead of the place. Across the 180th meridian (Fiji, the Aleutians,
 * Chukotka) two boxes, one each side, so the airports over the line count too.
 */
export function boxesOf(p: { latitude: number; longitude: number }, r: number): Box[] {
  const la = Math.floor(p.latitude);
  const lo = Math.floor(p.longitude);
  const s = Math.max(-90, la - r);
  const n = Math.min(90, la + 1 + r);
  const w = lo - r;
  const e = lo + 1 + r;
  if (w < -180) return [[s, -180, n, e], [s, w + 360, n, 180]];
  if (e > 180) return [[s, w, n, 180], [s, -180, n, e - 360]];
  return [[s, w, n, e]];
}

type Near = Record<string, { stations: NearStation[]; at: number }>;

/** The stations kept in the cache folder, as far as they make sense: a broken or hand-edited file is asked again, never trusted. */
export function nearOf(kept: unknown, now: number): Near {
  const out: Near = {};
  if (!kept || typeof kept !== 'object' || Array.isArray(kept)) return out;
  for (const [key, v] of Object.entries(kept as Record<string, unknown>)) {
    const e = v as { stations?: unknown; at?: unknown } | null;
    const at = e?.at;
    // No time, or one ahead of the clock: it would never be asked again.
    if (typeof at !== 'number' || !Number.isFinite(at) || at > now + 86_400_000 || now - at > STATIONS_KEEP_MS) continue;
    if (!/^-?\d+,-?\d+,-?\d+,-?\d+$/.test(key) || !Array.isArray(e!.stations)) continue;
    const stations = (e!.stations as Partial<NearStation>[]).filter(
      (s): s is NearStation => !!s && typeof s.id === 'string' && /^[A-Z0-9]{4}$/.test(s.id) && typeof s.name === 'string' && Number.isFinite(s.lat) && Number.isFinite(s.lon) && Number.isFinite(s.priority) && typeof s.taf === 'boolean',
    );
    out[key] = { stations, at };
  }
  return out;
}

/** The station list's entries that issue METARs. */
export function parseStations(body: unknown): NearStation[] {
  const out: NearStation[] = [];
  for (const s of Array.isArray(body) ? (body as Record<string, unknown>[]) : []) {
    const id = typeof s.icaoId === 'string' ? s.icaoId : '';
    const types = Array.isArray(s.siteType) ? (s.siteType as unknown[]) : [];
    if (!/^[A-Z0-9]{4}$/.test(id) || !types.includes('METAR') || typeof s.lat !== 'number' || typeof s.lon !== 'number') continue;
    out.push({ id, name: typeof s.site === 'string' ? s.site.trim() : id, lat: s.lat, lon: s.lon, priority: typeof s.priority === 'number' ? s.priority : 9, taf: types.includes('TAF') });
  }
  return out;
}

/** Which one: the nearest, a main airport a little further before a small one, one with forecasts before one without. */
export function pickNearest(list: NearStation[], p: { latitude: number; longitude: number }): (NearStation & { distKm: number }) | undefined {
  const scored = list.map((s) => {
    const distKm = distanceKm({ lat: p.latitude, lon: p.longitude }, { lat: s.lat, lon: s.lon });
    return { ...s, distKm, score: distKm + 3 * s.priority + (s.taf ? 0 : 25) };
  });
  scored.sort((a, b) => a.score - b.score);
  const best = scored[0];
  if (!best) return undefined;
  const { score: _s, ...rest } = best;
  return rest;
}

/* ---------- reading ---------- */

let shared: HttpClient | null = null;
let near: Near | null = null;
let last: { sig: string; data: AirportData } | null = null;

/** The shared client, swapped in the tests. */
export const http = {
  get: () => (shared ??= createHttp({ agent: AGENT })),
  set: (c: HttpClient | null) => void (shared = c),
};

/** Forgets what was read (a new process, the tests). */
export function forgetAirport(): void {
  near = null;
  last = null;
}

/** Why a question failed, in a few words, with no address in them. */
export function failureOf(err: unknown): string {
  if (err instanceof HttpError) return err.retryAt ? 'asked to wait' : `HTTP ${err.status}`;
  const e = err as { name?: string; code?: string; cause?: { code?: string } };
  if (e?.name === 'TimeoutError' || e?.name === 'AbortError') return 'timed out';
  const code = e?.cause?.code ?? e?.code;
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'name not found';
  if (code === 'ECONNREFUSED') return 'refused';
  return code ?? 'no answer';
}

/** An answer of the API: JSON, or nothing (204: no reports for those codes). */
async function ask(url: string, signal?: AbortSignal): Promise<unknown> {
  const r = await http.get().text(url, { maxBytes: MAX_BYTES, ...(signal ? { signal } : {}) });
  if (r.status === 204 || !r.data.trim()) return [];
  try {
    return JSON.parse(r.data) as unknown;
  } catch {
    throw new HttpError(`not JSON from ${AWC_HOST}`, { status: r.status, url });
  }
}

async function nearestTo(p: { latitude: number; longitude: number }, ctx: { cacheDir?: string; signal?: AbortSignal }, now: number) {
  near ??= nearOf(loadCached<unknown>(ctx.cacheDir, 'airports-near.json'), now);
  // The box of the place's degree and the ones round it; if there is no station in it, a wider one.
  for (const r of [1, 3]) {
    const stations: NearStation[] = [];
    for (const box of boxesOf(p, r)) {
      const key = box.join(',');
      let entry = near[key];
      if (!entry || now - entry.at > STATIONS_KEEP_MS || entry.at > now + 86_400_000) {
        entry = { stations: parseStations(await ask(`${API}/stationinfo?bbox=${key}&format=json`, ctx.signal)), at: now };
        near[key] = entry;
        for (const [k, v] of Object.entries(near)) if (now - v.at > STATIONS_KEEP_MS) delete near[k];
        keep(ctx.cacheDir, 'airports-near.json', near, now, true);
      }
      stations.push(...entry.stations);
    }
    const best = pickNearest(stations, p);
    if (best) return best;
  }
  return undefined;
}

/** One read: the airports' latest reports and forecasts. */
export async function readAirport(ctx: { options: AirportOptions; location?: { latitude: number; longitude: number; name?: string }; now: number; signal?: AbortSignal; cacheDir?: string; log?: (m: string) => void }): Promise<AirportData> {
  const { options: o, now } = ctx;
  let codes = codesOf(o);
  let nearest: (NearStation & { distKm: number }) | undefined;
  const place = codes.length ? undefined : placeOf(o, ctx.location);
  if (!codes.length) {
    if (!place) return { stations: [], at: now, needsPlace: true };
    try {
      nearest = await nearestTo(place, ctx, now);
    } catch (err) {
      ctx.log?.(`${AWC_HOST}: ${failureOf(err)}`);
      if (last?.sig.startsWith('near:')) return { ...last.data, error: failureOf(err) };
      return { stations: [], at: now, nearest: true, error: failureOf(err) };
    }
    if (!nearest) return { stations: [], at: now, nearest: true, noneNear: true };
    codes = [nearest.id];
  }
  const sig = `${nearest ? 'near:' : ''}${codes.join(',')}`;
  const ids = codes.join(',');
  const [metars, tafs] = await Promise.allSettled([ask(`${API}/metar?ids=${ids}&format=json`, ctx.signal), ask(`${API}/taf?ids=${ids}&format=json`, ctx.signal)]);
  const failed = metars.status === 'rejected' ? metars.reason : tafs.status === 'rejected' ? tafs.reason : undefined;
  if (failed !== undefined) ctx.log?.(`${AWC_HOST}: ${failureOf(failed)}`);
  const before = last?.sig === sig ? last.data : undefined;
  if (metars.status === 'rejected' && tafs.status === 'rejected') {
    if (before && before.okAt !== undefined && now - before.okAt < KEEP_LAST_MS) return { ...before, error: failureOf(failed) };
    return { stations: codes.map((id) => ({ id })), at: now, ...(nearest ? { nearest: true } : {}), error: failureOf(failed) };
  }
  const got = stationsOf(metars.status === 'fulfilled' ? metars.value : [], tafs.status === 'fulfilled' ? tafs.value : []);
  const stations = codes.map((id) => {
    const s: Station & { missing?: boolean; distKm?: number } = got.get(id) ?? { id };
    const was = before?.stations.find((x) => x.id === id);
    // Half an answer: the other half from the last one.
    if (metars.status === 'rejected' && was?.metar) s.metar = was.metar;
    if (tafs.status === 'rejected' && was?.taf) s.taf = was.taf;
    if (!s.name && nearest?.id === id) s.name = nearest.name;
    if (nearest?.id === id) s.distKm = nearest.distKm;
    if (!s.metar && !s.taf) s.missing = true;
    return s;
  });
  const data: AirportData = { stations, at: now, okAt: now, ...(nearest ? { nearest: true } : {}), ...(failed !== undefined ? { error: failureOf(failed) } : {}) };
  last = { sig, data };
  return data;
}

export const airportSource = defineSource({
  id: 'airport',
  name: L('Weather at the airport', 'El tiempo en el aeropuerto', 'Wetter am Flughafen', '机场天气', '機場天氣'),
  description: L(
    'The latest report (METAR) and forecast (TAF) of your airports, from the Aviation Weather Center (aviationweather.gov), worldwide and with no key.',
    'El último parte (METAR) y el pronóstico (TAF) de tus aeropuertos, del Aviation Weather Center (aviationweather.gov), de todo el mundo y sin clave.',
    'Die letzte Meldung (METAR) und Vorhersage (TAF) deiner Flughäfen, vom Aviation Weather Center (aviationweather.gov), weltweit und ohne Schlüssel.',
    '你的机场的最新实况报（METAR）和预报（TAF），来自美国航空天气中心（aviationweather.gov），覆盖全球，无需密钥。',
    '你的機場的最新實況報（METAR）和預報（TAF），來自美國航空天氣中心（aviationweather.gov），涵蓋全球，無需金鑰。',
  ),
  options: airportOptions,
  intervalMs: 10 * 60_000,
  minIntervalMs: 5 * 60_000,
  timeoutMs: 20_000,
  read: (ctx) => readAirport(ctx),
  choices: {
    airports: (d: AirportData) => d.stations.map((s) => ({ value: s.id, ...(s.name ? { label: `${s.id} · ${shortName(s.name)}` } : {}) })),
  },
  demo: ({ now }) => demoAirport(now),
});

/** "Munich Intl, BY, DE" → "Munich Intl"; "Madrid/Barajas Arpt" → "Madrid/Barajas". */
export function shortName(name: string): string {
  return name.split(',')[0]!.replace(/\s+(Arpt|Airport|Aerodrome)$/i, '').trim();
}
