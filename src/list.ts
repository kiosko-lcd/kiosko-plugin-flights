/**
 * `flights/list`: the planes around, the closest first, one to a row:
 * heading, callsign, altitude and where it is from home; with room, the
 * airline, model and route under it. With a window, the planes seen through
 * it are marked with a bar in the accent colour.
 */
import { defineWidget, drawMore, listLayout, listOptions, t, type Graphics, type Infer, type RenderContext } from '@kiosko/sdk';
import { demoSky } from './demo.ts';
import { altitudeColor, CREDIT_SHORT, drawPlane, drawTrend, fromAdsbLol, measure, statusNote, text } from './draw.ts';
import { airlineOf, altitude, modelOf, nameOf, routeText, trend, unitsFor, whereFrom } from './format.ts';
import { L } from './i18n.ts';
import { planesNow, type Seen } from './pick.ts';
import { SOURCE } from './source.ts';
import type { SkyData } from './types.ts';
import { unitsOption } from './watch.ts';

const listOpts = t.object({
  ...listOptions({ layouts: ['one-line', 'detailed'] }),
  units: unitsOption(),
});
type Opts = Infer<typeof listOpts>;
type Ctx = RenderContext<Opts, unknown>;

const T = {
  clear: L('Clear skies', 'Cielo despejado', 'Freier Himmel', '天空空无一机', '天空空無一機'),
  noPlace: L('Set your place in Settings', 'Pon tu lugar en los ajustes', 'Lege deinen Ort in den Einstellungen fest', '请在设置中设定你的位置', '請在設定中設定你的位置'),
};

const skyOf = (sources: Record<string, unknown>) => sources[SOURCE] as SkyData | undefined;

function row(g: Graphics, ctx: Ctx, p: Seen, r: { x: number; y: number; w: number; h: number }, detailed: boolean, size: number, detail: number) {
  const c = ctx.theme.colors;
  const units = unitsFor(ctx.options.units, ctx.locale);
  const color = altitudeColor(ctx.theme, p);
  const icon = Math.min(r.h * (detailed ? 0.6 : 0.8), size * 1.3);
  // Seen through the window: a bar in the accent colour at its left, and where it is in that colour too.
  const seen = !!p.inWindow;
  const bar = Math.max(2, Math.round(size * 0.16));
  if (seen) {
    g.fillStyle = c.accent;
    g.fillRect(r.x, r.y + r.h * 0.15, bar, r.h * 0.7);
  }
  // The room for it only when there is a window.
  if (p.inWindow !== undefined) r = { ...r, x: r.x + bar * 2, w: r.w - bar * 2 };
  drawPlane(g, r.x + icon * 0.56, r.y + (detailed ? Math.max(icon * 0.56, size * 0.75) : r.h / 2), p.track, icon, color, p);
  const x = r.x + icon * 1.35;
  const w = r.x + r.w - x;
  const y1 = detailed ? r.y + size * 1.1 : r.y + r.h / 2 + size * 0.36;
  const dir = trend(p);
  const alt = altitude(p.altFt, units, ctx.locale, p.ground);
  const arrow = dir ? size * 0.7 : 0;
  const where = whereFrom(p.nowKm, p.nowBearing, units, ctx.locale);
  // Right: where; middle: altitude; left: the callsign, cut first.
  const ww = measure(g, ctx, where, size * 0.85);
  const aw = measure(g, ctx, alt, size);
  const roomAlt = w > ww + aw + arrow + size * 4;
  text(g, ctx, where, r.x + r.w, y1, { size: size * 0.85, color: seen ? c.accent : c.inkDim, align: 'right' });
  if (roomAlt) {
    const right = r.x + r.w - ww - size * 0.8;
    text(g, ctx, alt, right - arrow * 1.2, y1, { size, bold: true, color, align: 'right' });
    if (arrow) drawTrend(g, right - arrow, y1 - size * 0.1, arrow, dir, color);
  }
  const nameW = w - ww - (roomAlt ? aw + arrow * 1.2 + size * 1.6 : size * 0.8);
  text(g, ctx, nameOf(p), x, y1, { size, bold: true, color: c.ink, maxW: nameW });
  if (detailed) {
    const line = [airlineOf(p), modelOf(p), routeText(p, w > 360, ctx.locale)].filter(Boolean).join(' · ');
    if (line) text(g, ctx, line, x, y1 + detail * 1.35, { size: detail, color: c.inkDim, maxW: w });
  }
}

export const list = defineWidget({
  id: 'list',
  name: L('Planes nearby', 'Aviones cerca', 'Flugzeuge in der Nähe', '附近的飞机', '附近的飛機'),
  description: L(
    'The planes around your place, the closest first: callsign, altitude, going up or down and where they are; with room, airline, model and route.',
    'Los aviones alrededor de tu lugar, el más cercano primero: indicativo, altura, si sube o baja y dónde está; si cabe, aerolínea, modelo y ruta.',
    'Die Flugzeuge um deinen Ort, das nächste zuerst: Rufzeichen, Höhe, steigend oder sinkend und wo es ist; bei Platz Airline, Modell und Route.',
    '你所在位置周围的飞机，最近的排在前面：呼号、高度、爬升或下降、方位；空间足够时还显示航空公司、机型和航线。',
    '你所在位置周圍的飛機，最近的排在前面：呼號、高度、爬升或下降、方位；空間足夠時還顯示航空公司、機型和航線。',
  ),
  icon: 'list',
  category: 'info',
  tags: ['planes', 'flights', 'ads-b', 'aviation'],
  size: { min: { w: 220, h: 90 }, preferred: { w: 440, h: 300 } },
  options: listOpts,
  sources: [SOURCE],
  redraw: { everyMs: 5000 },
  empty: ({ sources, now }) => {
    const sky = skyOf(sources);
    return !!sky && !sky.needsPlace && planesNow(sky, now).length === 0;
  },
  render(g, ctx) {
    const sky = skyOf(ctx.sources);
    if (!sky) return;
    const c = ctx.theme.colors;
    const { box } = ctx;
    const planes = planesNow(sky, ctx.now);
    const msgSize = Math.max(10, Math.min(20, box.h * 0.14, box.w * 0.07));
    if (sky.needsPlace || !planes.length) {
      text(g, ctx, ctx.t(sky.needsPlace ? T.noPlace : T.clear), box.x + box.w / 2, box.y + box.h / 2 + msgSize / 3, { size: msgSize, color: c.inkDim, align: 'center', maxW: box.w });
    }
    const note = statusNote(ctx, sky);
    const credit = fromAdsbLol(sky);
    const small = Math.max(8, Math.min(12, box.h * 0.05));
    const footH = note || credit ? small * 1.5 : 0;
    if (planes.length) {
      const area = { ...box, h: box.h - footH };
      const plan = listLayout(area, planes.length, ctx.options, {
        sizes: { 'one-line': { min: 22, max: 46 }, detailed: { min: 40, max: 80 } },
        auto: (b, n) => (b.h / n >= 48 && b.w >= 300 ? 'detailed' : 'one-line'),
      });
      plan.rows.forEach((r, i) => row(g, ctx, planes[i]!, { ...r, h: plan.rowH }, plan.layout === 'detailed', plan.textSize, plan.detailSize));
      drawMore(g, ctx, plan, { indent: 0 });
    }
    if (footH) {
      const fy = box.y + box.h - small * 0.3;
      if (note) text(g, ctx, note, box.x, fy, { size: small, color: c.warn, maxW: box.w * 0.7 });
      if (credit) text(g, ctx, CREDIT_SHORT, box.x + box.w, fy, { size: small, color: c.inkFaint, align: 'right' });
    }
  },
  demo: ({ now }) => ({ sources: { [SOURCE]: demoSky(now) } }),
});
