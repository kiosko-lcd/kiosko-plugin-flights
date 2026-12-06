/**
 * `flights/radar`: the sky over the user's place seen from above, north up,
 * with rings of distance; each plane turned to its heading, coloured by its
 * altitude, with a short trail and its callsign and altitude beside it.
 *
 * Between two answers of the source the planes fly on by their speed and
 * heading, and when a new position comes they glide to it (motion.ts). It
 * is repainted as often as its `motion` option says, never more: a still
 * radar only when the data changes.
 *
 * On a touch screen, a tap on a plane picks it: it is ringed and its line
 * (airline, model, route, altitude) is written at the foot; a tap on it
 * again, or elsewhere, lets it go.
 */
import * as sdk from '@kiosko/sdk';
import { defineWidget, t, type Graphics, type RenderContext } from '@kiosko/sdk';
import { alpha, altitudeColor, CREDIT, CREDIT_SHORT, drawPlane, fit, fromAdsbLol, measure, statusNote, text } from './draw.ts';
import { airlineOf, altitude, altitudeShort, modelOf, nameOf, routeText, unitsFor } from './format.ts';
import { destination, KM_PER_NM, toXY } from './geo.ts';
import { L } from './i18n.ts';
import { homeOf, planesNow, type Seen } from './pick.ts';
import { demoSky } from './demo.ts';
import { SOURCE } from './source.ts';
import type { SkyData } from './types.ts';
import { unitsOption } from './watch.ts';
import { inSector, type SkyWindow } from './window.ts';

const can = (c: string) => !!(sdk as { hasCapability?: (c: string) => boolean }).hasCapability?.(c);

export const MOTIONS = ['smooth', 'calm', 'still'] as const;
/** Repaint every this many ms for each `motion` (0: only when the data changes). */
export const MOTION_MS: Record<(typeof MOTIONS)[number], number> = { smooth: 500, calm: 2000, still: 0 };

const radarOptions = t.object({
  motion: t.enum(MOTIONS, {
    default: 'smooth',
    label: L('Movement', 'Movimiento', 'Bewegung', '动画', '動畫'),
    help: L(
      'Smooth: the planes move twice a second. Calm: every two seconds, fewer frames for the panel. Still: only when new positions come.',
      'Suave: los aviones se mueven dos veces por segundo. Tranquilo: cada dos segundos, menos fotogramas para el panel. Quieto: solo cuando llegan posiciones nuevas.',
      'Flüssig: die Flugzeuge bewegen sich zweimal pro Sekunde. Ruhig: alle zwei Sekunden, weniger Bilder für das Panel. Still: nur wenn neue Positionen kommen.',
      '流畅：飞机每秒移动两次。平缓：每两秒一次，面板帧数更少。静止：仅在有新位置时更新。',
      '流暢：飛機每秒移動兩次。平緩：每兩秒一次，面板影格更少。靜止：僅在有新位置時更新。',
    ),
    labels: {
      smooth: L('Smooth', 'Suave', 'Flüssig', '流畅', '流暢'),
      calm: L('Calm', 'Tranquilo', 'Ruhig', '平缓', '平緩'),
      still: L('Still', 'Quieto', 'Still', '静止', '靜止'),
    },
  }),
  showLabels: t.boolean({ default: true, label: L('Show callsign and altitude', 'Mostrar indicativo y altura', 'Rufzeichen und Höhe zeigen', '显示呼号和高度', '顯示呼號和高度') }),
  showTrails: t.boolean({ default: true, label: L('Show trails', 'Mostrar estelas', 'Spuren zeigen', '显示航迹', '顯示航跡') }),
  units: unitsOption(),
});

type Opts = sdk.Infer<typeof radarOptions>;
type View = { hex: string } | undefined;
type Ctx = RenderContext<Opts, unknown>;

const T = {
  clear: L('Clear skies', 'Cielo despejado', 'Freier Himmel', '天空空无一机', '天空空無一機'),
  noPlace: L('Set your place in Settings', 'Pon tu lugar en los ajustes', 'Lege deinen Ort in den Einstellungen fest', '请在设置中设定你的位置', '請在設定中設定你的位置'),
  north: L('N', 'N', 'N', '北', '北'),
  tap: L('Tap a plane', 'Toca un avión', 'Tippe auf ein Flugzeug', '点按飞机', '點按飛機'),
};

const skyOf = (sources: Record<string, unknown>) => sources[SOURCE] as SkyData | undefined;

/** Ring spacing: 2 to 4 rings of a round distance, in the user's unit. */
export function ringStep(radiusKm: number, unitKm: number): number {
  const r = radiusKm / unitKm;
  for (const s of [1, 2, 5, 10, 20, 25, 50, 100]) if (r / s <= 4) return s * unitKm;
  return 100 * unitKm;
}

export interface RadarLayout {
  cx: number;
  cy: number;
  /** Radius of the circle in px, and px per km. */
  R: number;
  scale: number;
  /** Height kept at the foot for the picked plane's line, if any. */
  foot: number;
  planes: (Seen & { x: number; y: number })[];
}

/** Where everything goes: one function for `render` and `tap`, so what is drawn is what is tapped. */
export function radarLayout(box: sdk.Box, sky: SkyData, now: number, view: View): RadarLayout {
  const foot = view ? Math.round(Math.min(box.h * 0.16, Math.max(16, box.w * 0.07))) : 0;
  const h = box.h - foot;
  const R = Math.max(10, Math.min(box.w, h) / 2 - 2);
  const cx = box.x + box.w / 2;
  const cy = box.y + h / 2;
  const scale = R / sky.radiusKm;
  const home = homeOf(sky)!;
  const planes = planesNow(sky, now).map((p) => {
    const { x, y } = toXY(home, p.now);
    return { ...p, x: cx + x * scale, y: cy - y * scale };
  });
  return { cx, cy, R, scale, foot, planes };
}

type Rect = { x: number; y: number; w: number; h: number };
const overlaps = (r: Rect, q: Rect) => r.x < q.x + q.w && q.x < r.x + r.w && r.y < q.y + q.h && q.y < r.y + r.h;

/** Canvas angle (radians, 0 to the right, clockwise) of a compass bearing. */
const canvasAngle = (bearing: number) => ((bearing - 90) * Math.PI) / 180;

/** The window's sector: a soft wedge in the theme's accent, its edges a little stronger. */
function drawWindow(g: Graphics, ctx: Ctx, L0: RadarLayout, w: SkyWindow) {
  const c = ctx.theme.colors;
  const a0 = canvasAngle(w.facing - w.width / 2);
  const a1 = canvasAngle(w.facing + w.width / 2);
  g.save();
  g.beginPath();
  g.moveTo(L0.cx, L0.cy);
  g.arc(L0.cx, L0.cy, L0.R, a0, a1);
  g.closePath();
  g.fillStyle = alpha(c.accent, 0.08);
  g.fill();
  g.strokeStyle = alpha(c.accent, 0.35);
  g.lineWidth = Math.max(1, L0.R / 180);
  g.beginPath();
  g.moveTo(L0.cx + Math.cos(a0) * L0.R, L0.cy + Math.sin(a0) * L0.R);
  g.lineTo(L0.cx, L0.cy);
  g.lineTo(L0.cx + Math.cos(a1) * L0.R, L0.cy + Math.sin(a1) * L0.R);
  g.stroke();
  g.restore();
}

/**
 * The rings' distances, drawn last, where they hide nothing: on one of four
 * diagonals, the first whose labels touch no plane, no plane's label and
 * (if it can) not the window; none if every diagonal is taken.
 */
function drawRingLabels(g: Graphics, ctx: Ctx, L0: RadarLayout, radiusKm: number, unitKm: number, unitName: string, taken: Rect[], w: SkyWindow | undefined) {
  if (L0.R < 120) return;
  const step = ringStep(radiusKm, unitKm);
  const size = Math.max(8, Math.min(14, L0.R * 0.075));
  const rings: { label: string; r: number }[] = [];
  for (let d = step; d < radiusKm - 1e-6; d += step) {
    const v = d / unitKm;
    rings.push({ label: `${Number.isInteger(v) ? v : v.toFixed(1)} ${unitName}`, r: d * L0.scale });
  }
  if (!rings.length) return;
  const at = (bearing: number) =>
    rings.map(({ label, r }) => {
      const a = canvasAngle(bearing);
      const width = measure(g, ctx, label, size);
      const x = L0.cx + Math.cos(a) * r + (Math.cos(a) >= 0 ? 3 : -3 - width);
      const y = L0.cy + Math.sin(a) * r + (Math.sin(a) >= 0 ? size + 2 : -3);
      return { label, x, y, rect: { x, y: y - size * 0.85, w: width, h: size } };
    });
  const candidates = [45, 135, 225, 315].sort((a, b) => Number(!!w && inSector(a, w)) - Number(!!w && inSector(b, w)));
  for (const bearing of candidates) {
    const labels = at(bearing);
    if (labels.some((l) => taken.some((q) => overlaps(l.rect, q)))) continue;
    for (const l of labels) text(g, ctx, l.label, l.x, l.y, { size, color: ctx.theme.colors.inkFaint });
    return;
  }
}

function drawRings(g: Graphics, ctx: Ctx, L0: RadarLayout, radiusKm: number, unitKm: number) {
  const c = ctx.theme.colors;
  const step = ringStep(radiusKm, unitKm);
  g.save();
  g.strokeStyle = c.surfaceEdge === c.surface ? c.inkFaint : alpha(c.inkFaint, 0.9);
  g.lineWidth = Math.max(1, L0.R / 160);
  for (let d = step; d <= radiusKm + 1e-6; d += step) {
    const r = d * L0.scale;
    g.beginPath();
    g.arc(L0.cx, L0.cy, r, 0, Math.PI * 2);
    g.stroke();
  }
  // The edge of the circle, if no ring fell on it.
  if (Math.abs(radiusKm / step - Math.round(radiusKm / step)) > 1e-6) {
    g.globalAlpha = 0.6;
    g.beginPath();
    g.arc(L0.cx, L0.cy, L0.R, 0, Math.PI * 2);
    g.stroke();
    g.globalAlpha = 1;
  }
  // Cross hairs, faint, and the north.
  g.globalAlpha = 0.5;
  g.beginPath();
  g.moveTo(L0.cx - L0.R, L0.cy);
  g.lineTo(L0.cx + L0.R, L0.cy);
  g.moveTo(L0.cx, L0.cy - L0.R);
  g.lineTo(L0.cx, L0.cy + L0.R);
  g.stroke();
  g.globalAlpha = 1;
  const nSize = Math.max(9, Math.min(18, L0.R * 0.1));
  text(g, ctx, ctx.t(T.north), L0.cx, L0.cy - L0.R + nSize * 1.05, { size: nSize, bold: true, color: c.inkDim, align: 'center' });
  // Home.
  g.fillStyle = c.ink;
  g.beginPath();
  g.arc(L0.cx, L0.cy, Math.max(2, L0.R * 0.018), 0, Math.PI * 2);
  g.fill();
  g.restore();
}

export const radar = defineWidget({
  id: 'radar',
  name: L('Radar', 'Radar', 'Radar', '雷达', '雷達'),
  description: L(
    'The planes around your place seen from above, live: each turned to its heading and coloured by its altitude, with a short trail, its callsign and altitude.',
    'Los aviones alrededor de tu lugar vistos desde arriba, en directo: cada uno orientado a su rumbo y con el color de su altura, con una estela corta, su indicativo y su altura.',
    'Die Flugzeuge um deinen Ort von oben gesehen, live: jedes nach seinem Kurs ausgerichtet und nach Höhe gefärbt, mit kurzer Spur, Rufzeichen und Höhe.',
    '从上方实时俯瞰你所在位置周围的飞机：每架按航向朝向、按高度着色，附带短航迹、呼号和高度。',
    '從上方即時俯瞰你所在位置周圍的飛機：每架依航向朝向、依高度著色，附帶短航跡、呼號和高度。',
  ),
  icon: 'radar',
  category: 'info',
  tags: ['planes', 'flights', 'ads-b', 'radar', 'aviation'],
  size: { min: { w: 160, h: 160 }, preferred: { w: 420, h: 420 } },
  options: radarOptions,
  sources: [SOURCE],
  redraw: ({ options }) => {
    const ms = MOTION_MS[(options as Opts).motion] ?? 500;
    return ms ? { everyMs: ms } : 'never';
  },
  empty: ({ sources, now }) => {
    const sky = skyOf(sources);
    return !!sky && !sky.needsPlace && planesNow(sky, now).length === 0;
  },
  ...(can('touch')
    ? {
        viewMs: 60_000,
        tap: (ctx: sdk.TapContext<Opts, unknown, View>) => {
          const sky = skyOf(ctx.sources);
          if (!sky?.place) return { pass: true };
          const lay = radarLayout(ctx.box, sky, ctx.now, ctx.view);
          const reach = Math.max(14, lay.R * 0.12);
          let best: (typeof lay.planes)[number] | undefined;
          let bestD = reach;
          for (const p of lay.planes) {
            const d = Math.hypot(p.x - ctx.event.x, p.y - ctx.event.y);
            if (d < bestD) (best = p), (bestD = d);
          }
          if (!best || best.hex === ctx.view?.hex) return { view: null };
          return { view: { hex: best.hex } };
        },
      }
    : {}),
  render(g, ctx) {
    const c = ctx.theme.colors;
    const sky = skyOf(ctx.sources);
    if (!sky) return;
    const { box } = ctx;
    if (sky.needsPlace || !sky.place) {
      text(g, ctx, ctx.t(T.noPlace), box.x + box.w / 2, box.y + box.h / 2, { size: Math.max(10, Math.min(18, box.w * 0.06)), color: c.inkDim, align: 'center', maxW: box.w });
      return;
    }
    const units = unitsFor(ctx.options.units, ctx.locale);
    const [unitKm, unitName] = units === 'aviation' ? [KM_PER_NM, 'NM'] : units === 'imperial' ? [1.609344, 'mi'] : [1, 'km'];
    const view = (ctx.view as View) ?? undefined;
    const lay = radarLayout(box, sky, ctx.now, view);
    const picked = view ? lay.planes.find((p) => p.hex === view.hex) : undefined;
    if (sky.window) drawWindow(g, ctx, lay, sky.window);
    drawRings(g, ctx, lay, sky.radiusKm, unitKm);
    // With a window, the planes it doesn't show step back.
    const dim = (p: Seen) => !!sky.window && !p.inWindow && p !== picked;

    // Inside the circle only.
    g.save();
    g.beginPath();
    g.arc(lay.cx, lay.cy, lay.R + 1, 0, Math.PI * 2);
    g.clip();
    const glyph = Math.max(8, Math.min(30, lay.R * 0.11));
    const home = homeOf(sky)!;
    // Trails first, under every plane.
    if (ctx.options.showTrails) {
      for (const p of lay.planes) {
        const pts = [...p.trail.map(([lat, lon]) => toXY(home, { lat, lon })).map(({ x, y }) => ({ x: lay.cx + x * lay.scale, y: lay.cy - y * lay.scale })), { x: p.x, y: p.y }];
        if (pts.length < 2) {
          // No earlier position yet: a short tail behind it, along its heading.
          if (p.track === undefined || !p.gsKt) continue;
          const back = destination(p.now, p.track + 180, (p.gsKt * KM_PER_NM * 30) / 3600);
          const b = toXY(home, back);
          pts.unshift({ x: lay.cx + b.x * lay.scale, y: lay.cy - b.y * lay.scale });
        }
        const color = dim(p) ? alpha(altitudeColor(ctx.theme, p), 0.45) : altitudeColor(ctx.theme, p);
        g.lineWidth = Math.max(1, glyph * 0.12);
        g.lineCap = 'round';
        for (let i = 1; i < pts.length; i++) {
          g.strokeStyle = alpha(color, 0.12 + (0.5 * i) / pts.length);
          g.beginPath();
          g.moveTo(pts[i - 1]!.x, pts[i - 1]!.y);
          g.lineTo(pts[i]!.x, pts[i]!.y);
          g.stroke();
        }
      }
    }
    g.restore();
    // The planes, the highest first, so the low ones (the ones to look at) are on top.
    const order = [...lay.planes].sort((a, b) => (b.altFt ?? 0) - (a.altFt ?? 0));
    for (const p of order) drawPlane(g, p.x, p.y, p.track, p === picked ? glyph * 1.3 : glyph, dim(p) ? alpha(altitudeColor(ctx.theme, p), 0.45) : altitudeColor(ctx.theme, p), p);
    if (picked) {
      g.strokeStyle = c.accent;
      g.lineWidth = Math.max(1.5, glyph * 0.1);
      g.beginPath();
      g.arc(picked.x, picked.y, glyph * 0.95, 0, Math.PI * 2);
      g.stroke();
    }
    // Labels: the picked one, those seen through the window, then the nearest; none over another or over a plane.
    const taken: Rect[] = lay.planes.map((p) => ({ x: p.x - glyph / 2, y: p.y - glyph / 2, w: glyph, h: glyph }));
    if (ctx.options.showLabels && lay.R >= 75) {
      const size = Math.max(9, Math.min(16, lay.R * 0.065));
      const first = (p: Seen) => (p === picked ? 0 : sky.window && p.inWindow ? 1 : 2);
      for (const p of [...lay.planes].sort((a, b) => first(a) - first(b))) {
        const label = lay.R >= 150 || p === picked ? [nameOf(p), altitudeShort(p.altFt, units, ctx.locale)].filter(Boolean).join(' · ') : nameOf(p);
        const w = measure(g, ctx, label, size);
        const left = p.x + glyph * 0.7 + w > box.x + box.w;
        const r = { x: left ? p.x - glyph * 0.7 - w : p.x + glyph * 0.7, y: p.y - size * 0.55, w, h: size * 1.1 };
        if (r.x < box.x || r.y < box.y || r.y + r.h > box.y + box.h - size) continue;
        if (taken.some((q) => overlaps(r, q))) continue;
        taken.push(r);
        text(g, ctx, label, r.x, p.y + size * 0.36, { size, color: p === picked || (sky.window && p.inWindow) ? c.ink : dim(p) ? c.inkFaint : c.inkDim });
      }
    }
    drawRingLabels(g, ctx, lay, sky.radiusKm, unitKm, unitName, taken, sky.window);

    // Nothing in the circle: said quietly in the middle.
    if (!lay.planes.length) {
      const size = Math.max(10, Math.min(20, lay.R * 0.11));
      text(g, ctx, ctx.t(T.clear), lay.cx, lay.cy + lay.R * 0.32, { size, color: c.inkDim, align: 'center', maxW: lay.R * 1.6 });
    }

    // The picked plane's line, at the foot.
    if (picked && lay.foot) {
      const y = box.y + box.h - lay.foot * 0.3;
      const line = [nameOf(picked), airlineOf(picked), modelOf(picked), routeText(picked, false, ctx.locale), altitude(picked.altFt, units, ctx.locale, picked.ground)].filter(Boolean).join(' · ');
      const size = fit(g, ctx, line, box.w, Math.round(lay.foot * 0.62), 8);
      text(g, ctx, line, box.x + box.w / 2, y, { size, color: c.ink, align: 'center', maxW: box.w });
    }

    // Corners: the status (only when something is off) and the credit.
    const small = Math.max(8, Math.min(12, Math.min(box.w, box.h) * 0.04));
    const bottom = box.y + box.h - (lay.foot ? lay.foot : 0) - small * 0.3;
    const note = statusNote(ctx, sky);
    const cornerW = Math.max(0, (box.w - lay.R * 1.4) / 2 + lay.R * 0.55);
    if (note) text(g, ctx, note, box.x, bottom, { size: small, color: c.warn, maxW: Math.max(box.w * 0.5, cornerW) });
    if (fromAdsbLol(sky)) {
      const credit = measure(g, ctx, CREDIT, small) <= cornerW ? CREDIT : CREDIT_SHORT;
      text(g, ctx, credit, box.x + box.w, bottom, { size: small, color: c.inkFaint, align: 'right', maxW: note ? box.w * 0.45 : box.w });
    }
    if (ctx.touch && !view && lay.planes.length && box.h > 220) text(g, ctx, ctx.t(T.tap), box.x, box.y + small, { size: small, color: c.inkFaint, maxW: cornerW });
  },
  demo: ({ now }) => ({ sources: { [SOURCE]: demoSky(now) } }),
});
