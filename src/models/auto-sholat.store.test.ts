import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AutoSholatStore } from './auto-sholat.store.js';

const subscription = {
  groupJid: '120363000000000001@g.us',
  cityId: 'eda80a3d5b344bc40f3bc04f65b7a357',
  cityName: 'Kota Kudus',
  province: 'Jawa Tengah',
  timezone: 'Asia/Jakarta' as const,
  enabled: true,
};

test('persists subscriptions, defaults imsak to false, and supports CRUD operations', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'auto-sholat-store-'));
  const filePath = path.join(directory, 'nested', 'autosholat.json');
  t.after(() => rm(directory, { recursive: true, force: true }));

  const store = new AutoSholatStore(filePath);
  assert.deepEqual(await store.listSubscriptions(), []);

  const saved = await store.upsertSubscription(subscription);
  assert.equal(saved.includeImsak, false);
  assert.equal((await store.getSubscription(subscription.groupJid))?.cityName, 'Kota Kudus');
  assert.deepEqual(await store.listEnabledSubscriptions(), [saved]);

  const persisted = JSON.parse(await readFile(filePath, 'utf8')) as unknown[];
  assert.equal(persisted.length, 1);
  assert.equal((persisted[0] as { timezone: string }).timezone, 'Asia/Jakarta');

  assert.equal(await store.markNotified(subscription.groupJid, '2026-12-12:subuh'), true);
  assert.equal(await store.markNotified(subscription.groupJid, '2026-12-12:subuh'), false);
  assert.equal(
    (await new AutoSholatStore(filePath).getSubscription(subscription.groupJid))?.lastNotifiedSlot,
    '2026-12-12:subuh'
  );
  assert.equal(await store.removeOrDisableSubscription(subscription.groupJid), true);
  assert.deepEqual(await store.listEnabledSubscriptions(), []);
  assert.equal(await store.removeOrDisableSubscription('missing@g.us'), false);
});

test('serializes concurrent updates without losing group subscriptions', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'auto-sholat-store-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const store = new AutoSholatStore(path.join(directory, 'autosholat.json'));
  const entries = Array.from({ length: 8 }, (_, index) => ({
    ...subscription,
    groupJid: `12036300000000000${index}@g.us`,
    cityName: `Kota ${index}`,
  }));

  await Promise.all(entries.map((entry) => store.upsertSubscription(entry)));
  assert.equal((await store.listSubscriptions()).length, entries.length);
  const marks = await Promise.all([
    store.markNotified(entries[0]!.groupJid, '2026-12-12:subuh'),
    store.markNotified(entries[0]!.groupJid, '2026-12-12:subuh'),
  ]);
  assert.deepEqual(marks.sort(), [false, true]);
});

test('rejects malformed or invalid persisted JSON instead of silently discarding it', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'auto-sholat-store-'));
  const filePath = path.join(directory, 'autosholat.json');
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(filePath, '{invalid', 'utf8');

  await assert.rejects(new AutoSholatStore(filePath).listSubscriptions(), /bukan JSON yang valid/);
  await writeFile(filePath, JSON.stringify([{ ...subscription, timezone: 'UTC' }]), 'utf8');
  await assert.rejects(new AutoSholatStore(filePath).listSubscriptions(), /Struktur file.*tidak valid/);
});
