import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BmkgService,
  BmkgServiceError,
  type BmkgServiceOptions,
} from './bmkg.service.js';

function response(body: unknown, status = 200, contentType = 'application/json'): Response {
  return new Response(
    typeof body === 'string' ? body : JSON.stringify(body),
    { status, headers: { 'content-type': contentType } }
  );
}

function serviceWith(
  respond: (url: URL) => Response | Promise<Response>,
  options: Omit<BmkgServiceOptions, 'fetcher'> = {}
): { service: BmkgService; requests: URL[] } {
  const requests: URL[] = [];
  const fetcher: typeof fetch = async (input) => {
    const url = new URL(String(input));
    requests.push(url);
    return respond(url);
  };
  return { service: new BmkgService({ ...options, fetcher }), requests };
}

function earthquake(index = 1) {
  return {
    Tanggal: '12 Des 2026',
    Jam: '09:05:55 WIB',
    DateTime: '2026-12-12T02:05:55+00:00',
    Coordinates: '-8.18,118.47',
    Lintang: '8.18 LS',
    Bujur: '118.47 BT',
    Magnitude: index === 1 ? '3.8' : '5.1',
    Kedalaman: '10 km',
    Wilayah: `39 km utara Dompu ${index}`,
    Potensi: 'Tidak berpotensi tsunami',
    Dirasakan: 'III Bima',
    Shakemap: '20261212090555.mmi.jpg',
  };
}

const provinces = [{ kode: '33', nama: 'Jawa Tengah' }];
const kabupaten = [
  { kode: '33.18', nama: 'Kabupaten Pati' },
  { kode: '33.19', nama: 'Kabupaten Kudus' },
];

function regionResponse(url: URL): unknown {
  if (url.pathname.endsWith('/provinsi.json')) return provinces;
  if (url.pathname.endsWith('/kabupaten/33.json')) return kabupaten;
  if (url.pathname.endsWith('/kecamatan/33.18.json')) {
    return [{ kode: '33.18.11', nama: 'Gembong' }];
  }
  if (url.pathname.endsWith('/kecamatan/33.19.json')) {
    return [{ kode: '33.19.01', nama: 'Kota Kudus' }];
  }
  if (url.pathname.endsWith('/desa/33.18.11.json')) {
    return [{ kode: '33.18.11.2001', nama: 'Baleadi' }];
  }
  if (url.pathname.endsWith('/desa/33.19.01.json')) {
    return [{ kode: '33.19.01.1001', nama: 'Demaan' }];
  }
  return [];
}

function weatherPayload() {
  const slot = (local_datetime: string, weather_desc: string, t: number) => ({
    local_datetime,
    weather_desc,
    t,
    hu: 80,
    ws: 4.5,
    wd: 'NW',
  });
  return {
    lokasi: {
      adm4: '33.19.01.1001',
      provinsi: 'Jawa Tengah',
      kotkab: 'Kabupaten Kudus',
      kecamatan: 'Kota Kudus',
      desa: 'Demaan',
      timezone: 'Asia/Jakarta',
    },
    data: [{
      lokasi: {},
      cuaca: [
        [
          slot('2026-12-12 12:00:00', 'Hujan Ringan', 29),
          slot('2026-12-12 15:00:00', 'Berawan', 28),
        ],
        [slot('2026-12-13 12:00:00', 'Cerah', 31)],
        [slot('2026-12-14 12:00:00', 'Cerah Berawan', 30)],
      ],
    }],
  };
}

test('parses latest and recent earthquakes, including the shakemap URL', async () => {
  const { service, requests } = serviceWith((url) => {
    if (url.pathname.endsWith('/autogempa.json')) {
      return response({ Infogempa: { gempa: earthquake() } });
    }
    if (url.pathname.endsWith('/gempaterkini.json')) {
      return response({ Infogempa: { gempa: [earthquake(2), earthquake(3)] } });
    }
    return response({ Infogempa: { gempa: [earthquake()] } });
  });

  const latest = await service.getLatestEarthquake();
  assert.equal(latest.magnitude, '3.8');
  assert.equal(latest.shakemapUrl, 'https://data.bmkg.go.id/DataMKG/TEWS/20261212090555.mmi.jpg');
  const recent = await service.getRecentEarthquakes();
  assert.equal(recent.length, 2);
  assert.equal(recent[0]?.wilayah, '39 km utara Dompu 2');
  assert.equal((await service.getFeltEarthquakes())[0]?.dirasakan, 'III Bima');
  assert.equal(requests.length, 3);
});

test('resolves kabupaten and desa names to adm4 and flattens three-day weather slots', async () => {
  const { service, requests } = serviceWith((url) => {
    if (url.hostname === 'devs.web.id') return response(regionResponse(url));
    if (url.hostname === 'api.bmkg.go.id') return response(weatherPayload());
    return response({});
  });

  assert.equal(await service.resolveAdm4('Kota Kudus'), '33.19.01.1001');
  assert.equal(await service.resolveAdm4('Baleadi'), '33.18.11.2001');
  const forecast = await service.getWeatherForecast('33.19.01.1001');
  assert.equal(forecast.location.desa, 'Demaan');
  assert.equal(forecast.location.kotkab, 'Kabupaten Kudus');
  assert.equal(forecast.forecasts.length, 4);
  assert.equal(forecast.forecasts[0]?.weatherDescription, 'Hujan Ringan');
  assert.equal(forecast.forecasts[0]?.windDirection, 'NW');
  assert.deepEqual(
    [...new Set(forecast.forecasts.map((item) => item.localDatetime.slice(0, 10)))],
    ['2026-12-12', '2026-12-13', '2026-12-14']
  );
  assert.ok(requests.some((url) => url.searchParams.get('adm4') === '33.19.01.1001'));
});

test('returns valid adm4 codes directly without requesting the region catalogue', async () => {
  const { service, requests } = serviceWith(() => response(weatherPayload()));
  assert.equal(await service.resolveAdm4('31.71.03.1001'), '31.71.03.1001');
  assert.equal(requests.length, 0);
});

test('parses RSS warnings, decodes entities and filters province aliases', async () => {
  const xml = `<?xml version="1.0"?><rss><channel>
    <item>
      <title><![CDATA[Hujan Lebat &amp; Petir di Kep. Riau]]></title>
      <link>https://bmkg.example/warning/1</link>
      <description>Hujan <b>lebat</b> &amp; petir akan terjadi di Kep. Riau.</description>
      <pubDate>Sat, 12 Dec 2026 11:00:00 +0700</pubDate>
    </item>
    <item>
      <title>Angin Kencang di Jawa Barat</title>
      <link>https://bmkg.example/warning/2</link>
      <description><![CDATA[Waspada &lt;b&gt;angin&lt;/b&gt; kencang.]]></description>
      <pubDate>Sat, 12 Dec 2026 11:00:00 +0700</pubDate>
    </item>
  </channel></rss>`;
  const { service } = serviceWith(() => response(xml, 200, 'application/rss+xml'));

  const all = await service.getWeatherWarnings();
  assert.equal(all.length, 2);
  assert.equal(all[0]?.title, 'Hujan Lebat & Petir di Kep. Riau');
  assert.equal(all[0]?.description, 'Hujan lebat & petir akan terjadi di Kep. Riau.');
  assert.equal(all[1]?.description, 'Waspada angin kencang.');
  assert.equal((await service.getWeatherWarnings('Kepulauan Riau')).length, 1);
  assert.equal((await service.getWeatherWarnings('Jawa Barat'))[0]?.title, 'Angin Kencang di Jawa Barat');
});

test('caches region data for 24 hours, forecast and warnings for 30 minutes, and earthquakes for 5 minutes', async () => {
  let now = 0;
  const { service, requests } = serviceWith((url) => {
    if (url.pathname.includes('/wilayah/')) return response(regionResponse(url));
    if (url.pathname.endsWith('/autogempa.json')) {
      return response({ Infogempa: { gempa: earthquake() } });
    }
    if (url.pathname === '/alerts/nowcast/id') return response('<rss/>', 200, 'application/rss+xml');
    return response(weatherPayload());
  }, { now: () => now });

  await service.resolveAdm4('Kudus');
  const regionRequestCount = requests.length;
  await service.resolveAdm4('Kudus');
  assert.equal(requests.length, regionRequestCount);
  now += 24 * 60 * 60 * 1000;
  await service.resolveAdm4('Kudus');
  assert.ok(requests.length > regionRequestCount);

  await service.getWeatherWarnings();
  await service.getWeatherWarnings();
  const warningRequests = requests.filter((url) => url.pathname === '/alerts/nowcast/id');
  assert.equal(warningRequests.length, 1);
  const beforeWeather = requests.length;
  await service.getWeatherForecast('31.71.03.1001');
  await service.getWeatherForecast('31.71.03.1001');
  assert.equal(requests.length, beforeWeather + 1);
  now += 30 * 60 * 1000;
  await service.getWeatherWarnings();
  assert.equal(requests.filter((url) => url.pathname === '/alerts/nowcast/id').length, 2);
  await service.getWeatherForecast('31.71.03.1001');
  assert.equal(requests.length, beforeWeather + 3);

  const beforeEarthquake = requests.length;
  await service.getLatestEarthquake();
  await service.getLatestEarthquake();
  assert.equal(requests.length, beforeEarthquake + 1);
  now += 5 * 60 * 1000;
  await service.getLatestEarthquake();
  assert.equal(requests.length, beforeEarthquake + 2);
});

test('maps HTTP statuses and network errors to clear Indonesian service errors', async () => {
  for (const [status, code, message] of [
    [400, 'bad-request', 'HTTP 400'],
    [404, 'not-found', 'HTTP 404'],
    [429, 'rate-limited', 'HTTP 429'],
    [500, 'server-error', 'HTTP 500'],
  ] as const) {
    const { service } = serviceWith(() => response({}, status));
    await assert.rejects(service.getLatestEarthquake(), (error: unknown) =>
      error instanceof BmkgServiceError &&
      error.code === code &&
      error.message.includes(message)
    );
  }
  const { service } = serviceWith(() => {
    throw new Error('offline');
  });
  await assert.rejects(service.getLatestEarthquake(), (error: unknown) =>
    error instanceof BmkgServiceError &&
    error.code === 'network-error' &&
    /Periksa koneksi/.test(error.message)
  );
});
