/**
 * Where a flight comes from and goes to, by its callsign: the routes of
 * Virtual Radar Server's standing data (CC0), as adsb.lol serves them one
 * file per callsign from its mirror (`vrs-standing-data.adsb.lol`, a static
 * site behind a CDN, outside the API's quota).
 *
 * A callsign is often reused (the same number flown on other days to other
 * places), so a route is only believed when the plane is where that route
 * would put it: near the great circle between its airports, between them,
 * and flying towards the next one. Asked once per callsign and kept: a
 * route for half a day, "no route" for six hours.
 */
import { angleBetween, bearingDeg, crossAlong, distanceKm, type LatLon } from './geo.ts';
import type { Airport, Plane, Route } from './types.ts';

export const ROUTES_HOST = 'vrs-standing-data.adsb.lol';
export const ROUTE_TTL_MS = 12 * 3600_000;
export const NO_ROUTE_TTL_MS = 6 * 3600_000;
/** New callsigns looked up in one read, at most (the rest, in the next ones). */
export const LOOKUPS_PER_READ = 6;
/** Callsigns kept, at most. */
export const MAX_KEPT = 1500;

/** A callsign the route data can have: an airline's three letters and a flight number, no registration. */
const CALLSIGN = /^[A-Z]{3}[0-9][0-9A-Z]{0,4}$/;
export const routable = (cs: string | undefined): cs is string => !!cs && CALLSIGN.test(cs);

export const routeUrl = (cs: string) => `https://${ROUTES_HOST}/routes/${cs.slice(0, 2)}/${cs}.json`;

/** The airports a route file lists, in the order they are flown (two for most; more for a flight number with stops). */
export function parseRouteFile(body: unknown): Airport[] {
  const list = (body as { _airports?: unknown } | null)?._airports;
  if (!Array.isArray(list)) return [];
  const out: Airport[] = [];
  for (const a of list as Record<string, unknown>[]) {
    const icao = typeof a?.icao === 'string' ? a.icao : '';
    const lat = typeof a?.lat === 'number' ? a.lat : NaN;
    const lon = typeof a?.lon === 'number' ? a.lon : NaN;
    if (!icao || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const city = typeof a.location === 'string' && a.location.trim() ? a.location.trim() : typeof a.name === 'string' ? a.name.trim() : icao;
    out.push({ icao, ...(typeof a.iata === 'string' && a.iata ? { iata: a.iata } : {}), city: city.replace(/ Island$/, ''), lat, lon });
  }
  return out;
}

/** How far off the path between two airports a plane on that flight may be (airways are not great circles), km. */
const crossLimit = (legKm: number) => Math.max(60, Math.min(250, legKm * 0.12));

/**
 * The leg of `airports` the plane is flying, if one fits where it is and
 * where it heads; none if the route is someone else's flight.
 */
export function plausibleLeg(airports: Airport[], plane: LatLon & { track?: number; ground?: boolean }): Route | undefined {
  for (let i = 0; i + 1 < airports.length; i++) {
    const a = airports[i]!;
    const b = airports[i + 1]!;
    const leg = distanceKm(a, b);
    if (leg < 1) continue;
    const { crossKm, alongKm } = crossAlong(plane, a, b);
    // Near either end (climbing out, coming in), any heading is fine.
    const nearEnd = Math.min(distanceKm(plane, a), distanceKm(plane, b)) < 40;
    if (!nearEnd) {
      if (Math.abs(crossKm) > crossLimit(leg)) continue;
      if (alongKm < -30 || alongKm > leg + 30) continue;
      if (plane.track !== undefined && angleBetween(plane.track, bearingDeg(plane, b)) > 75) continue;
    }
    return { from: a, to: b };
  }
  return undefined;
}

export interface RouteEntry {
  /** The airports of the callsign's route; empty when it has none. */
  airports: Airport[];
  at: number;
}

/** Whether a kept entry is still good at `now`. */
export const fresh = (e: RouteEntry | undefined, now: number): e is RouteEntry => !!e && now - e.at < (e.airports.length ? ROUTE_TTL_MS : NO_ROUTE_TTL_MS);

/** The kept entries, the newest `MAX_KEPT`. */
export function prune(kept: Record<string, RouteEntry>, now: number): Record<string, RouteEntry> {
  const live = Object.entries(kept).filter(([, e]) => fresh(e, now));
  live.sort((a, b) => b[1].at - a[1].at);
  return Object.fromEntries(live.slice(0, MAX_KEPT));
}

/** The planes with the route each one is plausibly flying, from what is kept. */
export function withRoutes(planes: Plane[], kept: Record<string, RouteEntry>): Plane[] {
  return planes.map((p) => {
    const e = p.callsign ? kept[p.callsign] : undefined;
    const route = e?.airports.length ? plausibleLeg(e.airports, p) : undefined;
    if (!route) {
      if (!p.route) return p;
      const { route: _drop, ...rest } = p;
      return rest;
    }
    return { ...p, route };
  });
}
