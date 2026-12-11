import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SteamServiceError,
  type SteamAppInfo,
  type SteamFeaturedSpecial,
  type SteamSearchGame,
} from '../models/steam.service.js';
import { SteamViewModel } from './steam.vm.js';

const searchGames: SteamSearchGame[] = [
  {
    appId: 570,
    name: 'Dota 2',
    isFree: true,
    priceIdr: null,
    initialPriceIdr: null,
    discountPercent: 0,
  },
  {
    appId: 730,
    name: 'Counter-Strike 2',
    isFree: false,
    priceIdr: 100_000,
    initialPriceIdr: 200_000,
    discountPercent: 50,
  },
];

const app: SteamAppInfo = {
  appId: 730,
  name: 'Counter-Strike 2',
  isFree: false,
  developers: ['Valve'],
  genres: ['Action', 'Free to Play'],
  initialPriceIdr: 200_000,
  finalPriceIdr: 100_000,
  initialPriceFormatted: 'Rp 200.000',
  finalPriceFormatted: 'Rp 100.000',
  discountPercent: 50,
  currentPlayers: 123_456,
};

const specials: SteamFeaturedSpecial[] = [{
  appId: 440,
  name: 'Team Fortress 2',
  discountPercent: 75,
  originalPriceIdr: 100_000,
  finalPriceIdr: 25_000,
}];

function makeViewModel(
  overrides: Partial<{
    searchGames: (query: string) => Promise<SteamSearchGame[]>;
    getAppInfo: (appId: number) => Promise<SteamAppInfo>;
    getFeaturedSpecials: () => Promise<SteamFeaturedSpecial[]>;
  }> = {}
): SteamViewModel {
  return new SteamViewModel({
    searchGames: overrides.searchGames || (async () => searchGames),
    getAppInfo: overrides.getAppInfo || (async () => app),
    getFeaturedSpecials: overrides.getFeaturedSpecials || (async () => specials),
  });
}

test('shows public Steam Store usage help without arguments', async () => {
  const result = await makeViewModel().execute([]);
  assert.match(result, /\.steam Dota 2/);
  assert.match(result, /\.steam 730/);
  assert.match(result, /\.steam diskon/);
});

test('searches game names directly or with search subcommand', async () => {
  const queries: string[] = [];
  const viewModel = makeViewModel({
    searchGames: async (query) => {
      queries.push(query);
      return searchGames;
    },
  });

  const directResult = await viewModel.execute(['Dota', '2']);
  const subcommandResult = await viewModel.execute(['search', 'Counter-Strike', '2']);

  assert.deepEqual(queries, ['Dota 2', 'Counter-Strike 2']);
  assert.match(directResult, /Dota 2\* \(AppID: 570\) — Gratis/);
  assert.match(directResult, /Sumber: Steam Store API/);
  assert.match(subcommandResult, /AppID: 730/);
  assert.match(subcommandResult, /Rp\s?100\.000 \(diskon 50%\)/);
});

test('fetches app details by numeric shorthand or app subcommand', async () => {
  const requested: number[] = [];
  const viewModel = makeViewModel({
    getAppInfo: async (appId) => {
      requested.push(appId);
      return app;
    },
  });

  const shorthand = await viewModel.execute(['730']);
  const explicit = await viewModel.execute(['app', '730']);

  assert.deepEqual(requested, [730, 730]);
  assert.match(shorthand, /Counter-Strike 2/);
  assert.match(shorthand, /Rp\s?200\.000 → Rp\s?100\.000 \(diskon 50%\)/);
  assert.match(shorthand, /Genre: Action, Free to Play/);
  assert.match(shorthand, /Pemain aktif sekarang: 123\.456/);
  assert.match(explicit, /Sumber: Steam Store API dan Steam Web API/);
});

test('lists sales and handles empty search results', async () => {
  const viewModel = makeViewModel({
    searchGames: async () => [],
    getFeaturedSpecials: async () => specials,
  });

  const saleResult = await viewModel.execute(['diskon']);
  const aliasResult = await viewModel.execute(['sale']);
  const emptyResult = await viewModel.execute(['search', 'missing']);

  assert.match(saleResult, /Team Fortress 2\* \(AppID: 440\)/);
  assert.match(saleResult, /Rp\s?100\.000 → Rp\s?25\.000 \(-75%\)/);
  assert.match(saleResult, /Sumber: Steam Store API/);
  assert.match(aliasResult, /Game Diskon Steam Indonesia/);
  assert.match(emptyResult, /tidak ditemukan/);
});

test('validates arguments and returns Steam API errors clearly', async () => {
  const viewModel = makeViewModel({
    getAppInfo: async () => {
      throw new SteamServiceError('not-found', 'Game tidak ditemukan.');
    },
    getFeaturedSpecials: async () => {
      throw new SteamServiceError('rate-limit', 'Steam Store membatasi permintaan.');
    },
  });

  assert.match(await viewModel.execute(['app']), /Gunakan \.steam app/);
  assert.match(await viewModel.execute(['app', '-3']), /AppID/);
  assert.match(await viewModel.execute(['730', 'extra']), /Hasil pencarian Steam/);
  assert.match(await viewModel.execute(['app', '730']), /Game tidak ditemukan/);
  assert.match(await viewModel.execute(['diskon']), /Steam Store membatasi permintaan/);
});
