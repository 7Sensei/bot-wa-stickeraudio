import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  FishingStore,
  FISH_RARITIES,
  type FishingPlayerProfile,
} from './fishing.store.js';

function player(
  userId: string,
  displayName: string,
  coins: number,
  xp: number
): FishingPlayerProfile {
  return {
    userId,
    displayName,
    coins,
    xp,
    level: 1,
    rodLevel: 1,
    totalCatches: 0,
    lastFishedAt: 0,
    rarityCounts: {
      zonk: 0,
      biasa: 0,
      langka: 0,
      epik: 0,
      legendaris: 0,
      mitos: 0,
    },
  };
}

async function withStore(
  run: (store: FishingStore, filePath: string) => Promise<void>
): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'fishing-store-test-'));
  const filePath = path.join(directory, 'nested', 'fishing.json');
  try {
    await run(new FishingStore(filePath), filePath);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test('returns a default player and persists an upserted profile as formatted JSON', async () => {
  await withStore(async (store, filePath) => {
    const fresh = await store.getPlayer('6281234567890:4@S.WHATSAPP.NET');
    assert.equal(fresh.userId, '6281234567890@s.whatsapp.net');
    assert.equal(fresh.coins, 0);
    assert.equal(fresh.xp, 0);
    assert.equal(fresh.level, 1);
    assert.equal(fresh.rodLevel, 1);
    assert.deepEqual(Object.keys(fresh.rarityCounts), FISH_RARITIES);

    await store.upsertPlayer({
      ...fresh,
      displayName: 'Pemancing',
      coins: 125,
      xp: 35,
      totalCatches: 3,
      rarityCounts: { ...fresh.rarityCounts, biasa: 2, langka: 1 },
    });

    const reopened = new FishingStore(filePath);
    const persisted = await reopened.getPlayer('6281234567890@s.whatsapp.net');
    assert.equal(persisted.displayName, 'Pemancing');
    assert.equal(persisted.coins, 125);
    assert.equal(persisted.xp, 35);
    assert.equal(persisted.totalCatches, 3);
    assert.equal(persisted.rarityCounts.langka, 1);
    assert.match(await readFile(filePath, 'utf8'), /^\[\n  \{/);
  });
});

test('leaderboard sorts by coins and then XP, and applies the requested limit', async () => {
  await withStore(async (store) => {
    await store.upsertPlayer(player('player-a@s.whatsapp.net', 'A', 100, 10));
    await store.upsertPlayer(player('player-b@s.whatsapp.net', 'B', 100, 40));
    await store.upsertPlayer(player('player-c@s.whatsapp.net', 'C', 200, 0));

    const topTwo = await store.getLeaderboard(2);
    assert.deepEqual(topTwo.map(({ displayName }) => displayName), ['C', 'B']);
    assert.deepEqual((await store.getLeaderboard()).map(({ coins }) => coins), [200, 100, 100]);
  });
});

test('rejects invalid player profiles instead of persisting corrupt data', async () => {
  await withStore(async (store) => {
    const invalid = player('player@s.whatsapp.net', 'Player', 10, 0);
    invalid.rodLevel = 6;
    await assert.rejects(() => store.upsertPlayer(invalid), /Data profil pemancing tidak valid/);
  });
});
