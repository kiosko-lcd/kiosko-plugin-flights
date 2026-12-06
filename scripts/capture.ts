/**
 * Records the real answers the tests read (src/fixtures): three answers of
 * adsb.lol's point query around Molina de Segura (Murcia), 20 s apart, 60 NM
 * around (the dead-reckoning tests fly the first on and check it against
 * the next), and the route file of every airline callsign in them. Three
 * questions to adsb.lol (its quota is 500 a day per IP) and one per
 * callsign to its route mirror; run it again only when a format changes:
 *
 *   node --conditions=source scripts/capture.ts
 *
 * receiver-aircraft.json is made from the third answer in the format of a
 * readsb receiver's aircraft.json (`aircraft`, `now` in seconds, without
 * adsb.lol's own `dst`/`dir`): there was no receiver to record one from.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { routable, routeUrl } from '../src/routes.ts';
import { AGENT } from '../src/version.ts';

const dir = join(import.meta.dirname, '..', 'src', 'fixtures');
const headers = { 'User-Agent': `${AGENT} Kiosko (+https://kioskolcd.dev)`, Accept: 'application/json' };
const POINT = 'https://api.adsb.lol/v2/point/38.05/-1.21/60';

const save = (name: string, value: unknown) => {
  writeFileSync(join(dir, name), `${JSON.stringify(value, null, 1)}\n`);
  console.log(`✓ ${name}`);
};

type Answer = { now: number; ac: Record<string, unknown>[] };
const answers: Answer[] = [];
for (let i = 1; i <= 3; i++) {
  if (i > 1) await new Promise((r) => setTimeout(r, 20_000));
  const res = await fetch(POINT, { headers });
  if (!res.ok) throw new Error(`${POINT}: HTTP ${res.status}`);
  console.log(`  quota left: ${res.headers.get('x-ratelimit-remaining')}`);
  const a = (await res.json()) as Answer;
  answers.push(a);
  save(`adsblol-point-${i}.json`, a);
}

const last = answers[2]!;
save('receiver-aircraft.json', { now: last.now / 1000, messages: 1834219, aircraft: last.ac.map(({ dst: _d, dir: _r, ...a }) => a) });

const callsigns = new Set(answers.flatMap((a) => a.ac.map((p) => String(p.flight ?? '').trim().toUpperCase())).filter(routable));
for (const cs of callsigns) {
  const res = await fetch(routeUrl(cs), { headers });
  if (res.status === 404) {
    console.log(`  ${cs}: no route`);
    continue;
  }
  if (!res.ok) throw new Error(`${cs}: HTTP ${res.status}`);
  save(`route-${cs}.json`, await res.json());
}
