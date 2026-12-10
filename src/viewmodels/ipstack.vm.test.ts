import assert from 'node:assert/strict';
import test from 'node:test';
import { IpstackViewModel } from './ipstack.vm.js';

const sampleLocation = {
  ip: '8.8.8.8',
  country_name: 'United States',
  region_name: 'California',
  city: 'Mountain View',
  zip: '94043',
  latitude: 37.4056,
  longitude: -122.0775,
};

test('rejects invalid addresses and reports missing API configuration', async () => {
  let requests = 0;
  const viewModel = new IpstackViewModel('test-key', async () => {
    requests++;
    return Response.json(sampleLocation);
  });

  assert.match(await viewModel.lookup('not-an-ip'), /Alamat IP tidak valid/);
  assert.match(await new IpstackViewModel('').lookup('8.8.8.8'), /IPSTACK_ACCESS_KEY/);
  assert.equal(requests, 0);
});

test('looks up an IP over HTTPS and caches successful results', async () => {
  let requests = 0;
  let requestedUrl: URL | undefined;
  const viewModel = new IpstackViewModel(
    'test-secret',
    async (input) => {
      requests++;
      requestedUrl = new URL(
        typeof input === 'string' || input instanceof URL ? input : input.url
      );
      return Response.json(sampleLocation);
    }
  );

  const firstResult = await viewModel.lookup('8.8.8.8');
  const secondResult = await viewModel.lookup('8.8.8.8');

  assert.equal(requestedUrl?.protocol, 'https:');
  assert.equal(requestedUrl?.hostname, 'api.ipstack.com');
  assert.equal(requestedUrl?.searchParams.get('access_key'), 'test-secret');
  assert.match(firstResult, /Mountain View/);
  assert.match(firstResult, /Lokasi dari alamat IP hanya perkiraan/);
  assert.equal(secondResult, firstResult);
  assert.equal(requests, 1);
});

test('reports IPstack quota errors without presenting a success-shaped response', async () => {
  const viewModel = new IpstackViewModel('test-key', async () =>
    Response.json({ success: false, error: { code: 104 } })
  );

  assert.match(await viewModel.lookup('8.8.8.8'), /Kuota bulanan IPstack sudah habis/);
});
