/**
 * Where the radar paints a plane between two answers: moved on from its last
 * position by its speed and heading, plus what is left of its glide from
 * where the radar had it when the new position came (see `continueFrom`).
 * Pure: the same plane and the same time give the same point, as an
 * animation must.
 */
import { deadReckon, type LatLon } from './geo.ts';
import type { Plane } from './types.ts';

/** How long the radar takes to glide from where it had a plane to its new position. */
export const GLIDE_MS = 4000;

/** Where the radar paints a plane at `now`: on from its last position, plus what is left of its glide. */
export function paintedAt(p: Pick<Plane, 'lat' | 'lon' | 'at' | 'gsKt' | 'track' | 'fix'>, now: number): LatLon {
  const here = deadReckon(p, now);
  if (!p.fix) return here;
  const left = 1 - (now - p.fix.at) / GLIDE_MS;
  if (left <= 0) return here;
  const k = left * left * (3 - 2 * left); // smoothstep: starts and ends gently
  return { lat: here.lat + p.fix.dLat * k, lon: here.lon + p.fix.dLon * k };
}

