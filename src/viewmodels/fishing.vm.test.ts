import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { FishingStore } from '../models/fishing.store.js';
import { FishingViewModel } from './fishing.vm.js';

const userId = '6281234567890@s.whatsapp.net';

async function withFishing(
  run: (store: FishingStore, directory: string) => Promise<void>
): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'fishing-vm-test-'));
  try {
    await run(new FishingStore(path.join(directory, 'fishing.json')), directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function sequenceRandom(values: readonly number[]): () => number {
  let index = 0;
  return () => values[index++ % values.length]!;
}

test('fishing is deterministic, enforces a 60-second cooldown, and becomes available again', async () => {
  await withFishing(async (store) => {
    let now = 100_000;
    const viewModel = new FishingViewModel(
      store,
      () => now,
      sequenceRandom([0.2, 0, 0, 0])
    );

    const firstCatch = await viewModel.handleCommand('mancing', [], userId, 'Rani');
    assert.match(firstCatch, /Ikan Lele/);
    assert.match(firstCatch, /\+20 koin/);
    assert.match(firstCatch, /\+10 XP/);

    now += 59_999;
    assert.match(
      await viewModel.handleCommand('mancing', [], userId, 'Rani'),
      /dalam \*1 detik\*/
    );

    now += 1;
    const secondCatch = await viewModel.handleCommand('mancing', [], userId, 'Rani');
    assert.match(secondCatch, /Ikan Lele/);
    const player = await store.getPlayer(userId);
    assert.equal(player.totalCatches, 2);
    assert.equal(player.coins, 40);
    assert.equal(player.xp, 20);
    assert.equal(player.rarityCounts.biasa, 2);
  });
});

test('parallel casts for one player cannot bypass the cooldown or overwrite a catch', async () => {
  await withFishing(async (store) => {
    const viewModel = new FishingViewModel(
      store,
      () => 300_000,
      sequenceRandom([0.2, 0, 0, 0])
    );
    const results = await Promise.all([
      viewModel.handleCommand('mancing', [], userId, 'Rani'),
      viewModel.handleCommand('mancing', [], userId, 'Rani'),
    ]);

    assert.equal(results.filter((result) => result.includes('Ikan Lele')).length, 1);
    assert.equal(results.filter((result) => result.includes('60 detik')).length, 1);
    assert.equal((await store.getPlayer(userId)).totalCatches, 1);
  });
});

test('rare catch results and level progression are reproducible with randomFn', async () => {
  await withFishing(async (store) => {
    const viewModel = new FishingViewModel(
      store,
      () => 200_000,
      sequenceRandom([0.999, 0, 0, 0])
    );
    const result = await viewModel.handleCommand('fishing', [], userId, 'Dimas');
    assert.match(result, /Hiu Megalodon/);
    assert.match(result, /🌊 Mitos/);
    assert.match(result, /\+400 XP/);
    assert.match(result, /Naik Level/);
    assert.match(result, /Level 3/);

    const player = await store.getPlayer(userId);
    assert.equal(player.level, 3);
    assert.equal(player.xp, 100);
    assert.equal(player.rarityCounts.mitos, 1);
    assert.equal(player.bestCatch?.name, 'Hiu Megalodon');
  });
});

test('higher rod levels move the same random roll into a rarer catch tier', async () => {
  await withFishing(async (store) => {
    const starter = await store.getPlayer('starter@s.whatsapp.net');
    const upgraded = await store.getPlayer('upgraded@s.whatsapp.net');
    await store.upsertPlayer(starter);
    await store.upsertPlayer({ ...upgraded, rodLevel: 5 });
    const viewModel = new FishingViewModel(
      store,
      () => 250_000,
      sequenceRandom([0.99, 0, 0, 0])
    );

    const starterCatch = await viewModel.handleCommand('mancing', [], starter.userId);
    const upgradedCatch = await viewModel.handleCommand('mancing', [], upgraded.userId);
    assert.match(starterCatch, /Legendaris/);
    assert.match(upgradedCatch, /Mitos/);
    assert.match(upgradedCatch, /\+2100 koin/);
  });
});

test('rod upgrades deduct the listed price and report insufficient balance', async () => {
  await withFishing(async (store) => {
    const richPlayer = await store.getPlayer(userId);
    await store.upsertPlayer({ ...richPlayer, displayName: 'Mila', coins: 300 });
    const viewModel = new FishingViewModel(store);

    const upgraded = await viewModel.handleCommand('mancing', ['upgrade'], userId, 'Mila');
    assert.match(upgraded, /Lv\. 2 Joran Fiber/);
    const afterUpgrade = await store.getPlayer(userId);
    assert.equal(afterUpgrade.coins, 50);
    assert.equal(afterUpgrade.rodLevel, 2);

    const poorId = '6289999999999@s.whatsapp.net';
    const poorPlayer = await store.getPlayer(poorId);
    await store.upsertPlayer({ ...poorPlayer, coins: 20 });
    const insufficient = await viewModel.handleCommand('pancing', ['joran'], poorId);
    assert.match(insufficient, /membutuhkan \*250 koin\*/);
    assert.equal((await store.getPlayer(poorId)).rodLevel, 1);
  });
});

test('tasikan displays a player profile and topmancing follows coin and XP ranking', async () => {
  await withFishing(async (store) => {
    const first = await store.getPlayer('first@s.whatsapp.net');
    const second = await store.getPlayer('second@s.whatsapp.net');
    const third = await store.getPlayer('third@s.whatsapp.net');
    await store.upsertPlayer({ ...first, displayName: 'Ayu', coins: 150, xp: 20 });
    await store.upsertPlayer({ ...second, displayName: 'Budi', coins: 150, xp: 80 });
    await store.upsertPlayer({ ...third, displayName: 'Citra', coins: 300, xp: 0 });

    const viewModel = new FishingViewModel(store);
    const profile = await viewModel.handleCommand('tasikan', [], 'first@s.whatsapp.net');
    assert.match(profile, /Nama\/Tag: \*Ayu\*/);
    assert.match(profile, /Saldo koin: \*150\*/);
    assert.match(profile, /Rincian tangkapan/);

    const leaderboard = await viewModel.handleCommand('topmancing', [], userId);
    assert.ok(leaderboard.indexOf('Citra') < leaderboard.indexOf('Budi'));
    assert.ok(leaderboard.indexOf('Budi') < leaderboard.indexOf('Ayu'));
    assert.doesNotMatch(leaderboard, /@(?:all|everyone)/i);
  });
});

test('help provides commands and max-level joran gives a clear response', async () => {
  await withFishing(async (store) => {
    const viewModel = new FishingViewModel(store);
    assert.match(await viewModel.handleCommand('mancing', ['help'], userId), /Mancing Mania — Panduan/);

    const player = await store.getPlayer(userId);
    await store.upsertPlayer({ ...player, rodLevel: 5 });
    assert.match(
      await viewModel.handleCommand('mancing', ['upgrade'], userId),
      /joranmu sudah maksimal/i
    );
  });
});
