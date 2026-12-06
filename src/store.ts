/**
 * What the plugin keeps on disk, all of it in Kiosko's cache folder
 * (`ctx.cacheDir`, in RAM on Linux: no wear on the SSD, empty after a
 * reboot), none in its data folder: everything here can be had again.
 *
 * - `routes.json`: the routes looked up, so a restart doesn't ask them again.
 * - `adsblol-quota.json`: what is left of adsb.lol's quota, so a restart of
 *   Kiosko doesn't ask more often than the day allows. Lost (a reboot), the
 *   first answer says it again.
 * - `alerted.json`: which planes have alerted, so a restart doesn't repeat an
 *   alert. Lost, at worst one alert again.
 *
 * The planes themselves are never written: they are minutes old at most.
 *
 * Memory first: each file is written at once the first time, then at most
 * once a minute (`FLUSH_MS`) with its latest value; what changes between
 * two writes waits, and goes out at the next read that is due.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const FLUSH_MS = 60_000;

interface Slot {
  value: unknown;
  dirty: boolean;
  writtenAt: number;
}
const slots = new Map<string, Slot>();

/** A file of the cache folder, read once (undefined: none, or not readable). */
export function loadCached<T>(dir: string | undefined, name: string): T | undefined {
  if (!dir) return undefined;
  try {
    return JSON.parse(readFileSync(join(dir, name), 'utf8')) as T;
  } catch {
    return undefined;
  }
}

function write(file: string, value: unknown): void {
  try {
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(`${file}.tmp`, JSON.stringify(value));
    renameSync(`${file}.tmp`, file);
  } catch {
    /* a full or read-only folder: it only costs asking again */
  }
}

/** Keep `value` as `name` in the cache folder: now if it's its first time or a minute has gone by (or `urgent`), else at a later `flushDue`. */
export function keep(dir: string | undefined, name: string, value: unknown, now: number, urgent = false): void {
  if (!dir) return;
  const file = join(dir, name);
  const s = slots.get(file) ?? { value, dirty: true, writtenAt: -Infinity };
  s.value = value;
  s.dirty = true;
  slots.set(file, s);
  if (urgent || now - s.writtenAt >= FLUSH_MS) {
    write(file, s.value);
    s.dirty = false;
    s.writtenAt = now;
  }
}

/** Write what has waited its minute. */
export function flushDue(now: number): void {
  for (const [file, s] of slots) {
    if (!s.dirty || now - s.writtenAt < FLUSH_MS) continue;
    write(file, s.value);
    s.dirty = false;
    s.writtenAt = now;
  }
}

/** Tests: forget what is waiting (as a process that ends). */
export function forgetStore(): void {
  slots.clear();
}
