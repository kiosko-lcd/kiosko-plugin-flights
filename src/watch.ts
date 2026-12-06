/**
 * `flights/overhead`: "Look out of the window: one passing at 3,000 m".
 *
 * Made from `flights/sky`, without asking anything of its own: every few
 * seconds it moves the sky's planes on to now and looks for one close
 * enough and low enough to be seen, and for a plane squawking an emergency
 * (7700, 7600, 7500) anywhere in the sky's circle.
 *
 * Its alerts are the reason it exists, and they must not keep the sky
 * running when nothing shows it: no widget uses this source, so it runs only
 * when the user turns on **Watch for alerts without a widget** for it
 * (Settings → Data sources), off by default. While on, it keeps
 * `flights/sky` running too, at the pace adsb.lol's quota allows.
 *
 * One alert per plane and pass: once a plane has raised one, it raises no
 * other for `cooldownMs`. Not during the quiet hours, if set.
 */
import { defineSource, t, type Alert, type Infer } from '@kiosko/sdk';
import { airlineOf, altitude, compass, distance, EMERGENCY_SQUAWKS, FT_PER_M, lookTo, modelOf, nameOf, routeText, SQUAWK_TEXT, unitsFor, whereFrom } from './format.ts';
import { each, fill, L, pick } from './i18n.ts';
import { planesNow, type Seen } from './pick.ts';
import { SOURCE } from './source.ts';
import { flushDue, keep, loadCached } from './store.ts';
import type { OverheadData, Pass, SkyData, Units } from './types.ts';

export const OVERHEAD = 'flights/overhead';
/** How long an alert stays (a plane overhead is gone in a couple of minutes). */
export const PASS_SHOW_MS = 3 * 60_000;

export const UNITS = ['auto', 'metric', 'imperial', 'aviation'] as const;
export const UNIT_LABELS = {
  auto: L('By language', 'Según el idioma', 'Nach Sprache', '按语言', '依語言'),
  metric: L('Metres and km/h', 'Metros y km/h', 'Meter und km/h', '米和公里/小时', '公尺和公里/小時'),
  imperial: L('Feet and mph', 'Pies y mph', 'Fuß und mph', '英尺和英里/小时', '英尺和英里/小時'),
  aviation: L('Feet and knots (aviation)', 'Pies y nudos (aviación)', 'Fuß und Knoten (Luftfahrt)', '英尺和节（航空）', '英尺和節（航空）'),
};
export const unitsOption = () =>
  t.enum(UNITS, {
    default: 'auto',
    label: L('Units', 'Unidades', 'Einheiten', '单位', '單位'),
    help: L('By language: feet and miles in English, metres elsewhere.', 'Según el idioma: pies y millas en inglés, metros en los demás.', 'Nach Sprache: Fuß und Meilen auf Englisch, sonst Meter.', '按语言：英语用英尺和英里，其他语言用米。', '依語言：英語用英尺和英里，其他語言用公尺。'),
    labels: UNIT_LABELS,
  });

export const overheadOptions = t.object({
  maxDistanceKm: t.number({
    default: 6,
    min: 0.5,
    max: 50,
    step: 0.5,
    unit: 'km',
    label: L('Closer than', 'Más cerca de', 'Näher als', '水平距离小于', '水平距離小於'),
    help: L('From your place, on the map.', 'Desde tu lugar, sobre el mapa.', 'Von deinem Ort aus, auf der Karte.', '从你所在位置算起的地图距离。', '從你所在位置算起的地圖距離。'),
  }),
  maxAltitude: t.integer({
    default: 4000,
    min: 100,
    max: 15000,
    step: 100,
    unit: 'm',
    label: L('Lower than', 'Más bajo de', 'Tiefer als', '高度低于', '高度低於'),
    help: L('Planes higher than this are hard to see. 4,000 m is about 13,000 ft.', 'Los aviones más altos se ven mal. 4.000 m son unos 13.000 pies.', 'Höhere Flugzeuge sieht man kaum. 4.000 m sind etwa 13.000 Fuß.', '更高的飞机很难看清。4,000 米约合 13,000 英尺。', '更高的飛機很難看清。4,000 公尺約合 13,000 英尺。'),
  }),
  cooldownMs: t.duration({
    default: 60 * 60_000,
    label: L('Once per plane every', 'Una vez por avión cada', 'Einmal pro Flugzeug alle', '同一架飞机提醒间隔', '同一架飛機提醒間隔'),
    help: L('A plane that circles or comes back doesn’t alert again before this.', 'Un avión que da vueltas o vuelve no avisa otra vez antes de esto.', 'Ein Flugzeug, das kreist oder zurückkommt, meldet sich vorher nicht erneut.', '盘旋或折返的飞机在此时间内不会再次提醒。', '盤旋或折返的飛機在此時間內不會再次提醒。'),
  }),
  includeEmergencies: t.boolean({
    default: true,
    label: L('Also emergencies', 'También emergencias', 'Auch Notfälle', '也提醒紧急情况', '也提醒緊急情況'),
    help: L(
      'A plane anywhere in the radar’s circle squawking 7700 (emergency), 7600 (radio failure) or 7500 (unlawful interference).',
      'Un avión en cualquier punto del círculo del radar con código 7700 (emergencia), 7600 (fallo de radio) o 7500 (interferencia ilícita).',
      'Ein Flugzeug irgendwo im Radarkreis mit Transpondercode 7700 (Notfall), 7600 (Funkausfall) oder 7500 (Entführung).',
      '雷达圆圈内任何飞机发出 7700（紧急情况）、7600（无线电失效）或 7500（非法干扰）应答码。',
      '雷達圓圈內任何飛機發出 7700（緊急情況）、7600（無線電失效）或 7500（非法干擾）答詢碼。',
    ),
  }),
  onlyWindow: t.boolean({
    default: true,
    label: L('Only those seen from your window', 'Solo los que se ven por tu ventana', 'Nur die, die du vom Fenster aus siehst', '只提醒窗外可见的', '只提醒窗外可見的'),
    help: L(
      'When the source knows where your window faces (Planes around you → Your window faces). Emergencies alert wherever they are.',
      'Cuando la fuente sabe hacia dónde da tu ventana (Aviones a tu alrededor → Tu ventana da al). Las emergencias avisan estén donde estén.',
      'Wenn die Quelle weiß, wohin dein Fenster zeigt (Flugzeuge um dich → Dein Fenster zeigt nach). Notfälle melden sich überall.',
      '前提是数据源知道你的窗户朝向（你周围的飞机 → 你的窗户朝向）。紧急情况无论在哪都会提醒。',
      '前提是資料來源知道你的窗戶朝向（你周圍的飛機 → 你的窗戶朝向）。緊急情況無論在哪都會提醒。',
    ),
  }),
  quietStart: t.string({
    format: 'time',
    placeholder: '23:00',
    label: L('Quiet from', 'Silencio desde', 'Ruhe ab', '免打扰开始', '勿擾開始'),
    help: L('With "Quiet until": no plane alerts between them (emergencies still do). Empty: always.', 'Con «Silencio hasta»: ningún avión avisa entre las dos horas (las emergencias sí). Vacío: siempre.', 'Mit „Ruhe bis“: dazwischen meldet sich kein Flugzeug (Notfälle schon). Leer: immer.', '与“免打扰结束”一起设置：期间不提醒飞机（紧急情况仍提醒）。留空：始终提醒。', '與「勿擾結束」一起設定：期間不提醒飛機（緊急情況仍提醒）。留空：一律提醒。'),
  }),
  quietEnd: t.string({ format: 'time', placeholder: '07:30', label: L('Quiet until', 'Silencio hasta', 'Ruhe bis', '免打扰结束', '勿擾結束') }),
  units: unitsOption(),
});

export type OverheadOptions = Infer<typeof overheadOptions>;

const minutesOf = (hhmm: string) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : undefined;
};

/** Whether `now` (local time) falls in the quiet hours; they may cross midnight. */
export function inQuietHours(o: Pick<OverheadOptions, 'quietStart' | 'quietEnd'>, now: number): boolean {
  const a = minutesOf(o.quietStart);
  const b = minutesOf(o.quietEnd);
  if (a === undefined || b === undefined || a === b) return false;
  const d = new Date(now);
  const m = d.getHours() * 60 + d.getMinutes();
  return a < b ? m >= a && m < b : m >= a || m < b;
}

/** Whether a plane is one to look out of the window for. */
export const isOverhead = (p: Seen, o: Pick<OverheadOptions, 'maxDistanceKm' | 'maxAltitude'> & { onlyWindow?: boolean }) =>
  !p.ground && p.altFt !== undefined && p.altFt / FT_PER_M <= o.maxAltitude && p.nowKm <= o.maxDistanceKm && (!o.onlyWindow || p.inWindow !== false);

export const isEmergency = (p: Pick<Seen, 'squawk'>) => !!p.squawk && EMERGENCY_SQUAWKS.includes(p.squawk);

/* ---------- what it remembers ---------- */

/** By plane: when it last raised an alert. Kept in the cache folder (store.ts), so a restart doesn't repeat one. */
let alerted: Record<string, number> | null = null;
let passes: Pass[] = [];

export function forgetOverhead(): void {
  alerted = null;
  passes = [];
}

/** One look at the sky: the passes of the last minutes, new ones added. */
export function watchSky(sky: SkyData | undefined, o: OverheadOptions, now: number, cacheDir?: string): OverheadData {
  flushDue(now);
  alerted ??= loadCached<Record<string, number>>(cacheDir, 'alerted.json') ?? {};
  passes = passes.filter((p) => now - p.at < PASS_SHOW_MS);
  let dirty = false;
  const quiet = inQuietHours(o, now);
  for (const p of planesNow(sky, now)) {
    const emergency = o.includeEmergencies && isEmergency(p);
    const overhead = !quiet && isOverhead(p, o);
    if (!emergency && !overhead) continue;
    const key = emergency ? `${p.hex}:${p.squawk}` : p.hex;
    const last = alerted[key];
    if (last !== undefined && now - last < Math.max(PASS_SHOW_MS, o.cooldownMs)) continue;
    alerted[key] = now;
    dirty = true;
    const { now: here, nowKm, nowBearing, ...plane } = p;
    const { inWindow, windowOffset, ...rest } = plane;
    passes.push({ at: now, kind: emergency ? 'emergency' : 'overhead', plane: { ...rest, lat: here.lat, lon: here.lon, at: now, distKm: nowKm, bearing: nowBearing, trail: [] }, ...(inWindow && windowOffset !== undefined ? { windowOffset } : {}) });
  }
  if (dirty) {
    // Forget what is past its cool-down: the file stays small.
    for (const [k, at] of Object.entries(alerted)) if (now - at > Math.max(o.cooldownMs, PASS_SHOW_MS)) delete alerted[k];
    keep(cacheDir, 'alerted.json', alerted, now);
  }
  return { passes: [...passes], units: o.units };
}

const T = {
  look: L('Look out of the window: one at {alt}', 'Mira por la ventana: pasa uno a {alt}', 'Schau aus dem Fenster: eins in {alt}', '看窗外：一架飞机在 {alt} 飞过', '看窗外：一架飛機在 {alt} 飛過'),
  ahead: L('straight out of your window', 'justo enfrente de tu ventana', 'direkt vor deinem Fenster', '就在窗户正前方', '就在窗戶正前方'),
  left: L('out of your window, to the left ({p})', 'por tu ventana, a la izquierda ({p})', 'durch dein Fenster, links ({p})', '窗外偏左（{p}方）', '窗外偏左（{p}方）'),
  right: L('out of your window, to the right ({p})', 'por tu ventana, a la derecha ({p})', 'durch dein Fenster, rechts ({p})', '窗外偏右（{p}方）', '窗外偏右（{p}方）'),
  squawk: L('{name} squawks {code}', '{name} emite {code}', '{name} sendet {code}', '{name} 发出 {code}', '{name} 發出 {code}'),
};

/** Where to look: from the window when it is seen through it ("por tu ventana, a la izquierda (NE)"), else the compass point ("mira al NE"). */
export function whereToLook(bearing: number, windowOffset: number | undefined, lang: string, locale: string): string {
  if (windowOffset === undefined) return lookTo(bearing, locale);
  if (Math.abs(windowOffset) <= 15) return pick(T.ahead, lang);
  return fill(pick(windowOffset < 0 ? T.left : T.right, lang), { p: compass(bearing, locale) });
}

/** The alerts of the passes, in each language with its units. */
export function overheadAlerts(data: OverheadData | undefined, now: number): Alert[] {
  return (data?.passes ?? [])
    .filter((x) => now - x.at < PASS_SHOW_MS)
    .map((x): Alert => {
      const p = x.plane;
      const id = `${x.kind}-${p.hex.replace(/[^a-z0-9]/gi, '')}-${x.at}`;
      const common = { id, source: 'adsb.lol', expiresAt: x.at + PASS_SHOW_MS, ...(p.route ? { detail: each((_, locale) => routeText(p, true, locale) ?? '') } : {}) };
      if (x.kind === 'emergency') {
        return {
          ...common,
          level: 'warn',
          icon: 'siren',
          title: each((lang) => fill(pick(T.squawk, lang), { name: nameOf(p), code: p.squawk ?? '' })),
          text: each((lang, locale) => [pick(SQUAWK_TEXT[p.squawk ?? '7700']!, lang), whereFrom(p.distKm, p.bearing, unitsFor(data!.units as Units, locale), locale), altitude(p.altFt, unitsFor(data!.units as Units, locale), locale, p.ground)].join(' · ')),
        };
      }
      return {
        ...common,
        level: 'info',
        icon: 'plane',
        sound: 'chime',
        title: each((lang, locale) => fill(pick(T.look, lang), { alt: altitude(p.altFt, unitsFor(data!.units as Units, locale), locale) })),
        text: each((lang, locale) => [airlineOf(p) ?? nameOf(p), modelOf(p), `${whereToLook(p.bearing, x.windowOffset, lang, locale)} · ${distance(p.distKm, unitsFor(data!.units as Units, locale), locale)}`].filter(Boolean).join(' · ')),
      };
    });
}

export const overheadSource = defineSource({
  id: 'overhead',
  name: L('Planes overhead (alerts)', 'Aviones encima (avisos)', 'Flugzeuge über dir (Hinweise)', '头顶飞机（提醒）', '頭頂飛機（提醒）'),
  description: L(
    'An alert when a plane passes close and low enough to see from the window, and when one squawks an emergency. Turn on “Watch for alerts without a widget” to use it.',
    'Un aviso cuando pasa un avión lo bastante cerca y bajo para verlo desde la ventana, y cuando uno emite una emergencia. Enciende «Vigilar avisos sin widget» para usarlo.',
    'Ein Hinweis, wenn ein Flugzeug nah und tief genug vorbeifliegt, um es vom Fenster aus zu sehen, und wenn eines einen Notfall meldet. Schalte „Ohne Widget auf Hinweise achten“ ein, um es zu nutzen.',
    '当有飞机飞得足够近、足够低，从窗口就能看到时提醒你；有飞机发出紧急代码时也会提醒。打开“无小组件时也监视提醒”即可使用。',
    '當有飛機飛得夠近、夠低，從窗口就能看到時提醒你；有飛機發出緊急代碼時也會提醒。開啟「無小工具時也監看提醒」即可使用。',
  ),
  sources: [SOURCE],
  options: overheadOptions,
  intervalMs: 10_000,
  minIntervalMs: 5_000,
  background: true,
  read: async (ctx) => watchSky(ctx.sources?.[SOURCE] as SkyData | undefined, ctx.options, ctx.now, ctx.cacheDir),
  alerts: ({ data, now }) => overheadAlerts(data, now),
  demo: (): OverheadData => ({ passes: [], units: 'auto' }),
});
