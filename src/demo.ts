/**
 * The sample sky of the gallery, the editor and docs/: a Friday evening
 * over Madrid, with the kind of traffic it has (arrivals to Barajas,
 * overflights to the Canaries and the Mediterranean, a police helicopter),
 * seen from a home whose window faces east.
 * Made up: real airlines and airports, invented flights and positions.
 */
import { bearingDeg, destination, distanceKm, norm360 } from './geo.ts';
import type { Airport, Plane, SkyData, TrailPoint } from './types.ts';
import { DEFAULT_ELEVATION, DEFAULT_WIDTH } from './window.ts';

export const DEMO_HOME = { lat: 40.4168, lon: -3.7038 };

const A = (icao: string, iata: string, city: string, lat: number, lon: number): Airport => ({ icao, iata, city, lat, lon });
const MAD = A('LEMD', 'MAD', 'Madrid', 40.4719, -3.5626);
const BCN = A('LEBL', 'BCN', 'Barcelona', 41.2971, 2.0785);
const TFN = A('GCXO', 'TFN', 'Tenerife', 28.4827, -16.3415);
const AMS = A('EHAM', 'AMS', 'Amsterdam', 52.3086, 4.7639);
const LIS = A('LPPT', 'LIS', 'Lisbon', 38.7813, -9.1359);
const PMI = A('LEPA', 'PMI', 'Palma', 39.5517, 2.7388);
const LHR = A('EGLL', 'LHR', 'London', 51.47, -0.4543);
const VLC = A('LEVC', 'VLC', 'Valencia', 39.4893, -0.4816);
const SCQ = A('LEST', 'SCQ', 'Santiago', 42.8963, -8.4151);

interface Spec {
  hex: string;
  callsign?: string;
  reg: string;
  type: string;
  category?: string;
  /** From home: compass bearing and km. */
  bearing: number;
  km: number;
  track: number;
  altFt: number;
  gsKt: number;
  vrateFpm?: number;
  route?: [Airport, Airport];
}

const SPECS: Spec[] = [
  { hex: '3443c4', callsign: 'IBE3412', reg: 'EC-NIA', type: 'A21N', bearing: 52, km: 6.2, track: 22, altFt: 9850, gsKt: 248, vrateFpm: -1100, route: [BCN, MAD] },
  { hex: '4ca9e1', callsign: 'RYR5TK', reg: 'EI-EBK', type: 'B738', bearing: 210, km: 17, track: 205, altFt: 37000, gsKt: 452, route: [AMS, TFN] },
  { hex: '3466c2', callsign: 'VLG7HP', reg: 'EC-NJU', type: 'A20N', bearing: 300, km: 23, track: 95, altFt: 24300, gsKt: 410, vrateFpm: 1800, route: [SCQ, PMI] },
  { hex: '345107', callsign: 'AEA1022', reg: 'EC-MSZ', type: 'B789', bearing: 120, km: 29, track: 290, altFt: 14800, gsKt: 300, vrateFpm: -1400, route: [VLC, LIS] },
  { hex: '406b2f', callsign: 'BAW460', reg: 'G-EUYR', type: 'A320', bearing: 15, km: 34, track: 196, altFt: 6200, gsKt: 210, vrateFpm: -900, route: [LHR, MAD] },
  { hex: '342185', reg: 'EC-KJS', type: 'EC35', category: 'A7', bearing: 255, km: 8.5, track: 140, altFt: 1600, gsKt: 105 },
];

/** The sample planes at `now`, each with a trail of the last minutes. */
export function demoSky(now: number): SkyData {
  const planes: Plane[] = SPECS.map((s) => {
    const pos = destination(DEMO_HOME, s.bearing, s.km);
    const kmPerMin = (s.gsKt * 1.852) / 60;
    const trail: TrailPoint[] = [4, 3, 2, 1].map((m) => {
      const back = destination(pos, norm360(s.track + 180 + m * (s.callsign ? 0 : 6)), kmPerMin * m * 0.3);
      return [back.lat, back.lon, now - m * 30_000];
    });
    const p: Plane = {
      hex: s.hex,
      reg: s.reg,
      type: s.type,
      lat: pos.lat,
      lon: pos.lon,
      at: now - 2000,
      from: 'adsblol',
      trail,
      altFt: s.altFt,
      gsKt: s.gsKt,
      track: s.track,
      distKm: distanceKm(DEMO_HOME, pos),
      bearing: bearingDeg(DEMO_HOME, pos),
      category: s.category ?? 'A3',
    };
    if (s.callsign) p.callsign = s.callsign;
    if (s.vrateFpm !== undefined) p.vrateFpm = s.vrateFpm;
    if (s.route) p.route = { from: s.route[0], to: s.route[1] };
    return p;
  }).sort((a, b) => a.distKm - b.distKm);
  return { place: { latitude: DEMO_HOME.lat, longitude: DEMO_HOME.lon, name: 'Madrid' }, radiusKm: 40, planes, at: now, feeds: { adsblol: { okAt: now - 2000, nextAt: now + 170_000 } }, window: { facing: 90, width: DEFAULT_WIDTH, minElevation: DEFAULT_ELEVATION } };
}
