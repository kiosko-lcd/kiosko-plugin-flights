/**
 * `flights/airport`: the weather at an airport, decoded and readable from
 * across the room. Its flight category big and in colour (VFR green, MVFR
 * blue, IFR red, LIFR magenta: the theme's ok, info and alert, and the last
 * two blended), always written too, so that it reads in grey on an e-ink
 * Kindle and to anyone who doesn't tell red from green. Then the wind, the
 * visibility, the ceiling, the weather, temperature and pressure, and how
 * old the report is.
 *
 * Below, the forecast (TAF) as a line of time coloured by category, with
 * its temporary and possible changes over it, and, room allowing, the
 * changes in words. Wide bars put the forecast at the side.
 *
 * Several airports in the source: the widget shows the one its option says
 * (the first by default), and on a touch screen a tap brings the next.
 */
import * as sdk from '@kiosko/sdk';
import { defineWidget, t, type Graphics, type RenderContext, type Theme } from '@kiosko/sdk';
import { demoAirport } from './airport-demo.ts';
import { AIRPORT, AWC_HOST, shortName, type AirportData } from './airport-source.ts';
import { fit, measure, mix, text } from './draw.ts';
import { unitsFor } from './format.ts';
import { fill, L } from './i18n.ts';
import { forecastLine, type Category, type Conditions, type Spell, type Station, type Stretch } from './metar.ts';
import { CATEGORY_WORDS, ceilingText, pressureText, temperatureText, visibilityText, W, weatherList, windRangeText, windText } from './metar-words.ts';
import { unitsOption } from './watch.ts';

const can = (c: string) => !!(sdk as { hasCapability?: (c: string) => boolean }).hasCapability?.(c);

const options = t.object({
  airport: t.string({
    placeholder: 'LEMD',
    maxLength: 4,
    choices: { source: AIRPORT, list: 'airports' },
    label: L('Airport', 'Aeropuerto', 'Flughafen', '机场', '機場'),
    help: L(
      'One of the source’s (Settings → Data sources → Weather at the airport). Empty: the first.',
      'Uno de los de la fuente (Ajustes → Fuentes de datos → El tiempo en el aeropuerto). Vacío: el primero.',
      'Einer der Quelle (Einstellungen → Datenquellen → Wetter am Flughafen). Leer: der erste.',
      '数据源中的一个（设置 → 数据源 → 机场天气）。留空：第一个。',
      '資料來源中的一個（設定 → 資料來源 → 機場天氣）。留空：第一個。',
    ),
  }),
  units: unitsOption(),
  utc: t.boolean({
    label: L('Times in UTC', 'Horas en UTC', 'Zeiten in UTC', '使用 UTC 时间', '使用 UTC 時間'),
    help: L('As pilots read them (14Z). Off: your local time.', 'Como las leen los pilotos (14Z). Apagado: tu hora local.', 'Wie Piloten sie lesen (14Z). Aus: deine Ortszeit.', '飞行员习惯的写法（14Z）。关闭：使用本地时间。', '飛行員習慣的寫法（14Z）。關閉：使用本地時間。'),
  }),
  raw: t.boolean({
    label: L('Show the coded report', 'Mostrar el parte cifrado', 'Verschlüsselte Meldung zeigen', '显示原始报文', '顯示原始報文'),
    help: L('The METAR and TAF as sent, at the foot, room allowing.', 'El METAR y el TAF tal como se emiten, al pie, si hay sitio.', 'METAR und TAF, wie gesendet, unten, wenn Platz ist.', '在底部显示原样的 METAR 和 TAF（空间允许时）。', '在底部顯示原樣的 METAR 和 TAF（空間允許時）。'),
  }),
});
type Opts = sdk.Infer<typeof options>;
type View = { i: number } | undefined;
type Ctx = RenderContext<Opts, unknown>;

const T = {
  noPlace: L('Type an airport, or set your place in Settings', 'Escribe un aeropuerto o pon tu lugar en los ajustes', 'Gib einen Flughafen an oder lege deinen Ort fest', '请填写机场，或在设置中设定你的位置', '請填寫機場，或在設定中設定你的位置'),
  noneNear: L('No airport with reports near your place', 'Ningún aeropuerto con partes cerca de tu lugar', 'Kein Flughafen mit Meldungen in deiner Nähe', '你附近没有发布报文的机场', '你附近沒有發布報文的機場'),
  missing: L('No recent reports from {id}', 'Sin partes recientes de {id}', 'Keine aktuellen Meldungen von {id}', '{id} 近期无报文', '{id} 近期無報文'),
  // The service knows airports by their four-letter ICAO code: a three-letter one (IATA, as on tickets) gets nothing.
  iata: L('{id} is a three-letter code: type the airport’s four-letter ICAO code (MAD → LEMD)', '{id} es un código de tres letras: escribe el código OACI de cuatro (MAD → LEMD)', '{id} ist ein Code mit drei Buchstaben: gib den ICAO-Code mit vier ein (MAD → LEMD)', '{id} 是三字代码：请填写机场的 ICAO 四字代码（MAD → LEMD）', '{id} 是三字代碼：請填寫機場的 ICAO 四字代碼（MAD → LEMD）'),
  noAnswer: L('No answer from {who}', 'Sin respuesta de {who}', 'Keine Antwort von {who}', '{who} 无响应', '{who} 無回應'),
  stale: L('report from {ago}', 'parte de {ago}', 'Meldung von {ago}', '报文来自{ago}', '報文來自{ago}'),
  tempDew: L('Temp. / dew point', 'Temp. / rocío', 'Temp. / Taupunkt', '气温 / 露点', '氣溫 / 露點'),
  pressure: L('Pressure', 'Presión', 'Luftdruck', '气压', '氣壓'),
  temporarily: L('Temporarily', 'Temporalmente', 'Zeitweise', '短时', '短時'),
  chance: L('{p} % chance', 'Probabilidad {p} %', 'Wahrscheinlichkeit {p} %', '{p}% 可能', '{p}% 可能'),
  becoming: L('Becoming', 'Pasando a', 'Übergang zu', '逐渐转为', '逐漸轉為'),
  forecast: L('Forecast', 'Pronóstico', 'Vorhersage', '预报', '預報'),
  noForecast: L('No forecast (TAF) for this airport', 'Este aeropuerto no da pronóstico (TAF)', 'Keine Vorhersage (TAF) für diesen Flughafen', '该机场无预报（TAF）', '該機場無預報（TAF）'),
  of: L('{i} of {n}', '{i} de {n}', '{i} von {n}', '{i}/{n}', '{i}/{n}'),
};

const dataOf = (sources: Record<string, unknown>) => sources[AIRPORT] as AirportData | undefined;
const isInk = (theme: Theme) => theme.id.startsWith('ink');

/** A category's colour, from the theme: on e-ink, greys from light (VFR) to black (LIFR). */
export function categoryColor(theme: Theme, cat: Category | undefined): string {
  const c = theme.colors;
  if (!cat) return c.inkFaint;
  if (isInk(theme)) return mix(c.bg, c.ink, { VFR: 0.25, MVFR: 0.5, IFR: 0.78, LIFR: 1 }[cat]);
  return { VFR: c.ok, MVFR: c.info, IFR: c.alert, LIFR: mix(c.alert, c.info, 0.45) }[cat];
}
/** What to write on it: the background where it is dark enough, the ink where it is light. */
const onCategory = (theme: Theme, cat: Category | undefined) => (isInk(theme) && (cat === 'VFR' || cat === 'MVFR' || !cat) ? theme.colors.ink : theme.colors.bg);

/** The station the widget shows: the one its option names, else the first; a tap moves on. */
export function stationShown(d: AirportData | undefined, airport: string, view: View): { st?: Station & { missing?: boolean }; i: number; n: number } {
  const list = d?.stations ?? [];
  if (!list.length) return { i: 0, n: 0 };
  const want = airport.trim().toUpperCase();
  const first = Math.max(0, want ? list.findIndex((s) => s.id === want) : 0);
  const i = (first + (view?.i ?? 0)) % list.length;
  return { st: list[i], i, n: list.length };
}

/* ---------- pieces ---------- */

interface Tile {
  label: string;
  value: string;
  /** A longer label, used when it fits whole (the wind with the directions it swings between). */
  labelLong?: string;
  /** Degrees the wind blows from: an arrow before the value. */
  windFrom?: number;
}

function tilesOf(ctx: Ctx, st: Station): Tile[] {
  const m = st.metar;
  if (!m) return [];
  const u = unitsFor(ctx.options.units, ctx.locale);
  const lang = ctx.locale;
  const ceil = ceilingText(m, u, lang);
  const range = windRangeText(m.wind, u, lang);
  const tiles: Tile[] = [
    { label: ctx.t(W.wind), value: windText(m.wind, u, lang), ...(range ? { labelLong: `${ctx.t(W.wind)} · ${range}` } : {}), ...(m.wind?.dir !== undefined && m.wind.kt > 0 ? { windFrom: m.wind.dir } : {}) },
    { label: ctx.t(W.visibility), value: visibilityText(m, u, lang, !!m.miles) },
    { label: ctx.t(ceil.ceiling ? W.ceiling : W.clouds), value: ceil.text },
  ];
  if (m.tempC !== undefined) tiles.push({ label: ctx.t(T.tempDew), value: `${temperatureText(m.tempC, u, lang)}${m.dewC !== undefined ? ` / ${temperatureText(m.dewC, u, lang)}` : ''}` });
  const p = pressureText(m, u, lang);
  if (p) tiles.push({ label: ctx.t(T.pressure), value: p });
  return tiles;
}

/** An arrow pointing where the wind blows to (from `from`, degrees). */
function windArrow(g: Graphics, x: number, y: number, size: number, from: number, color: string) {
  g.save();
  g.translate(x + size / 2, y - size / 2);
  g.rotate(((from + 180) * Math.PI) / 180);
  g.strokeStyle = color;
  g.fillStyle = color;
  g.lineWidth = Math.max(1.5, size * 0.13);
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(0, size * 0.42);
  g.lineTo(0, -size * 0.1);
  g.stroke();
  g.beginPath();
  g.moveTo(0, -size * 0.45);
  g.lineTo(size * 0.28, -size * 0.05);
  g.lineTo(-size * 0.28, -size * 0.05);
  g.closePath();
  g.fill();
  g.restore();
}

function badge(g: Graphics, ctx: Ctx, cat: Category | undefined, x: number, y: number, h: number): number {
  const label = cat ?? '?';
  const size = h * 0.58;
  const w = Math.max(h * 1.4, measure(g, ctx, label, size, true) + h * 0.55);
  g.fillStyle = categoryColor(ctx.theme, cat);
  g.beginPath();
  g.roundRect(x, y, w, h, Math.min(h * 0.22, 10));
  g.fill();
  text(g, ctx, label, x + w / 2, y + h / 2 + size * 0.36, { size, bold: true, color: onCategory(ctx.theme, cat), align: 'center' });
  return w;
}

function header(g: Graphics, ctx: Ctx, st: Station, x: number, y: number, w: number, size: number, pager?: string) {
  const c = ctx.theme.colors;
  const m = st.metar;
  const age = m ? `${m.speci ? 'SPECI · ' : ''}${ctx.fmt.ago(m.at, { suffix: false })}` : '';
  const old = !!m && ctx.now - m.at > 3 * 3_600_000;
  const right = [pager, age].filter(Boolean).join(' · ');
  const rw = right ? measure(g, ctx, right, size * 0.8) + size * 0.5 : 0;
  const idW = text(g, ctx, st.id, x, y, { size, bold: true, color: c.ink, maxW: w - rw });
  const name = st.name ? shortName(st.name) : '';
  if (name) text(g, ctx, name, x + idW + size * 0.45, y, { size: size * 0.8, color: c.inkDim, maxW: Math.max(0, w - rw - idW - size * 0.45) });
  if (right) text(g, ctx, right, x + w, y, { size: size * 0.8, color: old ? c.warn : c.inkFaint, align: 'right' });
}

/** The quiet note at the foot when the last read failed and what is shown is getting old. */
function footNote(ctx: Ctx, d: AirportData): string | undefined {
  if (!d.error) return undefined;
  if (!d.okAt) return fill(ctx.t(T.noAnswer), { who: AWC_HOST });
  if (ctx.now - d.okAt > 30 * 60_000) return fill(ctx.t(T.noAnswer), { who: AWC_HOST });
  return undefined;
}

/* ---------- the forecast ---------- */

function hourLabel(ctx: Ctx, at: number): string {
  if (ctx.options.utc) return `${String(new Date(at).getUTCHours()).padStart(2, '0')}Z`;
  return ctx.fmt.time(at).replace(/:00(?=\D|$)/, ctx.fmt.hour12 ? '' : ':00');
}
const timeOf = (ctx: Ctx, at: number) => (ctx.options.utc ? `${String(new Date(at).getUTCHours()).padStart(2, '0')}${String(new Date(at).getUTCMinutes()).padStart(2, '0')}Z` : ctx.fmt.time(at));
const rangeOf = (ctx: Ctx, a: number, b: number) => (ctx.options.utc ? `${timeOf(ctx, a)}–${timeOf(ctx, b)}` : ctx.fmt.range(a, b));

/** The forecast's line of time: stretches coloured by category, the temporary and possible changes over them. */
function strip(g: Graphics, ctx: Ctx, st: Station, x: number, y: number, w: number, h: number) {
  const taf = st.taf;
  if (!taf) return;
  const c = ctx.theme.colors;
  const t0 = ctx.now;
  const t1 = Math.min(taf.to, t0 + 30 * 3_600_000);
  if (t1 - t0 < 3_600_000) return;
  const { stretches, spells } = forecastLine(taf);
  const label = Math.max(8, Math.min(h * 0.3, 20));
  const band = h * 0.16;
  const tick = label * 0.35;
  const barY = y + band + h * 0.04;
  const barH = h - band - h * 0.04 - tick - label * 1.25;
  const X = (at: number) => Math.round(x + ((Math.min(t1, Math.max(t0, at)) - t0) / (t1 - t0)) * w);
  g.fillStyle = mix(c.bg, c.ink, 0.08);
  g.fillRect(x, barY, w, barH);
  // Runs of one category, each painted once (no seams between stretches alike), and named where it fits.
  const runs: { from: number; to: number; category?: Category }[] = [];
  for (const s of stretches) {
    if (s.to <= t0 || s.from >= t1) continue;
    const prev = runs.at(-1);
    if (prev && prev.category === s.category && prev.to === s.from) prev.to = s.to;
    else runs.push({ from: s.from, to: s.to, ...(s.category ? { category: s.category } : {}) });
  }
  const size = Math.min(barH * 0.62, label * 1.1);
  for (const r of runs) {
    const a = X(r.from);
    const b = X(r.to);
    g.fillStyle = categoryColor(ctx.theme, r.category);
    g.fillRect(a, barY, Math.max(1, b - a), barH);
    if (r.category && measure(g, ctx, r.category, size, true) + size < b - a) text(g, ctx, r.category, (a + b) / 2, barY + barH / 2 + size * 0.36, { size, bold: true, color: onCategory(ctx.theme, r.category), align: 'center' });
  }
  // Temporary and possible changes for the worse, over the bar; the possible ones fainter.
  const rank = (cat?: Category) => (cat ? ['VFR', 'MVFR', 'IFR', 'LIFR'].indexOf(cat) : -1);
  for (const s of spells) {
    if (s.to <= t0 || s.from >= t1) continue;
    const under = stretches.find((x) => x.from <= s.from && s.from < x.to);
    if (rank(s.category) <= rank(under?.category)) continue;
    const a = X(s.from);
    const b = X(s.to);
    g.fillStyle = s.prob ? mix(c.bg, categoryColor(ctx.theme, s.category), 0.55) : categoryColor(ctx.theme, s.category);
    g.fillRect(a, y, Math.max(1, b - a), band);
  }
  // Hours under it, as many as fit, on round hours.
  const sample = hourLabel(ctx, Date.UTC(2026, 0, 1, 18));
  const lw = measure(g, ctx, sample, label) * 1.5;
  const perHour = (w / (t1 - t0)) * 3_600_000;
  const step = [1, 2, 3, 6, 12].find((k) => perHour * k >= lw) ?? 24;
  const first = Math.ceil(t0 / 3_600_000) * 3_600_000;
  const local = (at: number) => (ctx.options.utc ? new Date(at).getUTCHours() : new Date(at).getHours());
  for (let at = first; at <= t1; at += 3_600_000) {
    if (local(at) % step !== 0) continue;
    const px = X(at);
    if (px - x < lw * 0.35 || x + w - px < lw * 0.35) continue;
    g.fillStyle = c.inkFaint;
    g.fillRect(px, barY + barH, 1, tick);
    text(g, ctx, hourLabel(ctx, at), px, y + h - label * 0.2, { size: label, color: c.inkDim, align: 'center' });
  }
}

/** What differs from `a` in `b`: the wind, the visibility, the clouds, the weather. */
function changed(a: Conditions, b: Conditions): Conditions | undefined {
  const same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y);
  const out: Conditions = {};
  if (b.wind && !same(a.wind, b.wind)) out.wind = b.wind;
  if (b.visM !== undefined && (a.visM !== b.visM || !!a.visPlus !== !!b.visPlus)) Object.assign(out, { visM: b.visM, ...(b.visPlus ? { visPlus: true } : {}), ...(b.visSm !== undefined ? { visSm: b.visSm } : {}) });
  if (!same([a.clouds, a.clear, a.obscured], [b.clouds, b.clear, b.obscured])) Object.assign(out, { ...(b.clouds ? { clouds: b.clouds } : {}), ...(b.clear ? { clear: true } : {}), ...(b.obscured ? { obscured: true } : {}), ...(b.ceilingFt !== undefined ? { ceilingFt: b.ceilingFt } : {}) });
  if (b.wx && !same(a.wx ?? [], b.wx)) out.wx = b.wx;
  return Object.keys(out).length ? out : undefined;
}

/** A forecast's conditions in a line: wind, visibility, clouds, weather. */
function summary(ctx: Ctx, c: Conditions, only?: Conditions, miles = false): string {
  const u = unitsFor(ctx.options.units, ctx.locale);
  const pick = only ?? c;
  const parts: string[] = [];
  if (pick.wind) parts.push(windText(pick.wind, u, ctx.locale));
  if (pick.visM !== undefined) parts.push(visibilityText(pick, u, ctx.locale, miles));
  if (pick.clouds || pick.clear || pick.obscured) parts.push(ceilingText(pick, u, ctx.locale).text);
  const wx = weatherList(pick.wx, ctx.locale);
  if (wx) parts.push(wx);
  return parts.join(' · ');
}

const colon = (ctx: Ctx) => (ctx.locale.toLowerCase().startsWith('zh') ? '：' : ': ');

interface Row {
  at: number;
  time: string;
  category?: Category;
  text: string;
}

/** The forecast's changes from now on, in words. */
export function changesOf(ctx: Ctx, st: Station): Row[] {
  if (!st.taf) return [];
  const { stretches, spells } = forecastLine(st.taf);
  const miles = !!(st.taf.miles || st.metar?.miles);
  const rows: Row[] = [];
  for (const s of stretches as Stretch[]) {
    // Each change once, from when it starts (a BECMG under way still to come).
    if (s.becoming || s.from <= ctx.now) continue;
    const bec = stretches.find((x) => x.becoming && x.to === s.from);
    const time = bec ? rangeOf(ctx, bec.from, s.from) : timeOf(ctx, s.from);
    // A BECMG says what changes; an FM, all of it (it starts afresh).
    const prev = stretches.filter((x) => x.to <= (bec?.from ?? s.from) && !x.becoming).at(-1);
    const what = s.change === 'BECMG' && prev ? changed(prev.conditions, s.conditions) : undefined;
    rows.push({ at: bec?.from ?? s.from, time, ...(s.category ? { category: s.category } : {}), text: `${bec ? `${ctx.t(T.becoming)}${colon(ctx)}` : ''}${summary(ctx, s.conditions, what, miles)}` });
  }
  for (const s of spells as Spell[]) {
    if (s.to <= ctx.now) continue;
    const head = s.prob ? fill(ctx.t(T.chance), { p: String(s.prob) }) : ctx.t(T.temporarily);
    rows.push({ at: s.from, time: rangeOf(ctx, s.from, s.to), ...(s.category ? { category: s.category } : {}), text: `${head}${colon(ctx)}${summary(ctx, s.conditions, s.changes, miles)}` });
  }
  return rows.filter((r) => r.text.trim()).sort((a, b) => a.at - b.at);
}

/** The changes, a row each (two lines when one isn't enough and there is room); returns the height used. */
function rowsBlock(g: Graphics, ctx: Ctx, rows: Row[], x: number, y: number, w: number, h: number, size: number): number {
  const c = ctx.theme.colors;
  const lh = size * 1.45;
  const font = { size, family: ctx.theme.fonts.sans };
  const timeW = Math.min(w * 0.36, Math.max(0, ...rows.map((r) => measure(g, ctx, r.time, size))) + size * 0.6);
  // Narrow: the time and the category on a line, the words under them.
  if (timeW >= w * 0.3) {
    let used = 0;
    for (const r of rows) {
      if (used + lh * 2 > h) break;
      const by = y + used + size * 1.05;
      const bw = r.category ? badge(g, ctx, r.category, x, by - size * 0.95, size * 1.2) + size * 0.45 : 0;
      text(g, ctx, r.time, x + bw, by, { size, color: c.inkDim, maxW: w - bw });
      const lines = ctx.kit.wrapLines(g, r.text, w, used + lh * 3 + lh * 0.3 <= h ? 2 : 1, font);
      lines.forEach((l, i) => text(g, ctx, l, x, by + lh * (i + 1), { size, color: c.ink, maxW: w }));
      used += lh * (lines.length + 1) + lh * 0.3;
    }
    return used;
  }
  let used = 0;
  for (const r of rows) {
    if (used + lh > h) break;
    const by = y + used + size * 1.05;
    const bx = x + timeW;
    const bw = r.category ? measure(g, ctx, r.category, size * 1.2 * 0.58, true) + size * 1.2 * 0.55 + size * 0.45 : 0;
    const tw = w - timeW - bw;
    const lines = ctx.kit.wrapLines(g, r.text, tw, used + lh * 2 + lh * 0.15 <= h ? 2 : 1, font);
    text(g, ctx, r.time, x, by, { size, color: c.inkDim, maxW: timeW - size * 0.4 });
    if (r.category) badge(g, ctx, r.category, bx, by - size * 0.95, size * 1.2);
    lines.forEach((l, i) => text(g, ctx, l, bx + bw, by + lh * i, { size, color: c.ink, maxW: tw }));
    used += lh * lines.length + (lines.length > 1 ? lh * 0.15 : 0);
  }
  return used;
}

function rawBlock(g: Graphics, ctx: Ctx, st: Station, x: number, y: number, w: number, h: number, size: number) {
  const c = ctx.theme.colors;
  const opts = { size, family: ctx.theme.fonts.mono };
  const lh = size * 1.3;
  const max = Math.floor(h / lh);
  if (max < 1) return;
  const lines = [...(st.metar ? ctx.kit.wrapLines(g, st.metar.raw, w, max, opts) : [])];
  if (st.taf && lines.length < max) lines.push(...ctx.kit.wrapLines(g, st.taf.raw, w, max - lines.length, opts));
  lines.forEach((l, i) => text(g, ctx, l, x, y + lh * i + size, { size, mono: true, color: c.inkFaint, maxW: w }));
}

/* ---------- layouts ---------- */

/** Badge and words: "LIFR  Low instrument / Freezing fog". */
function headline(g: Graphics, ctx: Ctx, st: Station, x: number, y: number, w: number, h: number) {
  const c = ctx.theme.colors;
  const m = st.metar;
  const cat = m?.category;
  const bw = badge(g, ctx, cat, x, y, h);
  const tx = x + bw + h * 0.35;
  const tw = w - bw - h * 0.35;
  const words = cat ? ctx.t(CATEGORY_WORDS[cat]) : '';
  const wx = weatherList(m?.wx, ctx.locale);
  if (wx) {
    const s1 = h * 0.34;
    const s2 = fit(g, ctx, wx, tw, h * 0.42, h * 0.3, true);
    text(g, ctx, words, tx, y + s1 * 1.0, { size: s1, color: c.inkDim, maxW: tw });
    text(g, ctx, wx, tx, y + h - h * 0.08, { size: s2, bold: true, color: c.ink, maxW: tw });
  } else if (words) {
    const s = fit(g, ctx, words, tw, h * 0.42, h * 0.28);
    text(g, ctx, words, tx, y + h / 2 + s * 0.36, { size: s, color: c.inkDim, maxW: tw });
  }
}

function tilesBlock(g: Graphics, ctx: Ctx, tiles: Tile[], x: number, y: number, w: number, cols: number, s: number) {
  const c = ctx.theme.colors;
  const cw = w / cols;
  const th = s * 2;
  tiles.forEach((tile, i) => {
    // A pixel in: a glyph's overhang (an em dash, a bold figure) stays in the box.
    const tx = x + 1 + (i % cols) * cw;
    const ty = y + Math.floor(i / cols) * th;
    const inner = cw - s * 0.5;
    const label = tile.labelLong && measure(g, ctx, tile.labelLong, s * 0.6) <= inner ? tile.labelLong : tile.label;
    text(g, ctx, label, tx, ty + s * 0.6, { size: s * 0.6, color: c.inkDim, maxW: inner });
    const arrow = tile.windFrom !== undefined ? s * 0.85 : 0;
    const room = inner - arrow * 1.2;
    const size = fit(g, ctx, tile.value, room, s, s * 0.62, true);
    if (arrow) windArrow(g, tx, ty + s * 1.72, arrow, tile.windFrom!, c.accent);
    text(g, ctx, tile.value, tx + arrow * 1.2, ty + s * 1.72, { size, bold: true, color: c.ink, maxW: room });
  });
}

const tileRows = (n: number, cols: number) => Math.ceil(n / cols);

function paint(g: Graphics, ctx: Ctx, st: Station & { missing?: boolean }, d: AirportData, i: number, n: number) {
  const { box } = ctx;
  const c = ctx.theme.colors;
  const pager = n > 1 ? fill(ctx.t(T.of), { i: String(i + 1), n: String(n) }) : undefined;
  const note = footNote(ctx, d);
  const tiles = tilesOf(ctx, st);
  const rows = changesOf(ctx, st);
  const wide = box.w >= 2.2 * box.h && box.w >= 520;
  const hasStrip = !!st.taf && st.taf.to - ctx.now > 3_600_000;

  // Too little to say: the station and that.
  if (st.missing || !st.metar) {
    const s = Math.max(9, Math.min(22, box.h * 0.16, box.w * 0.07));
    header(g, ctx, st, box.x, box.y + s, box.w, s, pager);
    const msg = st.missing ? fill(ctx.t(/^[A-Z]{3}$/.test(st.id) ? T.iata : T.missing), { id: st.id }) : (note ?? fill(ctx.t(T.missing), { id: st.id }));
    const size = s * 0.85;
    const room = Math.max(1, Math.min(3, Math.floor((box.h - s * 1.6) / (size * 1.3))));
    const lines = ctx.kit.wrapLines(g, msg, box.w, room, { size, family: ctx.theme.fonts.sans });
    lines.forEach((l, k) => text(g, ctx, l, box.x + box.w / 2, box.y + box.h / 2 + s * 0.6 + size * 1.3 * (k - (lines.length - 1) / 2), { size, color: c.inkDim, align: 'center', maxW: box.w }));
    return;
  }

  const footS = note ? Math.max(8, Math.min(13, box.h * 0.05)) : 0;
  const H = box.h - (note ? footS * 1.5 : 0);
  if (note) text(g, ctx, note, box.x, box.y + box.h - footS * 0.3, { size: footS, color: c.warn, maxW: box.w });

  // A low bar: the station and its category with the essentials in a line at the left, the forecast's line of time at the right.
  if (box.h < 160 && box.w >= 4 * box.h) {
    const s = Math.max(9, Math.min(H / 3.4, 30));
    const u = unitsFor(ctx.options.units, ctx.locale);
    const m = st.metar;
    const hasTaf = hasStrip && box.w >= 7 * box.h;
    const leftW = hasTaf ? Math.min(box.w * 0.55, Math.max(box.w - 40 * s, box.w * 0.4)) : box.w;
    header(g, ctx, st, box.x, box.y + s, leftW, s * 0.9, pager);
    const bh = Math.min(s * 1.5, H - s * 1.4);
    const by = box.y + s * 1.35;
    const bw = badge(g, ctx, m.category, box.x, by, bh);
    const facts = [windText(m.wind, u, ctx.locale), visibilityText(m, u, ctx.locale, !!m.miles), ceilingText(m, u, ctx.locale).text, weatherList(m.wx, ctx.locale), m.tempC !== undefined ? temperatureText(m.tempC, u, ctx.locale) : undefined, pressureText(m, u, ctx.locale)].filter(Boolean).join(' · ');
    const lw = leftW - bw - s * 0.5;
    const ls = fit(g, ctx, facts, lw, s * 0.95, s * 0.6);
    text(g, ctx, facts, box.x + bw + s * 0.5, by + bh / 2 + ls * 0.36, { size: ls, color: c.ink, maxW: lw });
    if (hasTaf) {
      const gap = s;
      strip(g, ctx, st, box.x + leftW + gap, box.y + H * 0.08, box.w - leftW - gap, H * 0.88);
    }
    return;
  }

  // Small tiles: the station and its category on a line, then the essentials joined.
  if (box.h < 120 || (box.w < 230 && box.h < 220)) {
    const s = Math.max(9, Math.min(H / 3.6, box.w / 11));
    header(g, ctx, st, box.x, box.y + s, box.w, s * 0.9, pager);
    const u = unitsFor(ctx.options.units, ctx.locale);
    const m = st.metar;
    const bh = s * 1.15;
    const by = box.y + s * 1.45;
    const third = by + bh + s * 1.2 <= box.y + H;
    const ceil = ceilingText(m, u, ctx.locale).text;
    const line2 = [windText(m.wind, u, ctx.locale), visibilityText(m, u, ctx.locale, !!m.miles), ...(third ? [] : [ceil])].join(' · ');
    const bw = badge(g, ctx, m.category, box.x, by, bh);
    const lw = box.w - bw - s * 0.4;
    const ls = fit(g, ctx, line2, lw, s * 0.85, s * 0.6);
    text(g, ctx, line2, box.x + bw + s * 0.4, by + bh / 2 + ls * 0.36, { size: ls, color: c.ink, maxW: lw });
    if (third) {
      const line3 = [ceil, weatherList(m.wx, ctx.locale)].filter(Boolean).join(' · ');
      text(g, ctx, line3, box.x, by + bh + s * 1.05, { size: fit(g, ctx, line3, box.w, s * 0.8, s * 0.6), color: c.inkDim, maxW: box.w });
    }
    return;
  }

  // The left part (all of it when not wide): header, headline, tiles; the forecast under it or at its side.
  const leftW = wide ? Math.min(box.w * 0.5, Math.max(box.h * 1.7, 420)) : box.w;
  const gap = wide ? Math.max(12, box.w * 0.02) : 0;
  const rightX = box.x + leftW + gap;
  const rightW = box.w - leftW - gap;
  const colsFor = (w: number, s: number) => (w >= s * 21 ? 3 : w >= s * 13 ? 2 : 1);
  const need = (s: number, strip: boolean) => {
    const cols = colsFor(leftW, s);
    return s * 1.55 + s * 3 + tileRows(tiles.length, cols) * s * 2 + (strip && !wide ? s * 0.4 + s * 2.4 : 0);
  };
  let s = Math.max(9, Math.min(44, leftW / 13, H / 7));
  let withStrip = hasStrip;
  while (need(s, withStrip) > H && s > 9) s *= 0.94;
  if (need(s, withStrip) > H) withStrip = false;
  while (need(s, withStrip) > H && s > 7) s *= 0.94;
  const cols = colsFor(leftW, s);
  let y = box.y;
  header(g, ctx, st, box.x, y + s, leftW, s, pager);
  y += s * 1.25 + s * 0.3;
  headline(g, ctx, st, box.x, y, leftW, s * 2.2);
  y += s * 2.6 + s * 0.4;
  // Fewer tiles than rows allow: drop the last ones rather than spill.
  const fitRows = Math.max(1, Math.floor((box.y + H - y - (withStrip && !wide ? s * 2.8 : 0)) / (s * 2)));
  const shown = tiles.slice(0, Math.min(tiles.length, fitRows * cols));
  tilesBlock(g, ctx, shown, box.x, y, leftW, cols, s);
  y += tileRows(shown.length, cols) * s * 2;

  if (wide) {
    // The forecast at the side: its line of time on top, the changes under it, the coded report last.
    if (!st.taf) {
      const fs = Math.max(9, Math.min(18, rightW / 26, s));
      text(g, ctx, ctx.t(T.noForecast), rightX, box.y + Math.max(s, fs), { size: fs, color: c.inkFaint, maxW: rightW });
      if (ctx.options.raw) rawBlock(g, ctx, st, rightX, box.y + s * 1.6, rightW, H - s * 1.6, Math.max(8, s * 0.5));
      return;
    }
    const ts = Math.max(9, Math.min(s * 0.8, H / 12));
    text(g, ctx, ctx.t(T.forecast), rightX, box.y + s, { size: s * 0.8, color: c.inkDim, maxW: rightW });
    let ry = box.y + s * 1.5;
    const sh = Math.max(s * 2.2, Math.min(H * 0.3, s * 3));
    if (hasStrip) {
      strip(g, ctx, st, rightX, ry, rightW, sh);
      ry += sh + ts * 0.6;
    }
    const rawH = ctx.options.raw ? Math.min((box.y + H - ry) * 0.45, ts * 0.8 * 1.3 * 4) : 0;
    const used = rowsBlock(g, ctx, rows, rightX, ry, rightW, box.y + H - ry - rawH, ts);
    if (rawH) rawBlock(g, ctx, st, rightX, ry + used + ts * 0.4, rightW, box.y + H - (ry + used + ts * 0.4), Math.max(8, ts * 0.8));
    return;
  }

  if (withStrip) {
    y += s * 0.4;
    strip(g, ctx, st, box.x, y, box.w, s * 2.4);
    y += s * 2.4 + s * 0.3;
  }
  // Room left: the changes in words, then the coded report.
  const left = box.y + H - y;
  const rs = Math.max(8, s * 0.72);
  let used = 0;
  if (rows.length && left >= rs * 1.45) used = rowsBlock(g, ctx, rows, box.x, y, box.w, left - (ctx.options.raw ? rs * 1.3 * 2 : 0), rs);
  y += used + rs * 0.3;
  if (ctx.options.raw && box.y + H - y >= rs) rawBlock(g, ctx, st, box.x, y, box.w, box.y + H - y, Math.max(8, rs * 0.85));
}

export const airport = defineWidget({
  id: 'airport',
  name: L('Weather at the airport', 'El tiempo en el aeropuerto', 'Wetter am Flughafen', '机场天气', '機場天氣'),
  description: L(
    'Your airport’s report (METAR) decoded: flight category in colour, wind, visibility, ceiling, weather, temperature and pressure; and its forecast (TAF) as a line of time, with the changes in words.',
    'El parte (METAR) de tu aeropuerto descifrado: categoría de vuelo en color, viento, visibilidad, techo, fenómenos, temperatura y presión; y su pronóstico (TAF) como una línea de tiempo, con los cambios en palabras.',
    'Die Meldung (METAR) deines Flughafens entschlüsselt: Flugkategorie in Farbe, Wind, Sicht, Wolkenuntergrenze, Wetter, Temperatur und Luftdruck; und die Vorhersage (TAF) als Zeitleiste, mit den Änderungen in Worten.',
    '解读后的机场实况报（METAR）：彩色飞行类别、风、能见度、云幂、天气现象、气温和气压；以及预报（TAF）时间轴和文字说明的变化。',
    '解讀後的機場實況報（METAR）：彩色飛行類別、風、能見度、雲幕、天氣現象、氣溫和氣壓；以及預報（TAF）時間軸和文字說明的變化。',
  ),
  icon: 'plane',
  category: 'info',
  tags: ['aviation', 'weather', 'metar', 'taf', 'airport'],
  size: { min: { w: 200, h: 90 }, preferred: { w: 480, h: 300 } },
  options,
  sources: [AIRPORT],
  // The report's age ("14 min") and the line of time move on by the minute.
  redraw: 'minute',
  ...(can('touch')
    ? {
        viewMs: 60_000,
        tap: (ctx: sdk.TapContext<Opts, unknown, View>) => {
          const n = dataOf(ctx.sources)?.stations.length ?? 0;
          if (n < 2) return { pass: true };
          const i = ((ctx.view as View)?.i ?? 0) + 1;
          return { view: i < n ? { i } : null };
        },
      }
    : {}),
  render(g, ctx) {
    const d = dataOf(ctx.sources);
    if (!d) return;
    const c = ctx.theme.colors;
    const { box } = ctx;
    const size = Math.max(10, Math.min(20, box.h * 0.14, box.w * 0.06));
    const say = (s: string, color = c.inkDim) => {
      const lines = ctx.kit.wrapLines(g, s, box.w, 3, { size, family: ctx.theme.fonts.sans });
      lines.forEach((l, i) => text(g, ctx, l, box.x + box.w / 2, box.y + box.h / 2 + size * (0.36 + (i - (lines.length - 1) / 2) * 1.3), { size, color, align: 'center', maxW: box.w }));
    };
    if (d.needsPlace) return say(ctx.t(T.noPlace));
    if (d.noneNear) return say(ctx.t(T.noneNear));
    const { st, i, n } = stationShown(d, ctx.options.airport, ctx.view as View);
    if (!st) return say(d.error ? fill(ctx.t(T.noAnswer), { who: AWC_HOST }) : '');
    paint(g, ctx, st, d, i, n);
  },
  demo: ({ now }) => ({ sources: { [AIRPORT]: demoAirport(now) } }),
});
