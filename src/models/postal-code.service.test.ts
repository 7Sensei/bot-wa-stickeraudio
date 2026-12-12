import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PostalCodeService,
  PostalCodeServiceError,
  type PostalCodeServiceOptions,
} from './postal-code.service.js';

function response(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), { status, headers });
}

function serviceWith(
  respond: (url: URL) => Response | Promise<Response>,
  options: Omit<PostalCodeServiceOptions, 'fetcher'> = {}
): { service: PostalCodeService; requests: URL[] } {
  const requests: URL[] = [];
  const fetcher: typeof fetch = async (input) => {
    const url = new URL(String(input));
    requests.push(url);
    return respond(url);
  };
  return { service: new PostalCodeService({ ...options, fetcher }), requests };
}

const gambir = {
  postal_code: '10110',
  name: 'Gambir',
  district: 'Gambir',
  regency: 'Kota Administrasi Jakarta Pusat',
  province: 'DKI Jakarta',
};

test('looks up five-digit postal codes and normalizes entry fields', async () => {
  const { service, requests } = serviceWith(() => response({ data: [gambir] }));
  const result = await service.lookupByPostalCode('10110');
  assert.deepEqual(result, [{
    postalCode: '10110',
    village: 'Gambir',
    district: 'Gambir',
    regency: 'Kota Administrasi Jakarta Pusat',
    province: 'DKI Jakarta',
  }]);
  assert.equal(requests[0]?.href, 'https://kodepos.api.hizb.or.id/api/v1/postal-codes/10110');
});

test('rejects invalid postal-code input and preserves leading zeroes from numeric data', async () => {
  const { service } = serviceWith(() => response({
    data: [{ postal_code: 1100, name: 'Wilayah Contoh', district: 'Kecamatan', regency: 'Kabupaten', province: 'Provinsi' }],
  }));
  await assert.rejects(service.lookupByPostalCode('1234'), (error: unknown) =>
    error instanceof PostalCodeServiceError && error.code === 'bad-request'
  );
  assert.equal((await service.lookupByPostalCode('01100'))[0]?.postalCode, '01100');
});

test('falls back to the Vercel directory when the primary postal lookup fails', async () => {
  const { service, requests } = serviceWith((url) => {
    if (url.hostname === 'kodepos.api.hizb.or.id') return response({}, 500);
    return response({
      data: [{
        code: 1234,
        village: 'Desa Contoh',
        district: 'Kecamatan Contoh',
        regency: 'Kabupaten Contoh',
        province: 'Jawa Tengah',
      }],
    });
  });

  const result = await service.lookupByPostalCode('01234');
  assert.equal(result[0]?.postalCode, '01234');
  assert.equal(result[0]?.village, 'Desa Contoh');
  assert.equal(requests.length, 2);
  assert.equal(requests[1]?.href, 'https://kodepos.vercel.app/search/?q=01234');
});

test('searches a village by name and filters comma-separated regency and province', async () => {
  const entries = [
    { name: 'Kalirejo', postal_code: '59311', district: 'Undaan', regency: 'Kabupaten Kudus', province: 'Jawa Tengah' },
    { name: 'Kalirejo', postal_code: '59111', district: 'Sukolilo', regency: 'Kabupaten Pati', province: 'Jawa Tengah' },
  ];
  const { service, requests } = serviceWith((url) => response({ data: entries }));

  assert.equal((await service.searchByArea('Kalirejo'))[0]?.postalCode, '59311');
  const filtered = await service.searchByArea('Kalirejo, Kudus, Jawa Tengah');
  assert.deepEqual(filtered.map((entry) => entry.postalCode), ['59311']);
  const searchRequest = requests.find((url) => url.pathname.endsWith('/villages'));
  assert.equal(searchRequest?.searchParams.get('q'), 'Kalirejo');
  assert.equal(searchRequest?.searchParams.get('limit'), '10');
});

test('tries district and regency search parameters when a village query returns no results', async () => {
  const { service, requests } = serviceWith((url) => {
    if (url.searchParams.has('district')) {
      return response({ data: [{
        name: 'Baleadi',
        postal_code: '59172',
        district: 'Sukolilo',
        regency: 'Kabupaten Pati',
        province: 'Jawa Tengah',
      }] });
    }
    return response({ data: [] });
  });

  const result = await service.searchByArea('Sukolilo');
  assert.equal(result[0]?.village, 'Baleadi');
  assert.equal(requests.length, 2);
  assert.equal(requests[0]?.searchParams.get('q'), 'Sukolilo');
  assert.equal(requests[1]?.searchParams.get('district'), 'Sukolilo');
});

test('uses fallback search for nested area queries when the main API fails', async () => {
  const { service, requests } = serviceWith((url) => {
    if (url.hostname === 'kodepos.api.hizb.or.id') throw new Error('offline');
    return response({
      data: [
        {
          code: '59311',
          village: 'Kalirejo',
          district: 'Undaan',
          regency: 'Kabupaten Kudus',
          province: 'Jawa Tengah',
        },
        {
          code: '59111',
          village: 'Kalirejo',
          district: 'Sukolilo',
          regency: 'Kabupaten Pati',
          province: 'Jawa Tengah',
        },
      ],
    });
  });

  const result = await service.searchByArea('Kalirejo, Kudus, Jawa Tengah');
  assert.deepEqual(result.map((entry) => entry.postalCode), ['59311']);
  assert.equal(requests.at(-1)?.href, 'https://kodepos.vercel.app/search/?q=Kalirejo%2C+Kudus%2C+Jawa+Tengah');
});

test('lists provinces and regencies using the requested API endpoints', async () => {
  const { service, requests } = serviceWith((url) => {
    if (url.pathname.endsWith('/provinces')) {
      return response({ data: [{ name: 'Jawa Tengah' }, { name: 'DKI Jakarta' }] });
    }
    return response({ data: [{ name: 'Kabupaten Kudus' }, { name: 'Kota Semarang' }] });
  });

  assert.deepEqual(await service.listProvinces(), ['DKI Jakarta', 'Jawa Tengah']);
  assert.deepEqual(await service.listRegencies('Jawa Tengah'), ['Kabupaten Kudus', 'Kota Semarang']);
  assert.equal(requests[0]?.href, 'https://kodepos.api.hizb.or.id/api/v1/provinces?limit=100');
  assert.equal(requests[1]?.searchParams.get('province'), 'Jawa Tengah');
  assert.equal(requests[1]?.searchParams.get('limit'), '100');
});

test('caches postal-code lookups for 24 hours', async () => {
  let now = 0;
  const { service, requests } = serviceWith(
    () => response({ data: [gambir] }),
    { now: () => now }
  );

  await service.lookupByPostalCode('10110');
  await service.lookupByPostalCode('10110');
  assert.equal(requests.length, 1);
  now += 24 * 60 * 60 * 1000;
  await service.lookupByPostalCode('10110');
  assert.equal(requests.length, 2);
});

test('reports HTTP 404 and 429 errors, including Retry-After from the response header', async () => {
  for (const [status, retryAfter, expectedCode, expected] of [
    [404, undefined, 'not-found', 'HTTP 404'],
    [429, '45', 'source-unavailable', 'setelah 45 detik'],
  ] as const) {
    const { service } = serviceWith((url) =>
      response({}, status, retryAfter ? { 'Retry-After': retryAfter } : {})
    );
    await assert.rejects(service.lookupByPostalCode('10110'), (error: unknown) =>
      error instanceof PostalCodeServiceError &&
      error.code === expectedCode &&
      error.message.includes(expected)
    );
  }
  const { service } = serviceWith((url) =>
    url.hostname === 'kodepos.api.hizb.or.id'
      ? response({}, 429, { 'Retry-After': '30' })
      : response({}, 404)
  );
  await assert.rejects(service.lookupByPostalCode('10110'), (error: unknown) =>
    error instanceof PostalCodeServiceError &&
    error.code === 'source-unavailable' &&
    /HTTP 429/.test(error.message) &&
    /30 detik/.test(error.message)
  );
});
