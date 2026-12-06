/**
 * `flights/closest`: the plane to look at now, big enough to read from
 * across the room: the closest one in a straight line (altitude counted),
 * with its airline, callsign, model, altitude, speed, where it comes from
 * and goes to, and where it is from home ("4 km NE"), going up or down.
 *
 * Wide tiles get it all; small ones the callsign, the altitude and where
 * to look. With a window, the closest one seen through it comes first, and
 * says so. On a touch screen a tap shows the next one.
 */
import * as sdk from '@kiosko/sdk';
import { defineWidget, t, type Graphics, type RenderContext } from '@kiosko/sdk';
import { demoSky } from './demo.ts';
import { altitudeColor, CREDIT, CREDIT_SHORT, drawPlane, drawTrend, fit, fromAdsbLol, measure, statusNote, text } from './draw.ts';
import { airlineOf, altitude, modelOf, nameOf, routeText, speed, trend, unitsFor, whereFrom } from './format.ts';
import { L } from './i18n.ts';
import { byInterest, planesNow, type Seen } from './pick.ts';
import { SOURCE } from './source.ts';
import type { SkyData } from './types.ts';
import { unitsOption } from './watch.ts';

const can = (c: string) => !!(sdk as { hasCapability?: (c: string) => boolean }).hasCapability?.(c);

const closestOptions = t.object({ units: unitsOption() });
type Opts = sdk.Infer<typeof closestOptions>;
type View = { i: number } | undefined;
type Ctx = RenderContext<Opts, unknown>;

const T = {
  clear: L('Clear skies', 'Cielo despejado', 'Freier Himmel', '天空空无一机', '天空空無一機'),
  noPlace: L('Set your place in Settings', 'Pon tu lugar en los ajustes', 'Lege deinen Ort in den Einstellungen fest', '请在设置中设定你的位置', '請在設定中設定你的位置'),
  climbing: L('climbing', 'subiendo', 'steigt', '爬升中', '爬升中'),
  descending: L('descending', 'bajando', 'sinkt', '下降中', '下降中'),
  level: L('level', 'nivelado', 'im Reiseflug', '平飞', '平飛'),
  window: L('through your window', 'por tu ventana', 'durch dein Fenster', '窗外可见', '窗外可見'),
  of: L('{i} of {n}', '{i} de {n}', '{i} von {n}', '第 {i}/{n} 架', '第 {i}/{n} 架'),
};

const skyOf = (sources: Record<string, unknown>) => sources[SOURCE] as SkyData | undefined;

/** The planes in the order the widget shows them, and which one now. */
export function shown(sky: SkyData | undefined, now: number, view: View): { list: Seen[]; i: number } {
  const list = byInterest(planesNow(sky, now));
  const i = list.length ? Math.min(list.length - 1, Math.max(0, view?.i ?? 0)) : 0;
  return { list, i };
}

function paint(g: Graphics, ctx: Ctx, p: Seen, sky: SkyData, index: number, count: number) {
  const { box } = ctx;
  const c = ctx.theme.colors;
  const units = unitsFor(ctx.options.units, ctx.locale);
  const name = nameOf(p);
  const airline = airlineOf(p);
  const model = modelOf(p);
  const alt = altitude(p.altFt, units, ctx.locale, p.ground);
  const where = whereFrom(p.nowKm, p.nowBearing, units, ctx.locale) + (sky.window && p.inWindow ? ` · ${ctx.t(T.window)}` : '');
  const route = routeText(p, box.w >= 300, ctx.locale);
  const dir = trend(p);
  const color = altitudeColor(ctx.theme, p);
  const small = Math.max(8, Math.min(13, box.h * 0.055));
  const note = statusNote(ctx, sky);
  const credit = fromAdsbLol(sky) ? (box.w > 320 ? CREDIT : CREDIT_SHORT) : '';
  const footH = credit || note || count > 1 ? small * 1.4 : 0;
  const h = box.h - footH;

  // The plane, turned to its heading, at the left: as tall as the box allows, never more than a third of its width.
  const icon = Math.min(h * 0.62, box.w * 0.28);
  const showIcon = box.w >= 220 && icon >= 34;
  const left = box.x + (showIcon ? icon * 1.15 : 0);
  const w = box.x + box.w - left;
  if (showIcon) drawPlane(g, box.x + icon * 0.55, box.y + h / 2, p.track, icon, color, p);

  // Lines from the top: callsign (and airline), altitude big, then model · speed, route, where.
  const lines: { s: string; size: number; bold?: boolean; color: string; trend?: boolean }[] = [];
  const tall = h >= 150;
  const big = Math.min(h * (tall ? 0.26 : 0.36), w * 0.24);
  lines.push({ s: airline && w > 180 ? `${name} · ${airline}` : name, size: big * 0.62, bold: true, color: c.ink });
  lines.push({ s: alt, size: big, bold: true, color, trend: dir !== 0 || !p.ground });
  if (tall || h >= 110) {
    const sub = [model, h >= 110 && !tall ? where : speed(p.gsKt, units, ctx.locale)].filter(Boolean).join(' · ');
    if (sub) lines.push({ s: sub, size: big * 0.42, color: c.inkDim });
  }
  if (tall && route) lines.push({ s: route, size: big * 0.5, bold: true, color: c.ink });
  if (tall || h < 110) lines.push({ s: h < 110 ? where : `${where} · ${ctx.t(dir > 0 ? T.climbing : dir < 0 ? T.descending : T.level)}`, size: big * 0.42, color: c.inkDim });

  // Shrink all together until they fit the height.
  const gap = 0.28;
  let k = 1;
  const total = () => lines.reduce((a, l) => a + l.size * k * (1 + gap), 0);
  while (total() > h && k > 0.3) k -= 0.04;
  let y = box.y + Math.max(0, (h - total()) / 2);
  for (const l of lines) {
    const size0 = Math.max(8, l.size * k);
    const arrow = l.trend && dir !== 0 ? size0 * 0.8 : 0;
    const size = fit(g, ctx, l.s, w - arrow * 1.3, size0, Math.max(8, size0 * 0.6), l.bold);
    y += size * (1 + gap * 0.5);
    const drawn = text(g, ctx, l.s, left, y, { size, bold: !!l.bold, color: l.color, maxW: w - arrow * 1.3 });
    if (arrow) drawTrend(g, left + drawn + arrow * 0.35, y - size * 0.12, arrow, dir, l.color);
    y += size * gap * 0.5;
  }

  // Foot: which of how many, the status when something is off, the credit.
  if (footH) {
    const fy = box.y + box.h - small * 0.3;
    let x = box.x;
    if (count > 1) x += text(g, ctx, ctx.t(T.of).replace('{i}', String(index + 1)).replace('{n}', String(count)), x, fy, { size: small, color: c.inkFaint }) + small;
    if (note) x += text(g, ctx, note, x, fy, { size: small, color: c.warn, maxW: box.x + box.w - x - (credit ? measure(g, ctx, CREDIT_SHORT, small) + small : 0) }) + small;
    if (credit) text(g, ctx, credit, box.x + box.w, fy, { size: small, color: c.inkFaint, align: 'right', maxW: Math.max(0, box.x + box.w - x) });
  }
}

export const closest = defineWidget({
  id: 'closest',
  name: L('Overhead now', 'El de ahora', 'Gerade über dir', '头顶这架', '頭頂這架'),
  description: L(
    'The plane closest to you, big: airline, callsign, model, altitude, speed, where it comes from and goes to, and where to look from home.',
    'El avión más cercano, en grande: aerolínea, indicativo, modelo, altura, velocidad, de dónde viene y adónde va, y hacia dónde mirar desde casa.',
    'Das Flugzeug, das dir am nächsten ist, groß: Airline, Rufzeichen, Modell, Höhe, Geschwindigkeit, woher es kommt und wohin es fliegt, und wohin du von zu Hause aus schauen musst.',
    '离你最近的飞机，大字显示：航空公司、呼号、机型、高度、速度、出发地和目的地，以及从家里该往哪个方向看。',
    '離你最近的飛機，大字顯示：航空公司、呼號、機型、高度、速度、出發地和目的地，以及從家裡該往哪個方向看。',
  ),
  icon: 'plane',
  category: 'info',
  tags: ['planes', 'flights', 'ads-b', 'aviation'],
  size: { min: { w: 200, h: 90 }, preferred: { w: 480, h: 240 } },
  options: closestOptions,
  sources: [SOURCE],
  // The distance and the plane change as it flies: a calm repaint is enough.
  redraw: { everyMs: 5000 },
  empty: ({ sources, now }) => {
    const sky = skyOf(sources);
    return !!sky && !sky.needsPlace && planesNow(sky, now).length === 0;
  },
  ...(can('touch') ? { viewMs: 30_000, tap: (ctx: sdk.TapContext<Opts, unknown, View>) => {
    const { list, i } = shown(skyOf(ctx.sources), ctx.now, ctx.view);
    if (list.length < 2) return { pass: true };
    return { view: i + 1 < list.length ? { i: i + 1 } : null };
  } } : {}),
  render(g, ctx) {
    const sky = skyOf(ctx.sources);
    if (!sky) return;
    const c = ctx.theme.colors;
    const { box } = ctx;
    const size = Math.max(10, Math.min(22, box.h * 0.16, box.w * 0.07));
    if (sky.needsPlace) return void text(g, ctx, ctx.t(T.noPlace), box.x + box.w / 2, box.y + box.h / 2 + size / 3, { size, color: c.inkDim, align: 'center', maxW: box.w });
    const { list, i } = shown(sky, ctx.now, ctx.view as View);
    const p = list[i];
    if (!p) {
      text(g, ctx, ctx.t(T.clear), box.x + box.w / 2, box.y + box.h / 2 + size / 3, { size, color: c.inkDim, align: 'center', maxW: box.w });
      const note = statusNote(ctx, sky);
      if (note) text(g, ctx, note, box.x + box.w / 2, box.y + box.h - size * 0.2, { size: size * 0.6, color: c.warn, align: 'center', maxW: box.w });
      return;
    }
    paint(g, ctx, p, sky, i, list.length);
  },
  demo: ({ now }) => ({ sources: { [SOURCE]: demoSky(now) } }),
});
