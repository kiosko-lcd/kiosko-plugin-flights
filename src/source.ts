/**
 * `flights/sky`: the planes around the user's place, from adsb.lol's open
 * ADS-B network and, if the user has one, their own receiver; with the
 * route each one is flying when it is known.
 *
 * It runs only while a widget that shows it can come on a panel (or while
 * `flights/overhead` watches for alerts, if the user turned that on), once
 * for all of them: one question to adsb.lol per read at most, however many
 * screens and widgets show it.
 *
 * - adsb.lol: asked at the pace its quota allows (see budget.ts), around
 *   the place rounded to a kilometre, with the circle widened to match and
 *   a margin for planes about to come in; the exact cut is made here.
 * - The receiver: its `aircraft.json` at every read (it is on the user's
 *   network, and it is theirs).
 * - Routes: once per new callsign, kept (see routes.ts).
 *
 * Each plane keeps its last real positions (the radar's trail) and, when a
 * new position comes, where the radar had it by then, to glide there.
 */
import { createHttp, defineSource, HttpError, locationOptions, placeOf, t, type HttpClient, type Infer } from '@kiosko/sdk';
import { createHash } from 'node:crypto';
import { afterAnswer, afterFailure, afterRefusal, nextAt, type Budget } from './budget.ts';
import { demoSky } from './demo.ts';
import { blurPlace, deadReckon, distanceKm, type LatLon } from './geo.ts';
import { paintedAt } from './motion.ts';
import { windowOf, windowOptions } from './window.ts';
import { flushDue, forgetStore, keep, loadCached } from './store.ts';
import { L } from './i18n.ts';
import { mergeFeeds, parseAircraft } from './readsb.ts';
import { fresh, LOOKUPS_PER_READ, parseRouteFile, prune, routable, routeUrl, withRoutes, type RouteEntry } from './routes.ts';
import type { Feed, FeedState, Plane, SkyData, TrailPoint } from './types.ts';
import { AGENT } from './version.ts';

export const SOURCE = 'flights/sky';
export const ADSBLOL_HOST = 'api.adsb.lol';

/** Planes this much beyond the circle are kept too: the radar flies them in before the next answer. */
export const MARGIN_KM = 30;
/** adsb.lol's answer is shown this long at most without a new one (the radar moves the planes on meanwhile). */
export const ADSBLOL_KEEP_MS = 10 * 60_000;
/** A receiver's planes, this long. */
export const RECEIVER_KEEP_MS = 60_000;
/** Trail: real positions no older than this, this many at most. */
export const TRAIL_MS = 6 * 60_000;
export const TRAIL_POINTS = 8;
/** A jump larger than this when a new position comes is not glided over: the plane turned or the old one was wrong. */
export const MAX_FIX_KM = 8;
/** A receiver's answer, at most. */
const RECEIVER_MAX_BYTES = 4 * 1024 * 1024;

export const skyOptions = t.object({
  radiusKm: t.integer({
    default: 40,
    min: 5,
    max: 150,
    unit: 'km',
    label: L('How far around your place', 'Hasta qué distancia de tu lugar', 'Wie weit um deinen Ort', '你所在位置周围多远', '你所在位置周圍多遠'),
    help: L('The radar’s circle. Planes beyond it are left out.', 'El círculo del radar. Los aviones más allá se dejan fuera.', 'Der Kreis des Radars. Flugzeuge außerhalb werden weggelassen.', '雷达圆圈的范围，范围外的飞机不显示。', '雷達圓圈的範圍，範圍外的飛機不顯示。'),
  }),
  useAdsbLol: t.boolean({
    default: true,
    label: L('Planes from adsb.lol', 'Aviones de adsb.lol', 'Flugzeuge von adsb.lol', '来自 adsb.lol 的飞机', '來自 adsb.lol 的飛機'),
    help: L(
      'A community network of ADS-B receivers, open and free (ODbL). Without a key it answers 500 questions a day, so the plugin asks it every few minutes and moves the planes on by their speed and heading in between. Off: only your own receiver.',
      'Una red comunitaria de receptores ADS-B, abierta y gratuita (ODbL). Sin clave responde 500 preguntas al día, así que el plugin le pregunta cada pocos minutos y entre medias mueve los aviones según su velocidad y rumbo. Apagado: solo tu propio receptor.',
      'Ein offenes, kostenloses Gemeinschaftsnetz von ADS-B-Empfängern (ODbL). Ohne Schlüssel beantwortet es 500 Fragen am Tag; das Plugin fragt daher alle paar Minuten und bewegt die Flugzeuge dazwischen nach Geschwindigkeit und Kurs weiter. Aus: nur dein eigener Empfänger.',
      '一个开放免费的社区 ADS-B 接收网络（ODbL）。无密钥时每天可查询 500 次，因此插件每隔几分钟查询一次，其间按速度和航向推算飞机位置。关闭：只用你自己的接收器。',
      '一個開放免費的社群 ADS-B 接收網路（ODbL）。無金鑰時每天可查詢 500 次，因此外掛每隔幾分鐘查詢一次，其間依速度和航向推算飛機位置。關閉：只用你自己的接收器。',
    ),
  }),
  apiKey: t.string({
    secret: true,
    label: L('adsb.lol key (optional)', 'Clave de adsb.lol (opcional)', 'adsb.lol-Schlüssel (optional)', 'adsb.lol 密钥（可选）', 'adsb.lol 金鑰（選用）'),
    help: L(
      'Free at adsb.lol: 1,000 questions a day on request, 7,200 if you feed the network with a receiver. More questions, fresher planes.',
      'Gratis en adsb.lol: 1.000 preguntas al día si la pides, 7.200 si alimentas la red con un receptor. Más preguntas, aviones más al día.',
      'Kostenlos bei adsb.lol: 1.000 Fragen am Tag auf Anfrage, 7.200, wenn du das Netz mit einem Empfänger speist. Mehr Fragen, aktuellere Flugzeuge.',
      '可在 adsb.lol 免费申请：申请即得每天 1,000 次；用接收器向网络提供数据可得每天 7,200 次。查询越多，飞机位置越新。',
      '可在 adsb.lol 免費申請：申請即得每天 1,000 次；用接收器向網路提供資料可得每天 7,200 次。查詢越多，飛機位置越新。',
    ),
  }),
  receiverUrl: t.string({
    format: 'url',
    risk: 'network',
    placeholder: 'http://192.168.1.50:8080/data/aircraft.json',
    label: L('Your own receiver (optional)', 'Tu propio receptor (opcional)', 'Dein eigener Empfänger (optional)', '你自己的接收器（可选）', '你自己的接收器（選用）'),
    help: L(
      'The aircraft.json of a readsb, dump1090-fa or tar1090 receiver (an RTL-SDR stick and an antenna are enough). Read at every update, and combined with adsb.lol: each plane with its most recent position.',
      'El aircraft.json de un receptor readsb, dump1090-fa o tar1090 (basta un pincho RTL-SDR y una antena). Se lee en cada actualización y se combina con adsb.lol: cada avión con su posición más reciente.',
      'Die aircraft.json eines readsb-, dump1090-fa- oder tar1090-Empfängers (ein RTL-SDR-Stick und eine Antenne genügen). Bei jeder Aktualisierung gelesen und mit adsb.lol kombiniert: jedes Flugzeug mit seiner neuesten Position.',
      'readsb、dump1090-fa 或 tar1090 接收器的 aircraft.json（一个 RTL-SDR 接收棒加天线即可）。每次更新都会读取，并与 adsb.lol 合并：每架飞机取最新位置。',
      'readsb、dump1090-fa 或 tar1090 接收器的 aircraft.json（一個 RTL-SDR 接收棒加天線即可）。每次更新都會讀取，並與 adsb.lol 合併：每架飛機取最新位置。',
    ),
  }),
  ...windowOptions,
  ...locationOptions(),
});

export type SkyOptions = Infer<typeof skyOptions>;

/* ---------- what it keeps between reads ---------- */

interface Kept {
  /** Place, radius and feeds: planes are dropped when it changes. */
  sig: string;
  adsblol: { planes: Plane[]; at: number };
  receiver: { planes: Plane[]; at: number };
  feeds: Partial<Record<Feed, FeedState>>;
  /** Which feeds' planes the last data had (an answer too old drops them). */
  alive: string;
  last?: SkyData;
}

let kept: Kept | null = null;
let budgets: Record<string, Budget> | null = null;
let routes: Record<string, RouteEntry> | null = null;
let shared: HttpClient | null = null;

/** Forgets what was read (a new process, the tests). */
export function forgetSky(): void {
  kept = null;
  budgets = null;
  routes = null;
  shared = null;
  forgetStore();
}

const httpOf = (fetchImpl: typeof fetch | undefined, now: number) => (fetchImpl ? createHttp({ agent: AGENT, fetch: fetchImpl, now: () => now }) : (shared ??= createHttp({ agent: AGENT })));

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 160);
/** The quota is the IP's without a key, the key's with one: kept apart, the key never written as it is. */
const quotaKey = (apiKey: string) => (apiKey ? `key:${createHash('sha256').update(apiKey).digest('hex').slice(0, 12)}` : 'ip');

export const adsbLolUrl = (p: LatLon, radiusKm: number) => {
  const b = blurPlace(p, radiusKm + MARGIN_KM);
  return `https://${ADSBLOL_HOST}/v2/point/${b.lat}/${b.lon}/${b.radiusNm}`;
};

interface ReadDeps {
  fetch?: typeof fetch;
}

/** One read: what is due is asked, the rest comes from what was kept. */
export async function readSky(ctx: { options: SkyOptions; location?: { latitude: number; longitude: number; name?: string }; now: number; signal?: AbortSignal; cacheDir?: string; log?: (m: string) => void }, deps: ReadDeps = {}): Promise<SkyData> {
  const { options: o, now } = ctx;
  const place = placeOf(o, ctx.location);
  const radiusKm = o.radiusKm;
  if (!place) return { needsPlace: true, radiusKm, planes: [], at: now, feeds: {} };
  const home = { lat: place.latitude, lon: place.longitude };
  const receiverUrl = o.receiverUrl.trim();
  const apiKey = o.apiKey.trim();
  const sig = JSON.stringify([home.lat, home.lon, radiusKm, o.useAdsbLol, receiverUrl, quotaKey(apiKey)]);
  if (!kept || kept.sig !== sig) kept = { sig, adsblol: { planes: [], at: 0 }, receiver: { planes: [], at: 0 }, feeds: {}, alive: '' };
  const k = kept;
  const http = httpOf(deps.fetch, now);
  let changed = !k.last;
  const window = windowOf(o);
  if (JSON.stringify(window) !== JSON.stringify(k.last?.window)) changed = true;
  flushDue(now);

  // adsb.lol, when its quota allows.
  if (o.useAdsbLol) {
    budgets ??= loadCached<Record<string, Budget>>(ctx.cacheDir, 'adsblol-quota.json') ?? {};
    const qk = quotaKey(apiKey);
    let b = budgets[qk] ?? {};
    if (now >= nextAt(b, now)) {
      changed = true;
      try {
        const r = await http.json<unknown>(adsbLolUrl(home, radiusKm), { noCache: true, ...(ctx.signal ? { signal: ctx.signal } : {}), ...(apiKey ? { headers: { 'x-api-key': apiKey } } : {}) });
        k.adsblol = { planes: parseAircraft(r.data, home, 'adsblol', now), at: now };
        b = afterAnswer(b, r.headers, now);
        k.feeds.adsblol = { okAt: now };
      } catch (err) {
        const refused = err instanceof HttpError && err.status === 429;
        b = refused ? afterRefusal(b, err.retryAt, now) : afterFailure(b, now);
        k.feeds.adsblol = { ...(k.feeds.adsblol?.okAt ? { okAt: k.feeds.adsblol.okAt } : {}), error: refused ? 'adsb.lol: daily quota used up' : errorText(err), ...(refused ? { limited: true } : {}) };
        ctx.log?.(`adsb.lol: ${errorText(err)}`);
      }
      budgets[qk] = b;
      // A refusal at once: a restart right after it must not ask again.
      keep(ctx.cacheDir, 'adsblol-quota.json', budgets, now, !!b.limited);
    }
    k.feeds.adsblol = { ...k.feeds.adsblol, nextAt: nextAt(b, now) };
  } else if (k.feeds.adsblol) {
    delete k.feeds.adsblol;
  }

  // The user's receiver, at every read.
  if (receiverUrl) {
    changed = true;
    try {
      const r = await http.text(receiverUrl, { noCache: true, maxBytes: RECEIVER_MAX_BYTES, ...(ctx.signal ? { signal: ctx.signal } : {}) });
      k.receiver = { planes: parseAircraft(JSON.parse(r.data), home, 'receiver', now), at: now };
      k.feeds.receiver = { okAt: now };
    } catch (err) {
      k.feeds.receiver = { ...(k.feeds.receiver?.okAt ? { okAt: k.feeds.receiver.okAt } : {}), error: errorText(err) };
      ctx.log?.(`receiver: ${errorText(err)}`);
    }
  } else if (k.feeds.receiver) {
    delete k.feeds.receiver;
  }

  // Routes of new callsigns, a few per read.
  routes ??= loadCached<Record<string, RouteEntry>>(ctx.cacheDir, 'routes.json') ?? {};
  const fromA = now - k.adsblol.at < ADSBLOL_KEEP_MS ? k.adsblol.planes : [];
  const fromR = now - k.receiver.at < RECEIVER_KEEP_MS ? k.receiver.planes : [];
  const alive = `${fromA.length ? 'a' : ''}${fromR.length ? 'r' : ''}`;
  if (alive !== k.alive) (changed = true), (k.alive = alive);
  let planes = mergeFeeds(fromA, fromR).filter((p) => p.distKm <= radiusKm + MARGIN_KM);
  const wanted = [...new Set(planes.map((p) => p.callsign).filter(routable))].filter((cs) => !fresh(routes![cs], now));
  wanted.sort((a, b) => nearest(planes, a) - nearest(planes, b));
  let looked = 0;
  for (const cs of wanted.slice(0, LOOKUPS_PER_READ)) {
    if (ctx.signal?.aborted) break;
    try {
      const r = await http.text(routeUrl(cs), { ...(ctx.signal ? { signal: ctx.signal } : {}) });
      routes[cs] = { airports: parseRouteFile(JSON.parse(r.data)), at: now };
    } catch (err) {
      // Not found is an answer (no route for that callsign); anything else is asked again later.
      if (err instanceof HttpError && err.status === 404) routes[cs] = { airports: [], at: now };
      else break;
    }
    looked++;
  }
  if (looked) {
    changed = true;
    routes = prune(routes, now);
    keep(ctx.cacheDir, 'routes.json', routes, now);
  }

  if (!changed && k.last) return k.last;
  planes = withRoutes(continueFrom(k.last?.planes ?? [], planes, now), routes).sort((a, b) => a.distKm - b.distKm);
  const name = place.name;
  k.last = { place: { latitude: home.lat, longitude: home.lon, ...(name ? { name } : {}) }, radiusKm, planes, at: now, feeds: structuredClone(k.feeds), ...(window ? { window } : {}) };
  return k.last;
}

const nearest = (planes: Plane[], cs: string) => Math.min(...planes.filter((p) => p.callsign === cs).map((p) => p.distKm));

/**
 * The new planes, each with its trail (its earlier real positions) and,
 * when its position is new, where the radar had painted it by then, to
 * glide from there.
 */
export function continueFrom(before: Plane[], now: Plane[], at: number): Plane[] {
  const prev = new Map(before.map((p) => [p.hex, p]));
  return now.map((p) => {
    const was = prev.get(p.hex);
    if (!was) return p;
    if (p.at <= was.at) return { ...p, lat: was.lat, lon: was.lon, at: was.at, trail: was.trail, ...(was.fix ? { fix: was.fix } : {}), distKm: was.distKm, bearing: was.bearing };
    const trail: TrailPoint[] = [...was.trail, [was.lat, was.lon, was.at] as TrailPoint].filter((t) => p.at - t[2] <= TRAIL_MS).slice(-TRAIL_POINTS);
    // Both where the radar had it and where the new position puts it, now: the radar glides from one to the other.
    const painted = paintedAt(was, at);
    const here = deadReckon(p, at);
    const off = distanceKm(painted, here);
    const fix = off > 0.05 && off < MAX_FIX_KM ? { dLat: painted.lat - here.lat, dLon: painted.lon - here.lon, at } : undefined;
    return { ...p, trail, ...(fix ? { fix } : {}) };
  });
}

export const skySource = defineSource({
  id: 'sky',
  name: L('Planes around you', 'Aviones a tu alrededor', 'Flugzeuge um dich herum', '你周围的飞机', '你周圍的飛機'),
  description: L(
    'Planes near your place from adsb.lol’s open ADS-B network and, if you have one, your own receiver, with where they come from and go to.',
    'Los aviones cerca de tu lugar, de la red ADS-B abierta de adsb.lol y, si tienes, de tu propio receptor, con de dónde vienen y adónde van.',
    'Flugzeuge in der Nähe deines Ortes aus dem offenen ADS-B-Netz von adsb.lol und, falls vorhanden, deinem eigenen Empfänger, mit Start und Ziel.',
    '你所在位置附近的飞机，来自 adsb.lol 的开放 ADS-B 网络以及你自己的接收器（如有），并显示出发地和目的地。',
    '你所在位置附近的飛機，來自 adsb.lol 的開放 ADS-B 網路以及你自己的接收器（如有），並顯示出發地和目的地。',
  ),
  options: skyOptions,
  intervalMs: 10_000,
  minIntervalMs: 5_000,
  timeoutMs: 20_000,
  read: (ctx) => readSky(ctx),
  demo: ({ now }) => demoSky(now),
});
