import assert from 'node:assert/strict';
import test from 'node:test';
import { extractPublicIps, IpstackViewModel } from './ipstack.vm.js';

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
  assert.match(firstResult, /https:\/\/www\.google\.com\/maps\?q=37\.4056%2C%20-122\.0775/);
});

test('only looks up public IP addresses', async () => {
  let requests = 0;
  const viewModel = new IpstackViewModel('test-key', async () => {
    requests++;
    return Response.json(sampleLocation);
  });

  assert.match(await viewModel.lookup('192.168.1.1'), /bukan IP publik/);
  assert.match(await viewModel.lookup('2001:db8::1'), /bukan IP publik/);
  assert.equal(requests, 0);
});

test('extracts public IPv4 and IPv6 addresses from quoted text', () => {
  assert.deepEqual(
    extractPublicIps('Public IPs: 8.8.8.8 and 2001:4860:4860::8888; local IP 192.168.1.2'),
    ['8.8.8.8', '2001:4860:4860::8888']
  );
  assert.deepEqual(extractPublicIps('No public IP here: 127.0.0.1, ::1, 2001:db8::1'), []);
});

test('uses the single public IP found in a reply and asks when there are multiple', async () => {
  let requests = 0;
  const viewModel = new IpstackViewModel('test-key', async () => {
    requests++;
    return Response.json(sampleLocation);
  });

  const result = await viewModel.lookup('', 'The service address is 8.8.8.8');
  assert.match(result, /Mountain View/);
  assert.match(
    await viewModel.lookup('', 'Try 8.8.8.8 or 1.1.1.1'),
    /beberapa IP publik/
  );
  assert.equal(requests, 1);
});

test('looks up and caches the public IP used by the bot host', async () => {
  let requests = 0;
  let requestedUrl: URL | undefined;
  const viewModel = new IpstackViewModel('test-key', async (input) => {
    requests++;
    requestedUrl = new URL(
      typeof input === 'string' || input instanceof URL ? input : input.url
    );
    return Response.json(sampleLocation);
  });

  const firstResult = await viewModel.lookupRequester();
  const secondResult = await viewModel.lookupRequester();

  assert.equal(requestedUrl?.pathname, '/check');
  assert.match(firstResult, /Lokasi perkiraan IP bot/);
  assert.equal(secondResult, firstResult);
  assert.equal(requests, 1);
});

test('reports IPstack quota errors without presenting a success-shaped response', async () => {
  const viewModel = new IpstackViewModel('test-key', async () =>
    Response.json({ success: false, error: { code: 104 } })
  );

  assert.match(await viewModel.lookup('8.8.8.8'), /Kuota permintaan bulanan IPstack sudah habis/);
});

test('reports HTTP 429 as an exhausted IPstack quota even without a JSON response', async () => {
  const viewModel = new IpstackViewModel('test-key', async () =>
    new Response('rate limit', { status: 429 })
  );

  assert.match(await viewModel.lookup('8.8.8.8'), /Kuota permintaan bulanan IPstack sudah habis/);
});
