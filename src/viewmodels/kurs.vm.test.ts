import assert from 'node:assert/strict';
import test from 'node:test';
import type { ExchangeRate } from '../models/exchange-rate.service.js';
import { KursViewModel } from './kurs.vm.js';

const rate: ExchangeRate = {
  baseCode: 'USD',
  idrRate: 15_000,
  lastUpdateUtc: 'Fri, 11 Dec 2026 10:20:30 +0000',
};

test('defaults to USD and formats reference rate, update time, and source', async () => {
  const requested: string[] = [];
  const viewModel = new KursViewModel({
    getRate: async (currency) => {
      requested.push(currency);
      return rate;
    },
  });

  const result = await viewModel.getKurs([]);

  assert.deepEqual(requested, ['USD']);
  assert.match(result, /Kurs Referensi Pasar \(USD\/IDR\)/);
  assert.match(result, /1 USD = Rp\s?15\.000/);
  assert.match(result, /Pembaruan: Fri, 11 Dec 2026 10:20:30 \+0000/);
  assert.match(result, /Sumber: ExchangeRate-API/);
});

test('accepts a currency and formats a nominal conversion estimate', async () => {
  const requested: string[] = [];
  const viewModel = new KursViewModel({
    getRate: async (currency) => {
      requested.push(currency);
      return { ...rate, baseCode: currency };
    },
  });

  const result = await viewModel.getKurs(['sgd', '100']);

  assert.deepEqual(requested, ['SGD']);
  assert.match(result, /Kurs Referensi Pasar \(SGD\/IDR\)/);
  assert.match(result, /100 SGD ≈ Rp\s?1\.500\.000/);
});

test('rejects invalid command arguments without calling the service', async () => {
  let requests = 0;
  const viewModel = new KursViewModel({
    getRate: async () => {
      requests++;
      return rate;
    },
  });

  assert.match(await viewModel.getKurs(['US']), /Kode mata uang tidak valid/);
  assert.match(await viewModel.getKurs(['USD', '0']), /Nominal harus berupa angka/);
  assert.match(await viewModel.getKurs(['USD', '10', 'extra']), /Gunakan \.kurs/);
  assert.equal(requests, 0);
});
