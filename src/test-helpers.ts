/**
 * For the tests: adsb.lol's real answers around Molina de Segura (Murcia)
 * and the route files of the flights in them (src/fixtures, recorded by
 * scripts/capture.ts), and a `fetch` that serves them and keeps what was
 * asked.
 */
import { readFileSync } from 'node:fs';

// The tests' local times are Spain's, wherever they run (imported first by every test file that needs it).
process.env.TZ = 'Europe/Madrid';

export const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'));

/** Molina de Segura: where the fixtures were recorded around (38.05, -1.21, 60 NM). */
export const MOLINA = { lat: 38.054, lon: -1.207 };

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

export interface Asked {
  url: URL;
  headers: Record<string, string>;
}

/**
 * A `fetch` that answers with the first route whose test matches the URL
 * (`host/path` as a string), 404 otherwise, recording each request.
 */
export function fakeFetch(routes: [RegExp, (url: URL) => Response][]) {
  const asked: Asked[] = [];
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const h = init?.headers instanceof Headers ? Object.fromEntries(init.headers.entries()) : ((init?.headers ?? {}) as Record<string, string>);
    asked.push({ url, headers: Object.fromEntries(Object.entries(h).map(([k, v]) => [k.toLowerCase(), v])) });
    const route = routes.find(([re]) => re.test(`${url.host}${url.pathname}${url.search}`));
    return route ? route[1](url) : new Response('<!DOCTYPE html><title>Page not found</title>', { status: 404, headers: { 'content-type': 'text/html' } });
  }) as typeof globalThis.fetch;
  return { fetch, asked };
}

/** The route files recorded, by callsign. */
export const ROUTE_FILES = ['EZY87AD', 'RAM674K', 'RAM911T', 'RYR36SC', 'RYR37DK', 'RYR8NY', 'SWR7XK', 'TVS2BC', 'WZZ9KC'];

/** adsb.lol and its route files, as they answered: the point query with its quota headers. */
export function adsbLol(snapshot = 'adsblol-point-1', remaining = 480, resetS = 43_200) {
  return fakeFetch([
    [/^api\.adsb\.lol\/v2\/point\//, () => json(fixture(snapshot), 200, { 'x-ratelimit-limit': '500, 500;w=86400', 'x-ratelimit-remaining': String(remaining), 'x-ratelimit-reset': String(resetS) })],
    [/^vrs-standing-data\.adsb\.lol\/routes\//, (u) => {
      const cs = u.pathname.split('/').pop()!.replace('.json', '');
      return ROUTE_FILES.includes(cs) ? json(fixture(`route-${cs}`)) : new Response('<!DOCTYPE html><title>Page not found</title>', { status: 404 });
    }],
  ]);
}
