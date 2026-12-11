import assert from 'node:assert/strict';
import test from 'node:test';
import { SteamService } from './steam.service.js';

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status });
}

test('searches Indonesian Steam Store games and caches up to five results', async () => {
  let now = 0;
  const urls: string[] = [];
  const items = Array.from({ length: 7 }, (_, index) => index === 1
    ? { id: 101, name: 'Free Game' }
    : {
      id: 100 + index,
      name: `Game ${index + 1}`,
      price: {
        initial: 20_000,
        final: 10_000,
        discount_percent: 50,
      },
    });
  const service = new SteamService({
    fetcher: async (input) => {
      urls.push(String(input));
      return jsonResponse({ items });
    },
    now: () => now,
  });

  const result = await service.searchGames('  Dota 2  ');
  assert.equal(result.length, 5);
  assert.equal(result[0]?.priceIdr, 100);
  assert.equal(result[0]?.initialPriceIdr, 200);
  assert.equal(result[0]?.discountPercent, 50);
  assert.deepEqual(result[1], {
    appId: 101,
    name: 'Free Game',
    isFree: true,
    priceIdr: null,
    initialPriceIdr: null,
    discountPercent: 0,
  });
  assert.equal(await service.searchGames('Dota 2'), result);
  assert.equal(urls.length, 1);
  const searchUrl = new URL(urls[0]!);
  assert.equal(searchUrl.pathname, '/api/storesearch/');
  assert.equal(searchUrl.searchParams.get('term'), 'Dota 2');
  assert.equal(searchUrl.searchParams.get('l'), 'indonesian');
  assert.equal(searchUrl.searchParams.get('cc'), 'ID');

  now += 3 * 60 * 1000 + 1;
  await service.searchGames('Dota 2');
  assert.equal(urls.length, 2);
});

test('fetches app details and player count in parallel, then caches the result', async () => {
  let now = 0;
  const urls: string[] = [];
  const service = new SteamService({
    fetcher: async (input) => {
      const url = String(input);
      urls.push(url);
      if (url.includes('GetNumberOfCurrentPlayers')) {
        return jsonResponse({ response: { player_count: 123_456 } });
      }
      return jsonResponse({
        '730': {
          success: true,
          data: {
            name: 'Counter-Strike 2',
            is_free: false,
            developers: ['Valve'],
            genres: [{ description: 'Action' }, { description: 'Free to Play' }],
            price_overview: {
              initial: 10_000_000,
              final: 5_000_000,
              initial_formatted: 'Rp 100.000',
              final_formatted: 'Rp 50.000',
              discount_percent: 50,
            },
          },
        },
      });
    },
    now: () => now,
  });

  const result = await service.getAppInfo(730);
  assert.deepEqual(result, {
    appId: 730,
    name: 'Counter-Strike 2',
    isFree: false,
    developers: ['Valve'],
    genres: ['Action', 'Free to Play'],
    initialPriceIdr: 100_000,
    finalPriceIdr: 50_000,
    initialPriceFormatted: 'Rp 100.000',
    finalPriceFormatted: 'Rp 50.000',
    discountPercent: 50,
    currentPlayers: 123_456,
  });
  assert.equal(await service.getAppInfo(730), result);
  assert.equal(urls.length, 2);
  assert.ok(urls.some((url) => url.includes('/GetNumberOfCurrentPlayers/v1/?appid=730')));
  assert.ok(urls.some((url) => url.includes('/appdetails?appids=730&cc=id&l=indonesian')));

  now += 3 * 60 * 1000 + 1;
  await service.getAppInfo(730);
  assert.equal(urls.length, 4);
});

test('gets and caches up to five featured specials', async () => {
  let now = 0;
  let requests = 0;
  const items = Array.from({ length: 7 }, (_, index) => ({
    id: 500 + index,
    name: `Sale Game ${index + 1}`,
    discount_percent: 25 + index,
    original_price: 10_000,
    final_price: 5_000,
  }));
  const service = new SteamService({
    now: () => now,
    fetcher: async () => {
      requests++;
      return jsonResponse({ specials: { items } });
    },
  });

  const result = await service.getFeaturedSpecials();
  assert.equal(result.length, 5);
  assert.deepEqual(result[0], {
    appId: 500,
    name: 'Sale Game 1',
    discountPercent: 25,
    originalPriceIdr: 100,
    finalPriceIdr: 50,
  });
  assert.equal(await service.getFeaturedSpecials(), result);
  assert.equal(requests, 1);
  now += 3 * 60 * 1000 + 1;
  await service.getFeaturedSpecials();
  assert.equal(requests, 2);
});

test('reports rate limits, invalid app IDs, and missing apps clearly', async () => {
  const limited = new SteamService({
    fetcher: async () => new Response(null, { status: 429 }),
  });
  await assert.rejects(() => limited.searchGames('Dota'), /membatasi permintaan/);

  const missing = new SteamService({
    fetcher: async () => jsonResponse({ '999': { success: false } }),
  });
  await assert.rejects(() => missing.getAppInfo(999), /App ID 999 tidak ditemukan/);
  await assert.rejects(() => missing.getAppInfo(0), /App ID harus berupa/);

  const empty = new SteamService({
    fetcher: async () => jsonResponse({ items: [] }),
  });
  assert.deepEqual(await empty.searchGames('No Such Game'), []);
});
