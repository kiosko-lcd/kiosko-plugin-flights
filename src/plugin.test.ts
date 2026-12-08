import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Field } from '@kiosko/sdk';
import plugin from './index.ts';
import { VERSION } from './version.ts';

const json = (file: string) => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));

test('one version everywhere: package.json, the manifest, the plugin and its User-Agent', () => {
  const pkg = json('package.json');
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
  assert.equal(plugin.version, pkg.version);
  assert.equal(json('kiosko-manifest.json').version, pkg.version);
  assert.equal(VERSION, pkg.version);
  assert.equal(pkg.kiosko.id, plugin.id);
  assert.equal(pkg.kiosko.sdk, plugin.sdk);
  assert.deepEqual(pkg.kiosko.languages, plugin.languages);
});

test('it contacts adsb.lol’s API and route files, the Aviation Weather Center, and the receiver the user types; nothing else', () => {
  assert.deepEqual(plugin.permissions, { network: ['api.adsb.lol', 'vrs-standing-data.adsb.lol', 'aviationweather.gov', 'user'] });
  assert.deepEqual(plugin.languages, ['en', 'es', 'de', 'zh-Hant', 'zh-Hans']);
});

test('the key is a secret field, the receiver’s address a network risk; the alerts watch only when the user says', () => {
  const [sky, overhead] = plugin.sources ?? [];
  const props = (sky!.options as { props: Record<string, Field & { secret?: boolean; risk?: unknown }> }).props;
  assert.equal(props.apiKey?.secret, true);
  assert.equal(props.receiverUrl?.risk, 'network');
  assert.equal(sky!.background, undefined, 'the sky runs only while something shows it');
  assert.equal(sky!.alerts, undefined);
  assert.equal(overhead?.background, true);
  assert.ok(overhead?.alerts);
  // No widget reads the alerts' source: it would keep the sky running on pages no panel shows.
  for (const w of plugin.widgets ?? []) assert.deepEqual(w.sources, [w.id === 'airport' ? 'flights/airport' : 'flights/sky']);
  // The airport's weather is read only while its widget can be shown, and raises no alerts.
  const airport = plugin.sources?.find((s) => s.id === 'airport');
  assert.equal(airport?.background, undefined);
  assert.equal(airport?.alerts, undefined);
  for (const w of plugin.widgets ?? []) assert.equal(w.alerts, undefined);
});

test('the Sky template is made of the plugin’s own widgets and covers the page', () => {
  const ids = new Set((plugin.widgets ?? []).map((w) => w.id));
  const [sky] = plugin.templates ?? [];
  assert.equal(sky?.id, 'sky');
  for (const layout of [sky!.wide, sky!.square ?? [], sky!.tall ?? []]) {
    for (const tile of layout) for (const w of tile.widgets) assert.ok(ids.has(typeof w === 'string' ? w : w[0]), JSON.stringify(w));
    const area = layout.reduce((a, t) => a + t.w * t.h, 0);
    assert.ok(Math.abs(area - 1) < 1e-9, `covers the page: ${area}`);
  }
});

test('demo data names no real place on the network: no domain in it', () => {
  const text = JSON.stringify([...(plugin.widgets ?? []).map((w) => w.demo?.({ options: {} as never, now: 0, locale: 'en' })), ...(plugin.sources ?? []).map((s) => s.demo?.({ now: 0, locale: 'en' }))]);
  assert.deepEqual([...text.matchAll(/\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b/gi)].map((m) => m[0]), []);
});
