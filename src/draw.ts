/**
 * What the widgets paint alike: a plane's silhouette turned to its heading,
 * its colour by altitude (from the theme), text cut to fit, the credit
 * adsb.lol's licence asks for and a quiet line when the data is old.
 */
import type { Graphics, RenderContext, Theme } from '@kiosko/sdk';
import { L } from './i18n.ts';
import { isRotorcraft } from './format.ts';
import type { Plane, SkyData } from './types.ts';

type Ctx = RenderContext<any, any>;

/** The credit adsb.lol's data licence (ODbL) asks for, wherever its planes are shown. */
export const CREDIT = 'ADS-B: adsb.lol (ODbL)';
export const CREDIT_SHORT = 'adsb.lol';

function rgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const f = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6);
  const n = Number.parseInt(f, 16);
  return Number.isFinite(n) ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [128, 128, 128];
}

/** `a` blended into `b` by `t` (0 = a, 1 = b). */
export function mix(a: string, b: string, t: number): string {
  const [r1, g1, b1] = rgb(a);
  const [r2, g2, b2] = rgb(b);
  const k = Math.max(0, Math.min(1, t));
  const c = (x: number, y: number) => Math.round(x + (y - x) * k).toString(16).padStart(2, '0');
  return `#${c(r1, r2)}${c(g1, g2)}${c(b1, b2)}`;
}

/** With an alpha: "#rrggbbaa". */
export const alpha = (hex: string, a: number) => `${mix(hex, hex, 0)}${Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, '0')}`;

/**
 * A plane's colour by its altitude, from the theme: low (what you can see
 * and hear) in the accent, cruise in the secondary ink, between them a
 * blend. On the ink theme everything is ink.
 */
export function altitudeColor(theme: Theme, p: Pick<Plane, 'altFt' | 'ground'>): string {
  if (theme.id.startsWith('ink')) return theme.colors.ink;
  if (p.ground) return theme.colors.inkFaint;
  const ft = p.altFt ?? 30_000;
  // 0–5,000 ft: accent; 5,000–25,000 ft: towards the ink; above, the dimmer ink.
  if (ft <= 5000) return theme.colors.accent;
  if (ft <= 25_000) return mix(theme.colors.accent, theme.colors.ink, (ft - 5000) / 20_000);
  return mix(theme.colors.ink, theme.colors.inkDim, Math.min(1, (ft - 25_000) / 15_000));
}

/**
 * A plane seen from above, nose to `heading` (degrees from north, the
 * screen's up), `size` px from nose to tail; a helicopter is a disc with
 * its rotor.
 */
export function drawPlane(g: Graphics, x: number, y: number, heading: number | undefined, size: number, color: string, p?: Pick<Plane, 'category' | 'type'>): void {
  g.save();
  g.translate(x, y);
  g.fillStyle = color;
  g.strokeStyle = color;
  if (p && isRotorcraft(p)) {
    const r = size * 0.22;
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI * 2);
    g.fill();
    g.lineWidth = Math.max(1, size * 0.07);
    g.rotate(((heading ?? 0) * Math.PI) / 180);
    g.beginPath();
    const k = size * 0.34;
    g.moveTo(-k, -k);
    g.lineTo(k, k);
    g.moveTo(k, -k);
    g.lineTo(-k, k);
    g.stroke();
    g.restore();
    return;
  }
  if (heading === undefined) {
    g.beginPath();
    g.arc(0, 0, size * 0.22, 0, Math.PI * 2);
    g.fill();
    g.restore();
    return;
  }
  g.rotate((heading * Math.PI) / 180);
  const s = size / 2;
  g.beginPath();
  // Nose, fuselage, wings, tailplane: a simple airliner in 12 points.
  g.moveTo(0, -s);
  g.lineTo(s * 0.13, -s * 0.72);
  g.lineTo(s * 0.13, -s * 0.2);
  g.lineTo(s * 0.95, s * 0.22);
  g.lineTo(s * 0.95, s * 0.36);
  g.lineTo(s * 0.13, s * 0.18);
  g.lineTo(s * 0.11, s * 0.68);
  g.lineTo(s * 0.4, s * 0.88);
  g.lineTo(s * 0.4, s * 0.98);
  g.lineTo(0, s * 0.9);
  g.lineTo(-s * 0.4, s * 0.98);
  g.lineTo(-s * 0.4, s * 0.88);
  g.lineTo(-s * 0.11, s * 0.68);
  g.lineTo(-s * 0.13, s * 0.18);
  g.lineTo(-s * 0.95, s * 0.36);
  g.lineTo(-s * 0.95, s * 0.22);
  g.lineTo(-s * 0.13, -s * 0.2);
  g.lineTo(-s * 0.13, -s * 0.72);
  g.closePath();
  g.fill();
  g.restore();
}

export interface TextOpts {
  size: number;
  bold?: boolean;
  mono?: boolean;
  color?: string;
  align?: 'left' | 'right' | 'center';
  /** Cut with an ellipsis to this width. */
  maxW?: number;
}

/** Text with the theme's fonts, cut to fit; returns its width. */
export function text(g: Graphics, ctx: Ctx, s: string, x: number, y: number, o: TextOpts): number {
  const family = o.mono ? (o.bold ? ctx.theme.fonts.monoBold : ctx.theme.fonts.mono) : o.bold ? ctx.theme.fonts.sansBold : ctx.theme.fonts.sans;
  const opts = { size: o.size, family, color: o.color ?? ctx.theme.colors.ink, ...(o.align ? { align: o.align } : {}) };
  const t = o.maxW !== undefined ? ctx.kit.truncate(g, s, Math.max(0, o.maxW), opts) : s;
  if (t === '…' && o.maxW !== undefined && o.maxW < o.size) return 0;
  return ctx.kit.drawTracked(g, t, x, y, opts);
}

export function measure(g: Graphics, ctx: Ctx, s: string, size: number, bold = false): number {
  return ctx.kit.measureTracked(g, s, { size, family: bold ? ctx.theme.fonts.sansBold : ctx.theme.fonts.sans });
}

/** The largest size, up to `size` and down to `min`, at which `s` fits in `w`. */
export const fit = (g: Graphics, ctx: Ctx, s: string, w: number, size: number, min: number, bold = false) =>
  ctx.kit.fitSize(g, s, w, { size, family: bold ? ctx.theme.fonts.sansBold : ctx.theme.fonts.sans }, min);

const T = {
  stale: L('planes from {ago}', 'aviones de {ago}', 'Flugzeuge von {ago}', '飞机数据来自{ago}', '飛機資料來自{ago}'),
  limited: L('adsb.lol: day’s quota used', 'adsb.lol: cupo del día gastado', 'adsb.lol: Tageskontingent aufgebraucht', 'adsb.lol：今日额度已用完', 'adsb.lol：今日額度已用完'),
  failing: L('no answer from {who}', 'sin respuesta de {who}', 'keine Antwort von {who}', '{who} 无响应', '{who} 無回應'),
  receiver: L('your receiver', 'tu receptor', 'deinem Empfänger', '你的接收器', '你的接收器'),
};

/**
 * A short, quiet note when what is shown is not fresh: a feed failing, out
 * of quota, or an answer older than it should be. Nothing when all is well.
 */
export function statusNote(ctx: Ctx, sky: SkyData | undefined): string | undefined {
  if (!sky) return undefined;
  const a = sky.feeds.adsblol;
  const r = sky.feeds.receiver;
  const okAt = Math.max(a?.okAt ?? 0, r?.okAt ?? 0);
  if (a?.limited && !(r?.okAt && !r.error)) return ctx.t(T.limited);
  const failing = [a?.error && !a.limited ? 'adsb.lol' : '', r?.error ? ctx.t(T.receiver) : ''].filter(Boolean);
  if (failing.length && (!okAt || ctx.now - okAt > 5 * 60_000)) return okAt ? ctx.t(T.stale).replace('{ago}', ctx.fmt.ago(okAt)) : ctx.t(T.failing).replace('{who}', failing.join(', '));
  if (okAt && ctx.now - okAt > 12 * 60_000) return ctx.t(T.stale).replace('{ago}', ctx.fmt.ago(okAt));
  return undefined;
}

/** Whether the planes come from adsb.lol (and its credit is due). */
export const fromAdsbLol = (sky: SkyData | undefined) => !!sky?.feeds.adsblol || !!sky?.planes.some((p) => p.from === 'adsblol');

/** ↑ / ↓ / → as a little arrow, drawn (fonts have no arrows to rely on). */
export function drawTrend(g: Graphics, x: number, y: number, size: number, dir: number, color: string) {
  g.save();
  g.strokeStyle = color;
  g.fillStyle = color;
  g.lineWidth = Math.max(1.5, size * 0.14);
  g.lineCap = 'round';
  g.translate(x + size / 2, y - size / 2);
  g.rotate(dir > 0 ? -Math.PI / 2 : dir < 0 ? Math.PI / 2 : 0);
  g.beginPath();
  g.moveTo(-size * 0.4, 0);
  g.lineTo(size * 0.3, 0);
  g.stroke();
  g.beginPath();
  g.moveTo(size * 0.45, 0);
  g.lineTo(size * 0.1, -size * 0.3);
  g.lineTo(size * 0.1, size * 0.3);
  g.closePath();
  g.fill();
  g.restore();
}

