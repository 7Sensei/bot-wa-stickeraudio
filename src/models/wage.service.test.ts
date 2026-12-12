import assert from 'node:assert/strict';
import test from 'node:test';
import {
  WageService,
  WageServiceError,
  type WageServiceOptions,
} from './wage.service.js';

function response(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), { status, headers });
}

function serviceWith(
  respond: (url: URL) => Response | Promise<Response>,
  options: Omit<WageServiceOptions, 'fetcher'> = {}
): { service: WageService; requests: URL[] } {
  const requests: URL[] = [];
  const fetcher: typeof fetch = async (input) => {
    const url = new URL(String(input));
    requests.push(url);
    return respond(url);
  };
  return { service: new WageService({ ...options, fetcher }), requests };
}

const provinces = [
  { code: '31', name: 'Daerah Khusus Ibukota Jakarta', level: 'provinsi' },
  { code: '32', name: 'Jawa Barat', level: 'provinsi' },
  { code: '33', name: 'Jawa Tengah', level: 'provinsi' },
];

const umpRecord = (year: number, amount: number, provinceCode = '33') => ({
  year,
  province_code: provinceCode,
  province_name: provinceCode === '31' ? 'DKI Jakarta' : 'Jawa Tengah',
  amount_idr: amount,
  source_instrument: `Keputusan Gubernur Tahun ${year}`,
  effective_date: `${year}-01-01`,
  source_url: 'https://example.test/decision.pdf',
});

function regionResponse(url: URL): Response | null {
  if (!url.pathname.endsWith('/wilayah')) return null;
  if (url.searchParams.has('parent_code')) {
    const parentCode = url.searchParams.get('parent_code');
    const items = parentCode === '32'
      ? [
        { code: '32.04', name: 'Kabupaten Bandung', level: 'kabupaten', parent_code: '32' },
        { code: '32.73', name: 'Kota Bandung', level: 'kabupaten', parent_code: '32' },
      ]
      : parentCode === '33'
        ? [{ code: '33.19', name: 'Kabupaten Kudus', level: 'kabupaten', parent_code: '33' }]
        : [];
    return response({ items });
  }
  return response({ items: provinces });
}

test('gets all 38 province UMP records and sorts by highest amount', async () => {
  const entries = Array.from({ length: 38 }, (_, index) =>
    umpRecord(2026, index * 1000, String(index + 11).padStart(2, '0'))
  );
  const { service, requests } = serviceWith((url) =>
    url.pathname.endsWith('/wages/ump')
      ? response({ year: 2026, ump: entries })
      : response({})
  );

  const result = await service.getAllUmp(2026);
  assert.equal(result.length, 38);
  assert.equal(result[0]?.amountIdr, 37_000);
  assert.equal(result.at(-1)?.amountIdr, 0);
  assert.equal(requests[0]?.searchParams.get('year'), '2026');
});

test('resolves province aliases, parses UMP history, and calculates year-over-year increase', async () => {
  const { service, requests } = serviceWith((url) => {
    const region = regionResponse(url);
    if (region) return region;
    if (url.pathname.endsWith('/wages/ump/history')) {
      return response({
        province_code: '33',
        history: [umpRecord(2024, 2_000_000), umpRecord(2025, 2_169_349), umpRecord(2026, 2_327_386)],
      });
    }
    return response({ year: 2026, ump: [umpRecord(2026, 2_327_386)] });
  });

  const detail = await service.getProvinceUmpDetail('jateng');
  assert.equal(detail.provinceCode, '33');
  assert.equal(detail.provinceName, 'Jawa Tengah');
  assert.equal(detail.previousYear, 2025);
  assert.equal(detail.increaseIdr, 158_037);
  assert.ok(Math.abs((detail.increasePercent || 0) - 7.285) < 0.01);
  assert.equal(requests.find((url) => url.pathname.endsWith('/wages/ump'))?.searchParams.get('province_code'), '33');
  assert.equal(service.formatRupiah(detail.amountIdr), 'Rp 2.327.386');
});

test('returns recent UMP history with calculated change percentages', async () => {
  const { service } = serviceWith((url) => {
    const region = regionResponse(url);
    if (region) return region;
    return response({
      province_code: '33',
      history: [umpRecord(2024, 2_000_000), umpRecord(2025, 2_200_000), umpRecord(2026, 2_420_000)],
    });
  });

  const history = await service.getProvinceUmpHistory('Jawa Tengah', 2);
  assert.deepEqual(history.map((item) => item.year), [2026, 2025]);
  assert.equal(history[0]?.previousYear, 2025);
  assert.equal(history[0]?.increaseIdr, 220_000);
  assert.equal(history[0]?.increasePercent, 10);
});

test('resolves a city distinctly from its regency and reads UMK plus its history', async () => {
  const { service, requests } = serviceWith((url) => {
    const region = regionResponse(url);
    if (region) return region;
    if (url.pathname.endsWith('/wages/umk/history')) {
      return response({
        regency_code: '32.73',
        history: [
          {
            year: 2025,
            regency_code: '32.73',
            regency_name: 'Kota Bandung',
            province_code: '32',
            amount_idr: 4_482_914,
            source_instrument: 'Keputusan Gubernur 2024',
            effective_date: '2025-01-01',
          },
          {
            year: 2026,
            regency_code: '32.73',
            regency_name: 'Kota Bandung',
            province_code: '32',
            amount_idr: 4_737_678,
            source_instrument: 'Keputusan Gubernur 2025',
            effective_date: '2026-01-01',
          },
        ],
      });
    }
    if (url.pathname.endsWith('/wages/umk')) {
      return response({
        year: 2026,
        umk: [{
          year: 2026,
          regency_code: '32.73',
          regency_name: 'Kota Bandung',
          province_code: '32',
          amount_idr: 4_737_678,
          source_instrument: 'Keputusan Gubernur Jawa Barat Tahun 2025',
          effective_date: '2026-01-01',
        }],
      });
    }
    throw new Error(`Unexpected request: ${url.href}`);
  });

  const result = await service.getRegencyUmk('Kota Bandung', 2026);
  assert.equal(result.regencyCode, '32.73');
  assert.equal(result.umk?.regencyName, 'Kota Bandung');
  assert.equal(result.umk?.provinceName, 'Jawa Barat');
  assert.equal(result.history.length, 2);
  assert.equal(result.history[1]?.increaseIdr, 254_764);
  assert.equal(requests.find((url) => url.pathname.endsWith('/wages/umk'))?.searchParams.get('regency_code'), '32.73');
});

test('falls back to the parent province UMP when the requested UMK is absent', async () => {
  const { service } = serviceWith((url) => {
    const region = regionResponse(url);
    if (region) return region;
    if (url.pathname.endsWith('/wages/umk')) return response({}, 404);
    if (url.pathname.endsWith('/wages/ump/history')) {
      return response({ province_code: '33', history: [umpRecord(2025, 2_169_349)] });
    }
    if (url.pathname.endsWith('/wages/ump')) {
      return response({ year: 2026, ump: [umpRecord(2026, 2_327_386)] });
    }
    throw new Error(`Unexpected request: ${url.href}`);
  });

  const result = await service.getRegencyUmk('Kabupaten Kudus', 2026);
  assert.equal(result.umk, null);
  assert.equal(result.fallbackUmp?.provinceName, 'Jawa Tengah');
  assert.equal(result.fallbackUmp?.amountIdr, 2_327_386);
});

test('caches successful endpoint responses for 24 hours and refreshes after expiry', async () => {
  let now = 0;
  const { service, requests } = serviceWith(
    () => response({ year: 2026, ump: [umpRecord(2026, 1_000_000)] }),
    { now: () => now }
  );
  await service.getAllUmp();
  await service.getAllUmp();
  assert.equal(requests.length, 1);
  now += 24 * 60 * 60 * 1000;
  await service.getAllUmp();
  assert.equal(requests.length, 2);
});

test('reports HTTP 400, 404, 429 with Retry-After, and network failures in Indonesian', async () => {
  for (const [status, code, message] of [
    [400, 'bad-request', 'HTTP 400'],
    [404, 'not-found', 'HTTP 404'],
    [429, 'rate-limited', 'setelah 30 detik'],
  ] as const) {
    const { service } = serviceWith(() =>
      response({}, status, status === 429 ? { 'Retry-After': '30' } : {})
    );
    await assert.rejects(service.getAllUmp(), (error: unknown) =>
      error instanceof WageServiceError &&
      error.code === code &&
      error.message.includes(message)
    );
  }
  const { service } = serviceWith(() => {
    throw new Error('offline');
  });
  await assert.rejects(service.getAllUmp(), (error: unknown) =>
    error instanceof WageServiceError &&
    error.code === 'network-error' &&
    /menghubungi Refnusa API/.test(error.message)
  );
});
