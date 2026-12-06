/**
 * How often adsb.lol may be asked. Without a key it allows 500 questions a
 * day per IP address, in a fixed 24-hour window; with a key, the key's
 * tier (7,200 a day for the people who feed the network). Each answer says
 * how many are left (`x-ratelimit-remaining`) and in how many seconds the
 * window starts again (`x-ratelimit-reset`).
 *
 * The plugin spreads what is left over what is left of the window, keeping
 * a few back, and never asks more often than every `MIN_GAP_MS`: shown all
 * day without a key, about once every three minutes; shown only in the
 * evening, more often. Between answers the radar moves the planes on by
 * their speed and heading. A refusal (429) waits for the time the server
 * gives; a failure waits 30 s, then twice as long each time, up to ten
 * minutes.
 */

export const MIN_GAP_MS = 10_000;
/** Without any answer yet to say the quota: as if a whole keyless day were left. */
export const DEFAULT_GAP_MS = 60_000;
/** Kept back from what is left, for the person's own look at the map, a restart… */
export const RESERVE = 10;
export const FIRST_BACKOFF_MS = 30_000;
export const MAX_BACKOFF_MS = 10 * 60_000;

export interface Budget {
  /** Questions left in the window, as the last answer said. */
  remaining?: number;
  /** When the window starts again (epoch ms). */
  resetAt?: number;
  /** Last question (epoch ms). */
  lastAt?: number;
  /** Not before this (a refusal or failures). */
  notBefore?: number;
  /** Failures in a row. */
  failures?: number;
  /** Out of quota (a 429). */
  limited?: boolean;
}

/** The time between two questions now, for what is left of the window. */
export function gapMs(b: Budget, now: number): number {
  if (b.remaining === undefined || b.resetAt === undefined || b.resetAt <= now) return Math.max(MIN_GAP_MS, b.remaining === undefined ? DEFAULT_GAP_MS : MIN_GAP_MS);
  const usable = b.remaining - RESERVE;
  if (usable <= 0) return b.resetAt - now;
  return Math.max(MIN_GAP_MS, Math.ceil((b.resetAt - now) / usable));
}

/** When adsb.lol may be asked next. */
export function nextAt(b: Budget, now: number): number {
  const paced = b.lastAt === undefined ? now : b.lastAt + gapMs(b, now);
  return Math.max(paced, b.notBefore ?? 0);
}

/** After an answer: what its headers say of the quota. */
export function afterAnswer(b: Budget, headers: { get(name: string): string | null }, now: number): Budget {
  const remaining = firstNumber(headers.get('x-ratelimit-remaining'));
  const reset = firstNumber(headers.get('x-ratelimit-reset'));
  return {
    lastAt: now,
    failures: 0,
    ...(remaining !== undefined ? { remaining } : b.remaining !== undefined ? { remaining: Math.max(0, b.remaining - 1) } : {}),
    // Seconds from now; a value that can only be an epoch time is taken as one.
    ...(reset !== undefined ? { resetAt: reset > 1e9 ? reset * 1000 : now + reset * 1000 } : b.resetAt !== undefined ? { resetAt: b.resetAt } : {}),
  };
}

/** After a refusal for quota (429): not before the time the server gave (Retry-After), else the window's reset, else an hour. */
export function afterRefusal(b: Budget, retryAt: number | undefined, now: number): Budget {
  const until = retryAt && retryAt > now ? retryAt : b.resetAt && b.resetAt > now ? b.resetAt : now + 3600_000;
  return { ...b, lastAt: now, remaining: 0, resetAt: until, notBefore: until, limited: true };
}

/** After a failure (a 5xx, no network, a timeout): 30 s, then twice as long each time, up to ten minutes. */
export function afterFailure(b: Budget, now: number): Budget {
  const failures = (b.failures ?? 0) + 1;
  const wait = Math.min(MAX_BACKOFF_MS, FIRST_BACKOFF_MS * 2 ** (failures - 1));
  const { limited: _l, ...rest } = b;
  return { ...rest, lastAt: now, failures, notBefore: now + wait };
}

/** "500, 500;w=86400" → 500. */
function firstNumber(v: string | null): number | undefined {
  if (!v) return undefined;
  const n = Number(v.split(',')[0]!.split(';')[0]!.trim());
  return Number.isFinite(n) ? n : undefined;
}
