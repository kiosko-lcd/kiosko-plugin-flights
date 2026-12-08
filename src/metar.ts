/**
 * An airport's weather as aviationweather.gov's Data API gives it (JSON):
 * the observation (METAR, or SPECI between them) and the forecast (TAF),
 * turned into what the widget says: wind, visibility, ceiling, weather and
 * the flight category.
 *
 * Flight categories, as the US National Weather Service colours them
 * (ceiling = the lowest broken, overcast or obscured layer):
 *
 *   LIFR  ceiling under 500 ft, or visibility under 1 statute mile
 *   IFR   ceiling 500 to under 1,000 ft, or visibility 1 to under 3 miles
 *   MVFR  ceiling 1,000 to 3,000 ft, or visibility 3 to 5 miles
 *   VFR   above both
 *
 * The API gives the category of each METAR (`fltCat`) but not of the TAF's
 * periods: those are worked out here with the same rule (the tests check it
 * gives the API's on every recorded METAR).
 *
 * The API's quirks, as found on 8 December 2026: visibility comes in
 * statute miles ("6+" for 9999 m or CAVOK, "10+" for 10SM), `vertVis` in
 * hundreds of feet where the docs say feet (the cloud layer `OVX` has the
 * height in feet), CB and TCU are left out of the layers (they are read
 * from the report itself), and in a TAF the change groups TEMPO and PROB
 * carry only what changes (the rest is null, or "" for visibility), while
 * BECMG carries everything.
 */

export type Category = 'VFR' | 'MVFR' | 'IFR' | 'LIFR';
export const CATEGORY_RANK: Record<Category, number> = { VFR: 0, MVFR: 1, IFR: 2, LIFR: 3 };
export const CATEGORIES: readonly Category[] = ['VFR', 'MVFR', 'IFR', 'LIFR'];

export type Cover = 'FEW' | 'SCT' | 'BKN' | 'OVC' | 'OVX';

export interface Cloud {
  cover: Cover;
  /** Feet over the airport; none for a sky obscured with no height given (VV///). */
  baseFt?: number;
  /** Cumulonimbus or towering cumulus. */
  type?: 'CB' | 'TCU';
}

export interface Wind {
  /** Where it blows from, degrees true; none when variable or calm. */
  dir?: number;
  variable?: boolean;
  kt: number;
  gustKt?: number;
  /** Varying between these directions ("210V300"). */
  range?: [number, number];
}

/** What a report or a forecast period says; in a TEMPO or PROB period, only what changes. */
export interface Conditions {
  wind?: Wind;
  /** Metres, rounded to the steps reports use (50 m, 100 m, 1 km). */
  visM?: number;
  /** "Or more": 10 km or more (9999, CAVOK, 6+ or 10+ miles). */
  visPlus?: boolean;
  /** Statute miles, as the API gives them (for the US stations' own way of saying it). */
  visSm?: number;
  /** Cloud layers, lowest first. */
  clouds?: Cloud[];
  /** No cloud worth reporting (SKC, CLR, NSC, NCD, CAVOK). */
  clear?: boolean;
  cavok?: boolean;
  /** Sky obscured, with no height (VV///). */
  obscured?: boolean;
  /** The lowest broken, overcast or obscured layer, feet. */
  ceilingFt?: number;
  /** Present weather, as coded ("-SHRA", "FZFG"); empty: none (NSW in a forecast). */
  wx?: string[];
  category?: Category;
}

export interface Metar extends Conditions {
  at: number;
  raw: string;
  speci?: boolean;
  tempC?: number;
  dewC?: number;
  qnhHpa?: number;
  /** The station gives its altimeter setting in inches of mercury (A2992). */
  inHg?: boolean;
  /** The station gives visibility in statute miles (10SM). */
  miles?: boolean;
}

export type Change = 'base' | 'FM' | 'BECMG' | 'TEMPO' | 'PROB';

export interface TafPeriod extends Conditions {
  change: Change;
  /** PROB30, PROB40. */
  prob?: number;
  from: number;
  to: number;
  /** BECMG: by when the change is complete (it starts at `from`). */
  becAt?: number;
}

export interface Taf {
  issued: number;
  from: number;
  to: number;
  raw: string;
  periods: TafPeriod[];
  amended?: boolean;
  corrected?: boolean;
  /** The forecast gives visibility in statute miles (P6SM). */
  miles?: boolean;
}

export interface Station {
  /** ICAO code. */
  id: string;
  name?: string;
  lat?: number;
  lon?: number;
  elevM?: number;
  metar?: Metar;
  taf?: Taf;
}

/* ---------- small readers ---------- */

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const M_PER_SM = 1609.344;

/** Metres as a report would give them: to 50 m under 800 m, to 100 m under 5 km, to the km above. */
export function roundVisibility(m: number): number {
  const step = m < 800 ? 50 : m < 5000 ? 100 : 1000;
  return Math.round(m / step) * step;
}

/** The API's visibility (miles, a number or "6+" / "10+"; "" or null: not given). */
export function visibilityOf(v: unknown): Pick<Conditions, 'visM' | 'visPlus' | 'visSm'> {
  if (v === null || v === undefined || v === '') return {};
  const plus = typeof v === 'string' && v.trim().endsWith('+');
  const sm = typeof v === 'number' ? v : Number.parseFloat(String(v));
  if (!Number.isFinite(sm)) return {};
  if (plus) return { visSm: sm, visM: 10_000, visPlus: true };
  return { visSm: sm, visM: roundVisibility(sm * M_PER_SM) };
}

const COVERS = new Set(['FEW', 'SCT', 'BKN', 'OVC', 'OVX']);
const CLEAR = new Set(['SKC', 'CLR', 'NSC', 'NCD', 'CAVOK']);

/** Cloud layers of the API, with CB/TCU marked from the report's own groups ("FEW015CB"). */
export function cloudsOf(list: unknown, raw = ''): Pick<Conditions, 'clouds' | 'clear' | 'obscured' | 'ceilingFt'> {
  const layers: Cloud[] = [];
  let clear = false;
  let obscured = false;
  const marks = [...raw.matchAll(/\b(FEW|SCT|BKN|OVC)(\d{3})(CB|TCU)\b/g)].map((m) => ({ cover: m[1], baseFt: Number(m[2]) * 100, type: m[3] as 'CB' | 'TCU' }));
  for (const c of Array.isArray(list) ? (list as Record<string, unknown>[]) : []) {
    const cover = str(c.cover);
    if (!cover) continue;
    if (CLEAR.has(cover)) {
      clear = true;
      continue;
    }
    if (!COVERS.has(cover)) continue;
    const baseFt = num(c.base);
    if (cover === 'OVX' && baseFt === undefined) obscured = true;
    const type = str(c.type) === 'CB' || str(c.type) === 'TCU' ? (str(c.type) as 'CB' | 'TCU') : marks.find((m) => m.cover === cover && m.baseFt === baseFt)?.type;
    layers.push({ cover: cover as Cover, ...(baseFt !== undefined ? { baseFt } : {}), ...(type ? { type } : {}) });
  }
  layers.sort((a, b) => (a.baseFt ?? 0) - (b.baseFt ?? 0));
  const ceilings = layers.filter((l) => (l.cover === 'BKN' || l.cover === 'OVC' || l.cover === 'OVX') && l.baseFt !== undefined).map((l) => l.baseFt!);
  return {
    ...(layers.length ? { clouds: layers } : {}),
    ...(clear && !layers.length ? { clear: true } : {}),
    ...(obscured ? { obscured: true } : {}),
    ...(ceilings.length ? { ceilingFt: Math.min(...ceilings) } : {}),
  };
}

/** The API's wind: direction (degrees or "VRB"), speed and gust in knots; the range from the report. */
export function windOf(dir: unknown, speed: unknown, gust: unknown, raw = ''): Wind | undefined {
  const kt = num(speed);
  if (kt === undefined) return undefined;
  const g = num(gust);
  const variable = dir === 'VRB';
  const d = num(dir);
  // Right after the wind group ("27010KT 240V300"), never elsewhere: "CIG 005V010" in the remarks is the ceiling's.
  const range = /(?:^|\s)(?:VRB|\d{3})\d{2,3}(?:G\d{2,3})?(?:KT|MPS|KMH)\s+(\d{3})V(\d{3})(?=\s|$)/.exec(raw);
  return {
    kt,
    ...(variable ? { variable: true } : d !== undefined && kt > 0 ? { dir: d } : {}),
    ...(g !== undefined && g > kt ? { gustKt: g } : {}),
    ...(range && kt > 0 ? { range: [Number(range[1]), Number(range[2])] as [number, number] } : {}),
  };
}

/** Coded weather in tokens ("-SN -RA BR" → ["-SN", "-RA", "BR"]); "NSW" → none. */
export function weatherOf(v: unknown): string[] | undefined {
  const s = str(v);
  if (!s) return undefined;
  const tokens = s.split(/\s+/).filter((t) => t && !/^\/+$/.test(t));
  return tokens.includes('NSW') ? [] : tokens;
}

/** The flight category of what is known; none without a visibility (a report with its sensors out). */
export function categoryOf(c: Pick<Conditions, 'visSm' | 'visPlus' | 'ceilingFt'>): Category | undefined {
  if (c.visSm === undefined) return undefined;
  const vis = c.visSm;
  const ceil = c.ceilingFt ?? Infinity;
  if (ceil < 500 || vis < 1) return 'LIFR';
  if (ceil < 1000 || vis < 3) return 'IFR';
  if (ceil <= 3000 || vis <= 5) return 'MVFR';
  return 'VFR';
}

export const worse = (a: Category | undefined, b: Category | undefined): Category | undefined => (a === undefined ? b : b === undefined ? a : CATEGORY_RANK[a] >= CATEGORY_RANK[b] ? a : b);

/* ---------- METAR ---------- */

/** One METAR of the API's JSON; null if it isn't one. */
export function parseMetar(m: Record<string, unknown>): { id: string; name?: string; lat?: number; lon?: number; elevM?: number; metar: Metar } | null {
  const id = str(m.icaoId);
  const raw = str(m.rawOb);
  const obs = num(m.obsTime);
  if (!id || !raw || obs === undefined) return null;
  const cover = str(m.cover);
  const clouds = cloudsOf(m.clouds, raw);
  if (cover === 'OVX' && !clouds.clouds?.some((c) => c.cover === 'OVX')) clouds.obscured = true;
  const cavok = cover === 'CAVOK' || /\sCAVOK\s/.test(` ${raw} `);
  const wind = windOf(m.wdir, m.wspd, m.wgst, raw);
  const wx = weatherOf(m.wxString);
  const fc = str(m.fltCat);
  const vis = visibilityOf(m.visib);
  const conditions: Conditions = {
    ...(wind ? { wind } : {}),
    ...vis,
    ...clouds,
    ...(cavok ? { cavok: true, clear: true } : {}),
    ...(wx?.length ? { wx } : {}),
  };
  const category = fc && fc in CATEGORY_RANK ? (fc as Category) : categoryOf(conditions);
  const temp = num(m.temp);
  const dew = num(m.dewp);
  const qnh = num(m.altim);
  return {
    id,
    ...(str(m.name) ? { name: str(m.name) } : {}),
    ...(num(m.lat) !== undefined ? { lat: num(m.lat) } : {}),
    ...(num(m.lon) !== undefined ? { lon: num(m.lon) } : {}),
    ...(num(m.elev) !== undefined ? { elevM: num(m.elev) } : {}),
    metar: {
      ...conditions,
      ...(category ? { category } : {}),
      at: obs * 1000,
      raw,
      ...(str(m.metarType) === 'SPECI' ? { speci: true } : {}),
      ...(temp !== undefined ? { tempC: temp } : {}),
      ...(dew !== undefined ? { dewC: dew } : {}),
      ...(qnh !== undefined ? { qnhHpa: qnh } : {}),
      ...(/\sA\d{4}\b/.test(raw) ? { inHg: true } : {}),
      ...(/\d(SM)\b/.test(raw) ? { miles: true } : {}),
    },
  };
}

/* ---------- TAF ---------- */

function parsePeriod(p: Record<string, unknown>): TafPeriod | null {
  const from = num(p.timeFrom);
  const to = num(p.timeTo);
  if (from === undefined || to === undefined || to <= from) return null;
  const fc = str(p.fcstChange);
  const prob = num(p.probability);
  const change: Change = fc === 'FM' || fc === 'BECMG' || fc === 'TEMPO' || fc === 'PROB' ? fc : 'base';
  const notDecoded = str(p.notDecoded) ?? '';
  const clouds = cloudsOf(p.clouds);
  if (/\bVV\/\/\//.test(notDecoded) && !clouds.clouds?.length) clouds.obscured = true;
  // A change group that gives no clouds keeps those it had; a full one (base, FM, BECMG) with none says nothing either.
  const hasClouds = !!(clouds.clouds?.length || clouds.clear || clouds.obscured);
  const wind = windOf(p.wdir, p.wspd, p.wgst);
  const wx = weatherOf(p.wxString);
  const bec = num(p.timeBec);
  return {
    change,
    ...(prob !== undefined ? { prob } : {}),
    from: from * 1000,
    to: to * 1000,
    ...(change === 'BECMG' && bec !== undefined && bec > from ? { becAt: bec * 1000 } : {}),
    ...(wind ? { wind } : {}),
    ...visibilityOf(p.visib),
    ...(hasClouds ? clouds : {}),
    ...(wx ? { wx } : {}),
  };
}

/** One TAF of the API's JSON; null if it isn't one. */
export function parseTaf(t: Record<string, unknown>): { id: string; name?: string; taf: Taf } | null {
  const id = str(t.icaoId);
  const raw = str(t.rawTAF);
  const from = num(t.validTimeFrom);
  const to = num(t.validTimeTo);
  const issued = Date.parse(str(t.issueTime) ?? '');
  if (!id || !raw || from === undefined || to === undefined || !Number.isFinite(issued)) return null;
  const periods = (Array.isArray(t.fcsts) ? (t.fcsts as Record<string, unknown>[]) : []).map(parsePeriod).filter((p): p is TafPeriod => !!p);
  return {
    id,
    ...(str(t.name) ? { name: str(t.name) } : {}),
    taf: {
      issued,
      from: from * 1000,
      to: to * 1000,
      raw,
      periods,
      ...(/^TAF\s+AMD\b/.test(raw) ? { amended: true } : {}),
      ...(/^TAF\s+COR\b/.test(raw) ? { corrected: true } : {}),
      // "P6SM", "2SM", "1 1/2SM", "1/2SM", "M1/4SM": any of them, as in the reports.
      ...(/\dSM\b/.test(raw) ? { miles: true } : {}),
    },
  };
}

/** The API's answers to `metar?ids=…` and `taf?ids=…` as stations: the newest report and forecast of each. */
export function stationsOf(metars: unknown, tafs: unknown): Map<string, Station> {
  const out = new Map<string, Station>();
  const at = (id: string) => out.get(id) ?? (out.set(id, { id }), out.get(id)!);
  for (const m of Array.isArray(metars) ? (metars as Record<string, unknown>[]) : []) {
    const r = parseMetar(m);
    if (!r) continue;
    const s = at(r.id);
    if (s.metar && s.metar.at >= r.metar.at) continue;
    Object.assign(s, { ...r, id: r.id });
  }
  for (const t of Array.isArray(tafs) ? (tafs as Record<string, unknown>[]) : []) {
    const r = parseTaf(t);
    if (!r) continue;
    const s = at(r.id);
    if (s.taf && s.taf.issued >= r.taf.issued) continue;
    s.taf = r.taf;
    if (!s.name && r.name) s.name = r.name;
  }
  return out;
}

/* ---------- the forecast as a line of time ---------- */

/** A stretch of the prevailing forecast: what to expect, unless a temporary change says otherwise. */
export interface Stretch {
  from: number;
  to: number;
  conditions: Conditions;
  category?: Category;
  change: 'base' | 'FM' | 'BECMG';
  /** A BECMG on its way: the category is the worse of before and after. */
  becoming?: boolean;
}

/** A temporary change (TEMPO) or a possible one (PROB), over what prevails when it starts. */
export interface Spell {
  from: number;
  to: number;
  /** What changes, over what prevails. */
  changes: Conditions;
  /** All of it, what changes laid over what prevails. */
  conditions: Conditions;
  category?: Category;
  change: 'TEMPO' | 'PROB';
  prob?: number;
}

const defined = <T extends object>(o: T): Partial<T> => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;

/** What a change group's fields leave as they were: the visibility trio and the cloud quartet go together. */
function over(base: Conditions, change: Conditions): Conditions {
  const c = { ...base };
  if (change.wind) c.wind = change.wind;
  if (change.visM !== undefined) {
    delete c.visPlus;
    Object.assign(c, defined({ visM: change.visM, visPlus: change.visPlus, visSm: change.visSm }));
  }
  if (change.clouds || change.clear || change.obscured) {
    for (const k of ['clouds', 'clear', 'obscured', 'ceilingFt', 'cavok'] as const) delete c[k];
    Object.assign(c, defined({ clouds: change.clouds, clear: change.clear, obscured: change.obscured, ceilingFt: change.ceilingFt }));
  }
  if (change.wx) c.wx = change.wx;
  return c;
}

/**
 * The forecast as stretches of prevailing weather (each from the base, an FM
 * or a BECMG; while a BECMG is on its way, the worse of before and after) and
 * spells of temporary or possible changes, each laid over what prevails when
 * it starts.
 */
export function forecastLine(taf: Taf): { stretches: Stretch[]; spells: Spell[] } {
  const stretches: Stretch[] = [];
  const main = taf.periods.filter((p) => p.change === 'base' || p.change === 'FM' || p.change === 'BECMG').sort((a, b) => a.from - b.from);
  let before: Conditions | undefined;
  for (const p of main) {
    const conditions = before && p.change !== 'FM' ? over(before, p) : stripPeriod(p);
    const category = categoryOf(conditions);
    const change = p.change as Stretch['change'];
    if (p.becAt && p.becAt < p.to && before) {
      stretches.push({ from: p.from, to: p.becAt, conditions, ...defined({ category: worse(categoryOf(before), category) }), change, becoming: true });
      stretches.push({ from: p.becAt, to: p.to, conditions, ...defined({ category }), change });
    } else {
      stretches.push({ from: p.from, to: p.to, conditions, ...defined({ category }), change });
    }
    before = conditions;
  }
  const prevailing = (t: number) => stretches.find((s) => s.from <= t && t < s.to) ?? stretches[0];
  const spells: Spell[] = taf.periods
    .filter((p) => p.change === 'TEMPO' || p.change === 'PROB')
    .map((p) => {
      const changes = stripPeriod(p);
      const conditions = over(prevailing(p.from)?.conditions ?? {}, changes);
      return { from: p.from, to: p.to, changes, conditions, ...defined({ category: categoryOf(conditions), prob: p.prob }), change: p.change as Spell['change'] };
    })
    .sort((a, b) => a.from - b.from);
  return { stretches, spells };
}

function stripPeriod(p: TafPeriod): Conditions {
  const { change: _c, prob: _p, from: _f, to: _t, becAt: _b, ...c } = p;
  return c;
}
