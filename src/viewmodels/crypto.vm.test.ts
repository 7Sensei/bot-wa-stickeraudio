import assert from 'node:assert/strict';
import test from 'node:test';
import type { CryptoTickerPrice } from '../models/crypto.service.js';
import { CryptoServiceError } from '../models/crypto.service.js';
import { CryptoViewModel } from './crypto.vm.js';

const ticker: CryptoTickerPrice = {
  name: 'Bitcoin',
  symbol: 'BTC',
  usdPrice: 90_000,
  idrPrice: 1_350_000_000,
  percentChange24h: 2.5,
  lastUpdated: '2026-12-11T12:00:00Z',
};

test('defaults to BTC and formats USD, IDR, 24-hour change, and source', async () => {
  const requested: string[] = [];
  const viewModel = new CryptoViewModel({
    getTickerPrice: async (symbol) => {
      requested.push(symbol);
      return ticker;
    },
    convertCrypto: async () => 1,
  });

  const result = await viewModel.execute([]);

  assert.deepEqual(requested, ['BTC']);
  assert.match(result, /Bitcoin \(BTC\)/);
  assert.match(result, /Rp\s?1\.350\.000\.000/);
  assert.match(result, /\$90,000\.00/);
  assert.match(result, /\+2,50%/);
  assert.match(result, /Sumber: CoinPaprika/);
});

test('formats sub-dollar tickers with six decimals', async () => {
  const viewModel = new CryptoViewModel({
    getTickerPrice: async () => ({ ...ticker, symbol: 'DOGE', usdPrice: 0.123456 }),
    convertCrypto: async () => 1,
  });

  assert.match(await viewModel.execute(['doge']), /\$0\.123456/);
});

test('supports conversion syntax with amount at either end and between assets', async () => {
  const calls: Array<[number, string, string]> = [];
  const viewModel = new CryptoViewModel({
    getTickerPrice: async () => ticker,
    convertCrypto: async (amount, from, to) => {
      calls.push([amount, from, to]);
      return 0.05678912;
    },
  });

  const oneCoin = await viewModel.execute(['btc', 'eth']);
  const amountFirst = await viewModel.execute(['0.25', 'btc', 'idr']);
  const amountLast = await viewModel.execute(['btc', 'eth', '2']);

  assert.deepEqual(calls, [
    [1, 'BTC', 'ETH'],
    [0.25, 'BTC', 'IDR'],
    [2, 'BTC', 'ETH'],
  ]);
  assert.match(oneCoin, /0\.05678912 ETH/);
  assert.match(amountFirst, /0\.25 BTC ≈ Rp/);
  assert.match(amountLast, /2 BTC ≈ 0\.05678912 ETH/);
  assert.match(amountFirst, /Sumber: CoinPaprika/);
});

test('validates command formats and returns user-facing service errors', async () => {
  let requests = 0;
  const viewModel = new CryptoViewModel({
    getTickerPrice: async () => {
      requests++;
      throw new CryptoServiceError('not-found', 'Aset XYZ tidak ditemukan di CoinPaprika.');
    },
    convertCrypto: async () => {
      requests++;
      throw new CryptoServiceError('rate-limit', 'CoinPaprika membatasi permintaan.');
    },
  });

  assert.match(await viewModel.execute(['BTC', 'ETH', '2', 'extra']), /Format perintah tidak valid/);
  assert.match(await viewModel.execute(['BTC']), /Aset XYZ tidak ditemukan/);
  assert.match(await viewModel.execute(['1e3', 'BTC', 'ETH']), /Format perintah tidak valid/);
  assert.match(await viewModel.execute(['BTC', 'ETH']), /CoinPaprika membatasi permintaan/);
  assert.equal(requests, 2);
});
