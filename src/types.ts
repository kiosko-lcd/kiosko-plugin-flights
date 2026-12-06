/** What the source hands the widgets and the alerts: plain data, so it crosses into the screens' threads as it is. */
import type { SkyWindow } from './window.ts';

export interface Airport {
  icao: string;
  iata?: string;
  /** The town it serves, as the route data names it ("Alicante", "Tenerife Island"). */
  city: string;
  lat: number;
  lon: number;
}

/** Where a flight comes from and goes to (the leg it is flying, for a flight number with stops). */
export interface Route {
  from: Airport;
  to: Airport;
}

/** Where a plane was, in the order it flew: [lat, lon, at]. */
export type TrailPoint = [number, number, number];

export interface Plane {
  /** The transponder's 24-bit address, lowercase hex (`~` in front for one without an ICAO address, as readsb writes it). */
  hex: string;
  /** The flight's callsign (`RYR37DK`), trimmed. */
  callsign?: string;
  /** Registration (`EI-DCL`). */
  reg?: string;
  /** ICAO type designator (`B738`). */
  type?: string;
  /** The type in words when the feed says it (readsb's database: `BOEING 737-800`). */
  desc?: string;
  /** The operator when the feed says it. */
  operator?: string;
  /** ADS-B emitter category (`A3` large, `A7` rotorcraft…). */
  category?: string;
  /** Altitude, feet (barometric, else geometric). Missing when unknown. */
  altFt?: number;
  ground?: boolean;
  /** Ground speed, knots. */
  gsKt?: number;
  /** Track over the ground, degrees from true north. */
  track?: number;
  /** Climb (+) or descent (−), feet a minute. */
  vrateFpm?: number;
  squawk?: string;
  lat: number;
  lon: number;
  /** When it was at `lat`, `lon` (epoch ms). */
  at: number;
  /** Which feed brought the position. */
  from: Feed;
  /** Its last real positions before this one, oldest first, for the radar's trail. */
  trail: TrailPoint[];
  /**
   * Where the radar painted it, against this position, when this position
   * came: the radar fades from there to here in a few seconds instead of
   * jumping (`at` = when it came).
   */
  fix?: { dLat: number; dLon: number; at: number };
  route?: Route;
  /** From the home at `at`. */
  distKm: number;
  bearing: number;
}

export type Feed = 'adsblol' | 'receiver';

export interface FeedState {
  /** Last good answer (epoch ms). */
  okAt?: number;
  /** The last read's problem, short and in English (for the status line and Activity). */
  error?: string;
  /** Out of the day's quota until `nextAt`. */
  limited?: boolean;
  /** When it will be asked next (epoch ms). */
  nextAt?: number;
}

export interface SkyData {
  /** The place the sky is around (the user's, never sent anywhere as it is). */
  place?: { latitude: number; longitude: number; name?: string };
  /** No place in Settings nor in the source's options. */
  needsPlace?: boolean;
  radiusKm: number;
  planes: Plane[];
  /** When this was put together (epoch ms). */
  at: number;
  feeds: Partial<Record<Feed, FeedState>>;
  /** The user's window, if they said where it faces. */
  window?: SkyWindow;
}

/** A plane that met the alert's conditions, for `flights/overhead`'s alerts. */
export interface Pass {
  /** First seen meeting them (epoch ms); with `hex`, the alert's id. */
  at: number;
  plane: Plane;
  kind: 'overhead' | 'emergency';
  /** Seen through the user's window: how far off its middle, degrees (negative to the left). */
  windowOffset?: number;
}

export interface OverheadData {
  passes: Pass[];
  /** The source's options that shape the texts (units), as they were. */
  units: Units;
}

export type Units = 'auto' | 'metric' | 'imperial' | 'aviation';
