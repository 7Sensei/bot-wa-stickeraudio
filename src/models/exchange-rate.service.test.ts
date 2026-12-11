import assert from 'node:assert/strict';
import test from 'node:test';
import { ExchangeRateService } from './exchange-rate.service.js';

function successResponse(currency: string, idrRate = 15_000): Response {
  return new Response(JSON.stringify({
    result: 'success',
    base_code: currency,
    time_last_update_utc: 'Fri, 11 Dec 2026 10:20:30 +0000',
    rates: { IDR: idrRate },
  }), { status: 200 });
}

test('fetches and caches public rates independently by currency for 30 minutes', async () => {
  let now = 0;
  const requests: string[] = [];
  const fetcher: typeof fetch = async (input) => {
    const url = String(input);
    requests.push(url);
    const currency = url.split('/').pop() || 'USD';
    return successResponse(currency);
  };
  const service = new ExchangeRateService({ fetcher, now: () => now });

  const usdRate = await service.getRate('usd');
  now += 60_000;
  assert.equal(await service.getRate('USD'), usdRate);
  const sgdRate = await service.getRate('SGD');

  assert.deepEqual(usdRate, {
    baseCode: 'USD',
    idrRate: 15_000,
    lastUpdateUtc: 'Fri, 11 Dec 2026 10:20:30 +0000',
  });
  assert.equal(sgdRate.baseCode, 'SGD');
  assert.deepEqual(requests, [
    'https://open.er-api.com/v6/latest/USD',
    'https://open.er-api.com/v6/latest/SGD',
  ]);

  now += 28 * 60 * 1000;
  await service.getRate('USD');
  assert.equal(requests.length, 2);

  now += 60_000;
  await service.getRate('USD');
  assert.equal(requests.length, 3);
});

test('reports unsupported currencies from the API response', async () => {
  const service = new ExchangeRateService({
    fetcher: async () => new Response(JSON.stringify({
      result: 'error',
      'error-type': 'unsupported-code',
    }), { status: 200 }),
  });

  await assert.rejects(() => service.getRate('ZZZ'), /ZZZ tidak didukung/);
});

test('reports the API rate limit explicitly', async () => {
  const service = new ExchangeRateService({
    fetcher: async () => new Response(null, { status: 429 }),
  });

  await assert.rejects(() => service.getRate('USD'), /membatasi permintaan/);
});

test('rejects invalid codes and malformed rates', async () => {
  let requests = 0;
  const service = new ExchangeRateService({
    fetcher: async () => {
      requests++;
      return new Response(JSON.stringify({
        result: 'success',
        base_code: 'USD',
        time_last_update_utc: 'Fri, 11 Dec 2026 10:20:30 +0000',
        rates: { IDR: 0 },
      }), { status: 200 });
    },
  });

  await assert.rejects(() => service.getRate('USDT'), /tiga huruf/);
  await assert.rejects(() => service.getRate('USD'), /kurs IDR yang valid/);
  assert.equal(requests, 1);
});
