/**
 * Which planes are in the sky now, from the source's last answer: each moved
 * on to `now` by its speed and heading, kept if it is inside the circle and
 * its position is not too old to trust; and which of them is the one to
 * look at.
 */
import { bearingDeg, distanceKm, type LatLon } from './geo.ts';
import { FT_PER_M } from './format.ts';
import { paintedAt } from './motion.ts';
import type { Plane, SkyData } from './types.ts';
import { offsetDeg, seenThrough } from './window.ts';

/** A position moved on further than this is not shown: the plane may have turned long ago. */
export const MAX_DEAD_RECKON_MS = 6 * 60_000;

export interface Seen extends Plane {
  /** Where it is now (moved on), its distance and bearing from home now. */
  now: LatLon;
  nowKm: number;
  nowBearing: number;
  /** With a window: whether it can be seen through it now, and how far off its middle (degrees, negative to the left). */
  inWindow?: boolean;
  windowOffset?: number;
}

export const homeOf = (sky: SkyData): LatLon | undefined => (sky.place ? { lat: sky.place.latitude, lon: sky.place.longitude } : undefined);

/** The planes inside the circle now, nearest first. */
export function planesNow(sky: SkyData | undefined, now: number, o: { margin?: number } = {}): Seen[] {
  const home = sky && homeOf(sky);
  if (!sky || !home) return [];
  const out: Seen[] = [];
  for (const p of sky.planes) {
    if (now - p.at > MAX_DEAD_RECKON_MS) continue;
    const pos = paintedAt(p, now);
    const km = distanceKm(home, pos);
    if (km > sky.radiusKm + (o.margin ?? 0)) continue;
    const bearing = bearingDeg(home, pos);
    const seen: Seen = { ...p, now: pos, nowKm: km, nowBearing: bearing };
    if (sky.window) {
      seen.inWindow = seenThrough({ km, bearing, ...(p.altFt !== undefined ? { altFt: p.altFt } : {}), ...(p.ground ? { ground: true } : {}) }, sky.window);
      seen.windowOffset = offsetDeg(bearing, sky.window.facing);
    }
    out.push(seen);
  }
  return out.sort((a, b) => a.nowKm - b.nowKm);
}

/** How far it is from you in a straight line, the altitude counted: what makes one plane "the one overhead". */
export const slantKm = (p: Seen) => Math.hypot(p.nowKm, (p.altFt ?? 0) / FT_PER_M / 1000);

/** The planes by how close they are in a straight line, those in the air first; with a window, those seen through it before the rest. */
export function byInterest(planes: Seen[]): Seen[] {
  return [...planes].sort((a, b) => Number(!!a.ground) - Number(!!b.ground) || Number(!a.inWindow) - Number(!b.inWindow) || slantKm(a) - slantKm(b));
}
