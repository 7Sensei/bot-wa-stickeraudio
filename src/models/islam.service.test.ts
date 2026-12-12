import assert from 'node:assert/strict';
import test from 'node:test';
import {
  IslamService,
  IslamServiceError,
  type IslamServiceOptions,
} from './islam.service.js';

function response(
  body: unknown,
  status = 200,
  headers?: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), { status, headers });
}

function ayah(id = 1) {
  return {
    id,
    surah_number: 1,
    ayah_number: id,
    arab: 'بِسْمِ اللّٰهِ',
    translation: 'Dengan nama Allah',
    audio_url: 'https://audio.example/ayah.mp3',
    image_url: 'https://image.example/ayah.png',
    tafsir: {
      kemenag: { short: 'Tafsir singkat', long: 'Tafsir lengkap' },
      quraish: 'Tafsir Quraish',
      jalalayn: 'Tafsir Jalalayn',
    },
    meta: { juz: 1, page: 1, manzil: 1, ruku: 1 },
  };
}

function serviceWith(
  respond: (url: URL, init?: RequestInit) => Response | Promise<Response>,
  options: Omit<IslamServiceOptions, 'fetcher'> = {}
): { service: IslamService; requests: Array<{ url: URL; init?: RequestInit }> } {
  const requests: Array<{ url: URL; init?: RequestInit }> = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    requests.push({ url, init });
    return respond(url, init);
  };
  return { service: new IslamService({ ...options, fetcher }), requests };
}

test('parses Quran ayah detail and caches it for three hours', async () => {
  let now = 10_000;
  const { service, requests } = serviceWith(
    () => response({ status: true, data: ayah() }),
    { now: () => now }
  );

  const first = await service.getAyahDetail(1, 1);
  const cached = await service.getAyahDetail(1, 1);
  assert.deepEqual(cached, first);
  assert.equal(first.tafsir.kemenag.long, 'Tafsir lengkap');
  assert.equal(requests.length, 1);

  now += 3 * 60 * 60 * 1000;
  await service.getAyahDetail(1, 1);
  assert.equal(requests.length, 2);
});

test('caches static surah metadata for 24 hours', async () => {
  let now = 0;
  const { service, requests } = serviceWith(
    () => response({
      status: true,
      data: [{
        number: 1,
        name: 'الفاتحة',
        name_latin: 'Al-Fatihah',
        number_of_ayahs: 7,
        translation: 'Pembukaan',
        revelation: 'Makkiyah',
      }],
    }),
    { now: () => now }
  );

  assert.equal((await service.getSurahList())[0]?.nameLatin, 'Al-Fatihah');
  await service.getSurahList();
  assert.equal(requests.length, 1);
  now += 24 * 60 * 60 * 1000;
  await service.getSurahList();
  assert.equal(requests.length, 2);
});

test('starts a new daily prayer-cache entry after midnight in the requested timezone', async () => {
  let now = Date.parse('2026-12-12T16:59:00.000Z');
  const { service, requests } = serviceWith(
    () => response({ status: true, data: { jadwal: {} } }),
    { now: () => now }
  );
  const cityId = 'eda80a3d5b344bc40f3bc04f65b7a357';

  await service.getSholatToday(cityId, 'Asia/Jakarta');
  await service.getSholatToday(cityId, 'Asia/Jakarta');
  assert.equal(requests.length, 1);
  now += 60_000;
  await service.getSholatToday(cityId, 'Asia/Jakarta');
  assert.equal(requests.length, 2);
});

test('uses documented HTTP methods and parses division and search results', async () => {
  const { service, requests } = serviceWith((url, init) => {
    if (url.pathname === '/v3/quran/search') {
      return response({ status: true, data: { ayahs: [ayah(2)], total: 1 } });
    }
    return response({
      status: true,
      data: { ayahs: [ayah(3)] },
      pagination: { page: 1, limit: 1000, total: 1 },
    });
  });

  assert.equal((await service.getAyahsByDivision('juz', 1)).items[0]?.ayahNumber, 3);
  assert.equal((await service.searchQuran('rahman')).items[0]?.ayahNumber, 2);
  assert.equal(requests[0]?.url.pathname, '/v3/quran/juz/1');
  assert.equal(requests[0]?.url.searchParams.get('limit'), '1000');
  assert.equal(requests[1]?.init?.method, 'POST');
  assert.deepEqual(JSON.parse(String(requests[1]?.init?.body)), {
    keyword: 'rahman',
    page: 1,
    limit: 20,
  });
});

test('searches hadith and parses the API response shape', async () => {
  const { service, requests } = serviceWith((url) => {
    assert.match(url.pathname, /\/hadis\/enc\/cari\/sabar$/);
    return response({
      status: true,
      data: {
        hadis: [{ id: 12, text: 'Bersabarlah', focus: ['Bersabarlah'] }],
        paging: { total_data: 1, total_pages: 1 },
      },
    });
  });

  const result = await service.searchHadis('sabar');
  assert.equal(result.total, 1);
  assert.equal(result.items[0]?.id, 12);
  assert.equal(requests[0]?.url.searchParams.get('limit'), '5');
});

test('searches prayer cities through the documented GET endpoint', async () => {
  const { service, requests } = serviceWith(() => response({
    status: true,
    data: [{ id: 'city-1', lokasi: 'Kabupaten Kudus' }],
  }));
  const result = await service.searchCities('Kudus');
  assert.deepEqual(result, [{ id: 'city-1', name: 'Kabupaten Kudus' }]);
  assert.equal(requests[0]?.url.pathname, '/v3/sholat/kabkota/cari/Kudus');
  assert.equal(requests[0]?.init?.method, 'GET');
});

test('geocodes a location and resolves qibla direction', async () => {
  const { service, requests } = serviceWith((url, init) => {
    if (url.pathname === '/v3/tools/geocode') {
      return response({
        status: true,
        data: { lat: -6.8, lon: 110.8, display_name: 'Kudus, Indonesia' },
      });
    }
    assert.equal(url.pathname, '/v3/qibla/-6.8%2C110.8');
    return response({ status: true, data: { latitude: -6.8, longitude: 110.8, direction: 294.2 } });
  });

  const result = await service.getQiblaDirection('Kudus');
  assert.equal(result.displayName, 'Kudus, Indonesia');
  assert.equal(result.direction, 294.2);
  assert.equal(requests[0]?.init?.method, 'POST');
  assert.equal(requests.length, 2);
});

test('random Quran and hadith endpoints are not cached', async () => {
  let id = 0;
  const { service, requests } = serviceWith((url) => {
    id += 1;
    if (url.pathname === '/v3/quran/random') {
      return response({ status: true, data: ayah(id) });
    }
    return response({ status: true, data: { id } });
  });

  assert.equal((await service.getRandomAyah()).id, 1);
  assert.equal((await service.getRandomAyah()).id, 2);
  assert.equal((await service.getRandomHadis()).id, 3);
  assert.equal((await service.getRandomHadis()).id, 4);
  assert.equal(requests.length, 4);
});

test('maps HTTP 404 and 429 errors to Indonesian service errors', async () => {
  const notFound = serviceWith(() => response({ message: 'missing' }, 404)).service;
  await assert.rejects(notFound.getAyahDetail(1, 999), (error: unknown) =>
    error instanceof IslamServiceError &&
    error.code === 'not-found' &&
    /tidak ditemukan/i.test(error.message)
  );

  const rateLimited = serviceWith(() =>
    response({ message: 'slow down' }, 429, { 'retry-after': '30' })
  ).service;
  await assert.rejects(rateLimited.getSurahList(), (error: unknown) =>
    error instanceof IslamServiceError &&
    error.code === 'rate-limit' &&
    error.retryAfterSeconds === 30 &&
    /30 detik/.test(error.message)
  );
});

test('validates Quran and calendar inputs before making requests', async () => {
  const { service, requests } = serviceWith(() => response({ status: true, data: {} }));
  await assert.rejects(service.getAyahsByDivision('juz', 0), /Nomor pembagian/);
  await assert.rejects(service.getSurahOrRange(115), /rentang 1–114/);
  await assert.rejects(service.getSurahOrRange(2, 1, 101), /maksimal 100 ayat/);
  await assert.rejects(service.convertMasehiToHijri('2026-99-99'), /YYYY-MM-DD/);
  await assert.rejects(service.convertHijriToMasehi('1447-02-31'), /bulan 1–12 dan hari 1–30/);
  assert.equal(requests.length, 0);
});
