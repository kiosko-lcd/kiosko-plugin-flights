/**
 * readsb's aircraft format, the one adsb.lol's API answers with (`ac`) and a
 * receiver's `aircraft.json` serves (`aircraft`, from readsb, dump1090-fa or
 * tar1090): one object per plane, with its position's age in seconds
 * (`seen_pos`) against the answer's `now` (ms on adsb.lol, seconds in an
 * aircraft.json).
 */
import { bearingDeg, distanceKm, type LatLon } from './geo.ts';
import type { Feed, Plane } from './types.ts';

/** A position older than this when it was served is too old to show. */
export const MAX_POSITION_AGE_MS = 60_000;

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/** The answer's own clock, in ms: adsb.lol says ms, an aircraft.json seconds. */
export function nowOf(body: unknown, fallback: number): number {
  const n = num((body as { now?: unknown } | null)?.now);
  if (n === undefined) return fallback;
  return n < 1e11 ? Math.round(n * 1000) : n;
}

/** The planes of one answer, with a position no older than a minute, measured from `home`. */
export function parseAircraft(body: unknown, home: LatLon, from: Feed, fallbackNow: number): Plane[] {
  const b = body as { ac?: unknown; aircraft?: unknown } | null;
  const list = Array.isArray(b?.ac) ? b.ac : Array.isArray(b?.aircraft) ? b.aircraft : [];
  const now = nowOf(body, fallbackNow);
  const out: Plane[] = [];
  for (const raw of list as Record<string, unknown>[]) {
    if (!raw || typeof raw !== 'object') continue;
    const hex = str(raw.hex)?.toLowerCase();
    const lat = num(raw.lat);
    const lon = num(raw.lon);
    if (!hex || lat === undefined || lon === undefined) continue;
    const age = (num(raw.seen_pos) ?? num(raw.seen) ?? 0) * 1000;
    if (age > MAX_POSITION_AGE_MS) continue;
    const ground = raw.alt_baro === 'ground';
    const alt = ground ? 0 : (num(raw.alt_baro) ?? num(raw.alt_geom));
    const p: Plane = {
      hex,
      lat,
      lon,
      at: now - Math.round(age),
      from,
      trail: [],
      distKm: distanceKm(home, { lat, lon }),
      bearing: bearingDeg(home, { lat, lon }),
    };
    const callsign = str(raw.flight);
    if (callsign) p.callsign = callsign.toUpperCase();
    const reg = str(raw.r);
    if (reg) p.reg = reg;
    const type = str(raw.t);
    if (type) p.type = type.toUpperCase();
    const desc = str(raw.desc);
    if (desc) p.desc = desc;
    const operator = str(raw.ownOp);
    if (operator) p.operator = operator;
    const category = str(raw.category);
    if (category) p.category = category;
    if (alt !== undefined) p.altFt = alt;
    if (ground) p.ground = true;
    const gs = num(raw.gs);
    if (gs !== undefined) p.gsKt = gs;
    const track = num(raw.track) ?? num(raw.true_heading);
    if (track !== undefined) p.track = track;
    const vrate = num(raw.baro_rate) ?? num(raw.geom_rate);
    if (vrate !== undefined) p.vrateFpm = vrate;
    const squawk = str(raw.squawk);
    if (squawk) p.squawk = squawk;
    out.push(p);
  }
  return out;
}

/**
 * The planes of several feeds as one list: each plane once, by its
 * address, with the most recent position any feed has of it; what one feed
 * knows and the other doesn't (a type, a callsign) is kept.
 */
export function mergeFeeds(...feeds: Plane[][]): Plane[] {
  const by = new Map<string, Plane>();
  for (const list of feeds) {
    for (const p of list) {
      const had = by.get(p.hex);
      if (!had) {
        by.set(p.hex, p);
        continue;
      }
      const [newer, older] = p.at > had.at ? [p, had] : [had, p];
      by.set(p.hex, { ...older, ...stripUndefined(newer) });
    }
  }
  return [...by.values()];
}

const stripUndefined = <T extends object>(o: T): Partial<T> => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
