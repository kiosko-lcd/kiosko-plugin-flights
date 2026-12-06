import { test } from 'node:test';
import assert from 'node:assert/strict';
import { afterAnswer, afterFailure, afterRefusal, DEFAULT_GAP_MS, gapMs, MAX_BACKOFF_MS, MIN_GAP_MS, nextAt, RESERVE } from './budget.ts';

const H = (o: Record<string, string>) => new Headers(o);
const NOW = 1_800_000_000_000;

test('adsb.lol’s quota headers as it sends them: "500, 500;w=86400", 480 left, the window ends in 12 h', () => {
  const b = afterAnswer({}, H({ 'x-ratelimit-limit': '500, 500;w=86400', 'x-ratelimit-remaining': '480', 'x-ratelimit-reset': '43200' }), NOW);
  assert.equal(b.remaining, 480);
  assert.equal(b.resetAt, NOW + 43_200_000);
  assert.equal(b.lastAt, NOW);
});

test('what is left is spread over what is left of the window, a few kept back', () => {
  // A whole keyless day: about one every three minutes.
  const day = { remaining: 500, resetAt: NOW + 86_400_000, lastAt: NOW };
  assert.equal(gapMs(day, NOW), Math.ceil(86_400_000 / (500 - RESERVE)));
  assert.ok(gapMs(day, NOW) > 170_000 && gapMs(day, NOW) < 180_000);
  // Shown only in the evening: plenty left for the last hours, so more often, never under the floor.
  assert.equal(gapMs({ remaining: 400, resetAt: NOW + 3 * 3600_000 }, NOW), Math.ceil((3 * 3600_000) / 390));
  assert.equal(gapMs({ remaining: 400, resetAt: NOW + 600_000 }, NOW), MIN_GAP_MS);
  // A feeder's key: 7,200 a day, every 12 s.
  assert.equal(gapMs({ remaining: 7200, resetAt: NOW + 86_400_000 }, NOW), 12_017);
  // The reserve reached: wait for the new window.
  assert.equal(gapMs({ remaining: RESERVE, resetAt: NOW + 5000_000 }, NOW), 5000_000);
  // Nothing known yet.
  assert.equal(gapMs({}, NOW), DEFAULT_GAP_MS);
  assert.equal(nextAt({}, NOW), NOW, 'the first question goes at once');
  assert.equal(nextAt({ remaining: 500, resetAt: NOW + 86_400_000, lastAt: NOW }, NOW + 1000), NOW + gapMs({ remaining: 500, resetAt: NOW + 86_400_000 }, NOW + 1000));
});

test('a 429 waits for the time the server gave, else the window’s end', () => {
  const b = afterRefusal({ remaining: 3, resetAt: NOW + 7_200_000 }, NOW + 900_000, NOW);
  assert.equal(b.limited, true);
  assert.equal(nextAt(b, NOW), NOW + 900_000);
  assert.equal(nextAt(afterRefusal({ resetAt: NOW + 7_200_000 }, undefined, NOW), NOW), NOW + 7_200_000);
  assert.equal(nextAt(afterRefusal({}, undefined, NOW), NOW), NOW + 3_600_000);
  // The next good answer clears it.
  assert.equal(afterAnswer(b, H({ 'x-ratelimit-remaining': '499', 'x-ratelimit-reset': '86000' }), NOW + 900_000).limited, undefined);
});

test('failures back off: 30 s, 1 min, 2, 4… up to 10 min; a good answer starts again', () => {
  let b = {};
  const waits: number[] = [];
  for (let i = 0; i < 7; i++) {
    b = afterFailure(b, NOW);
    waits.push(nextAt(b, NOW) - NOW);
  }
  assert.deepEqual(waits, [30_000, 60_000, 120_000, 240_000, 480_000, MAX_BACKOFF_MS, MAX_BACKOFF_MS].map((w) => Math.max(w, DEFAULT_GAP_MS)));
  assert.equal(afterAnswer(b, H({}), NOW).failures, 0);
});
