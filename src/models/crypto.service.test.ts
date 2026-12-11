import assert from 'node:assert/strict';
import test from 'node:test';
import { CryptoService } from './crypto.service.js';

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status });
}

function tickerResponse(overrides: Record<string, unknown> = {}) {
  return {
    id: 'btc-bitcoin',
    name: 'Bitcoin',
    symbol: 'BTC',
    last_updated: '2026-12-11T12:00:00Z',
    quotes: {
      USD: {
        price: 90_000,
        percent_change_24h: 2.5,
      },
    },
    ...overrides,
  };
}

test('gets and caches ticker prices in USD and IDR for two minutes', async () => {
  let now = 0;
  const urls: string[] = [];
  const fetcher: typeof fetch = async (input) => {
    const url = String(input);
    urls.push(url);
    if (url.includes('/tickers/')) return jsonResponse(tickerResponse());
    return jsonResponse({ price: 1_350_000_000 });
  };
  const service = new CryptoService({ fetcher, now: () => now });

  const first = await service.getTickerPrice('btc');
  now += 60_000;
  const cached = await service.getTickerPrice('BTC');

  assert.deepEqual(first, {
    name: 'Bitcoin',
    symbol: 'BTC',
    usdPrice: 90_000,
    idrPrice: 1_350_000_000,
    percentChange24h: 2.5,
    lastUpdated: '2026-12-11T12:00:00Z',
  });
  assert.equal(cached, first);
  assert.equal(urls.length, 2);

  now += 60_001;
  await service.getTickerPrice('BTC');
  assert.equal(urls.length, 4);
});

test('resolves unknown symbols by exact match and caches the mapping', async () => {
  const urls: string[] = [];
  const fetcher: typeof fetch = async (input) => {
    const url = String(input);
    urls.push(url);
    if (url.includes('/search?')) {
      return jsonResponse({
        currencies: [
          { id: 'xyz-wrong', symbol: 'XYZC' },
          { id: 'xyz-coin', symbol: 'XYZ' },
        ],
      });
    }
    if (url.includes('/tickers/')) return jsonResponse(tickerResponse({
      id: 'xyz-coin',
      name: 'Example Coin',
      symbol: 'XYZ',
    }));
    return jsonResponse({ price: 12_000 });
  };
  const service = new CryptoService({ fetcher });

  await service.getTickerPrice('XYZ');
  await service.convertCrypto(2, 'XYZ', 'IDR');

  assert.equal(urls.filter((url) => url.includes('/search?')).length, 1);
  assert.ok(urls.some((url) => url.includes('/tickers/xyz-coin')));
  assert.ok(urls.some((url) => url.includes('base_currency_id=xyz-coin')));
});

test('converts between mapped assets and caches conversion results', async () => {
  let now = 0;
  const urls: string[] = [];
  const service = new CryptoService({
    fetcher: async (input) => {
      urls.push(String(input));
      return jsonResponse({ price: 15.75 });
    },
    now: () => now,
  });

  assert.equal(await service.convertCrypto(0.5, 'ETH', 'IDR'), 15.75);
  assert.equal(await service.convertCrypto(0.5, 'eth', 'idr'), 15.75);
  assert.equal(urls.length, 1);
  assert.match(urls[0]!, /base_currency_id=eth-ethereum/);
  assert.match(urls[0]!, /quote_currency_id=idr-indonesian-rupiah/);
  assert.match(urls[0]!, /amount=0.5/);

  now += 2 * 60 * 1000 + 1;
  await service.convertCrypto(0.5, 'ETH', 'IDR');
  assert.equal(urls.length, 2);
});

test('reports rate limits and missing assets in Indonesian', async () => {
  const limited = new CryptoService({
    fetcher: async () => new Response(null, { status: 429 }),
  });
  await assert.rejects(
    () => limited.getTickerPrice('BTC'),
    /CoinPaprika membatasi permintaan/
  );

  const missing = new CryptoService({
    fetcher: async () => jsonResponse({ currencies: [] }),
  });
  await assert.rejects(
    () => missing.getTickerPrice('NOPE'),
    /simbol NOPE tidak ditemukan/
  );
});
