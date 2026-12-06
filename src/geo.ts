/**
 * The geometry of the sky over the user's place: distances and bearings on
 * the sphere, where a plane will be in a few seconds at its speed and
 * heading (dead reckoning), whether it lies on the path between two
 * airports, and the flat map the radar paints (good to well under a metre
 * per kilometre within the 100 km a radar shows).
 */

/** Mean Earth radius, km. */
export const EARTH_KM = 6371.0088;
export const KM_PER_NM = 1.852;
/** Knots to km per millisecond. */
const KT_TO_KM_PER_MS = KM_PER_NM / 3_600_000;

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
/** An angle in degrees brought to 0 ≤ a < 360. */
export const norm360 = (a: number) => ((a % 360) + 360) % 360;

export interface LatLon {
  lat: number;
  lon: number;
}

/** Great-circle distance, km (haversine). */
export function distanceKm(a: LatLon, b: LatLon): number {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial bearing from `a` to `b`, degrees clockwise from true north (0–360). */
export function bearingDeg(a: LatLon, b: LatLon): number {
  const φ1 = rad(a.lat);
  const φ2 = rad(b.lat);
  const dλ = rad(b.lon - a.lon);
  const y = Math.sin(dλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(dλ);
  return norm360(deg(Math.atan2(y, x)));
}

/** The point `km` away from `p` along the great circle that leaves it at `bearing`. */
export function destination(p: LatLon, bearing: number, km: number): LatLon {
  const δ = km / EARTH_KM;
  const θ = rad(bearing);
  const φ1 = rad(p.lat);
  const λ1 = rad(p.lon);
  const φ2 = Math.asin(Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ));
  const λ2 = λ1 + Math.atan2(Math.sin(θ) * Math.sin(δ) * Math.cos(φ1), Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2));
  return { lat: deg(φ2), lon: ((deg(λ2) + 540) % 360) - 180 };
}

/**
 * Where a plane seen at `p` at time `at`, flying `gsKt` knots over the
 * ground on `track`, is at `now`: straight on along its great circle. Not
 * moving forward without a speed or a heading, nor backwards in time.
 */
export function deadReckon(p: LatLon & { at: number; gsKt?: number; track?: number }, now: number): LatLon {
  const dt = now - p.at;
  if (!(dt > 0) || p.gsKt === undefined || p.track === undefined || !(p.gsKt > 0)) return { lat: p.lat, lon: p.lon };
  return destination(p, p.track, p.gsKt * KT_TO_KM_PER_MS * dt);
}

/**
 * Signed distance (km) from `p` to the great circle from `a` to `b`
 * (positive to the right of the path), and how far along that path its foot
 * lies from `a` (negative: behind `a`).
 */
export function crossAlong(p: LatLon, a: LatLon, b: LatLon): { crossKm: number; alongKm: number } {
  const δ13 = distanceKm(a, p) / EARTH_KM;
  const θ13 = rad(bearingDeg(a, p));
  const θ12 = rad(bearingDeg(a, b));
  const δxt = Math.asin(Math.max(-1, Math.min(1, Math.sin(δ13) * Math.sin(θ13 - θ12))));
  const δat = Math.acos(Math.max(-1, Math.min(1, Math.cos(δ13) / Math.cos(δxt))));
  const sign = Math.cos(θ13 - θ12) >= 0 ? 1 : -1;
  return { crossKm: δxt * EARTH_KM, alongKm: sign * δat * EARTH_KM };
}

/** The smallest angle between two headings, 0–180°. */
export const angleBetween = (a: number, b: number) => {
  const d = Math.abs(norm360(a) - norm360(b));
  return d > 180 ? 360 - d : d;
};

/** One of the eight compass points a bearing is closest to: 0 = N, 1 = NE … 7 = NW. */
export const compassIndex = (bearing: number) => Math.round(norm360(bearing) / 45) % 8;

/**
 * The place as sent to the network: rounded to two decimals (about a
 * kilometre), and the radius widened by that much so nothing inside the
 * user's circle is left out; the exact filter is made here.
 */
export function blurPlace(p: LatLon, radiusKm: number): { lat: number; lon: number; radiusNm: number } {
  const lat = Math.round(p.lat * 100) / 100;
  const lon = Math.round(p.lon * 100) / 100;
  const slack = distanceKm(p, { lat, lon });
  return { lat, lon, radiusNm: Math.min(250, Math.ceil((radiusKm + slack + 0.5) / KM_PER_NM)) };
}

/**
 * The radar's flat map around `home`: east and north in km
 * (equirectangular, its scale taken at the home's latitude).
 */
export function toXY(home: LatLon, p: LatLon): { x: number; y: number } {
  const k = (Math.PI / 180) * EARTH_KM;
  let dLon = p.lon - home.lon;
  if (dLon > 180) dLon -= 360;
  if (dLon < -180) dLon += 360;
  return { x: dLon * k * Math.cos(rad(home.lat)), y: (p.lat - home.lat) * k };
}
