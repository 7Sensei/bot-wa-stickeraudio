import assert from 'node:assert/strict';
import test from 'node:test';
import {
  HolidayService,
  HolidayServiceError,
  type HolidayServiceOptions,
} from './holiday.service.js';

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function serviceWith(
  respond: (url: URL) => Response | Promise<Response>,
  options: Omit<HolidayServiceOptions, 'fetcher'> = {}
): { service: HolidayService; requests: URL[] } {
  const requests: URL[] = [];
  const fetcher: typeof fetch = async (input) => {
    const url = new URL(String(input));
    requests.push(url);
    return respond(url);
  };
  return { service: new HolidayService({ ...options, fetcher }), requests };
}

const primaryHolidays = [
  { holiday_date: '2026-12-25', description: 'Hari Raya Natal', holiday_type: 'libur_nasional' },
  { holiday_date: '2026-03-20', description: 'Cuti Bersama Idul Fitri', holiday_type: 'cuti_bersama' },
  { holiday_date: '2026-01-01', description: 'Tahun Baru', holiday_type: 'libur_nasional' },
];

test('parses and sorts primary national holidays and joint leave; caches results for 24 hours', async () => {
  let now = 0;
  const { service, requests } = serviceWith(
    () => response({ status: true, data: primaryHolidays }),
    { now: () => now }
  );

  const result = await service.getHolidaysByYear(2026);
  assert.deepEqual(result.map((holiday) => holiday.date), [
    '2026-01-01',
    '2026-03-20',
    '2026-12-25',
  ]);
  assert.equal(result[1]?.type, 'cuti_bersama');
  assert.equal(result[1]?.isJointLeave, true);
  assert.equal(result[0]?.type, 'libur_nasional');
  await service.getHolidaysByYear(2026);
  assert.equal(requests.length, 1);

  now += 24 * 60 * 60 * 1000;
  await service.getHolidaysByYear(2026);
  assert.equal(requests.length, 2);
});

test('falls back to the public CDN and normalizes its alternate fields', async () => {
  const { service, requests } = serviceWith((url) => {
    if (url.hostname === 'app.opica.id') return response({}, 503);
    return response({
      data: [
        { tanggal: '01/01/2026', nama: 'Tahun Baru', jenis: 'libur nasional' },
        { date: '2026-03-20', keterangan: 'Cuti Bersama', jenis: 'cuti bersama' },
      ],
    });
  });

  const result = await service.getHolidaysByYear(2026);
  assert.equal(requests.length, 2);
  assert.equal(requests[1]?.href, 'https://devs.web.id/api/libur/2026.json');
  assert.equal(result[0]?.date, '2026-01-01');
  assert.equal(result[1]?.type, 'cuti_bersama');
});

test('filters by month and classifies national holidays, weekends, and working days', async () => {
  const { service } = serviceWith((url) => {
    const year = Number(url.searchParams.get('year'));
    return response({
      data: year === 2026 ? primaryHolidays : [],
    });
  });

  assert.deepEqual(
    (await service.getHolidaysByMonth(2026, 3)).map((holiday) => holiday.name),
    ['Cuti Bersama Idul Fitri']
  );
  const holiday = await service.checkDate('2026-12-25');
  assert.equal(holiday.dayName, 'Jumat');
  assert.equal(holiday.status, 'libur_nasional');
  const weekend = await service.checkDate('2026-12-26');
  assert.equal(weekend.status, 'akhir_pekan');
  assert.equal(weekend.isWeekend, true);
  const workday = await service.checkDate('2026-12-28');
  assert.equal(workday.status, 'hari_kerja');
});

test('upcoming holidays cross into the following year and return date-only countdowns', async () => {
  const { service } = serviceWith((url) => {
    const year = Number(url.searchParams.get('year'));
    return response({
      data: year === 2026
        ? [{ holiday_date: '2026-12-31', description: 'Akhir Tahun', holiday_type: 'libur_nasional' }]
        : [
          { holiday_date: '2027-01-01', description: 'Tahun Baru', holiday_type: 'libur_nasional' },
          { holiday_date: '2027-01-02', description: 'Cuti Bersama', holiday_type: 'cuti_bersama' },
        ],
    });
  });

  const upcoming = await service.getUpcomingHolidays('2026-12-30', 3);
  assert.deepEqual(upcoming.map(({ date, daysUntil }) => [date, daysUntil]), [
    ['2026-12-31', 1],
    ['2027-01-01', 2],
    ['2027-01-02', 3],
  ]);
});

test('searches two years and retrieves national observances', async () => {
  const { service, requests } = serviceWith((url) => {
    if (url.pathname.endsWith('/hari-nasional')) {
      return response({ data: [{ date: '2026-06-01', name: 'Hari Lahir Pancasila', category: 'Nasional' }] });
    }
    const year = Number(url.searchParams.get('year'));
    return response({
      data: year === 2026
        ? [{ holiday_date: '2026-03-20', description: 'Idul Fitri', holiday_type: 'libur_nasional' }]
        : [{ holiday_date: '2027-03-10', description: 'Idul Fitri 2027', holiday_type: 'libur_nasional' }],
    });
  });

  const found = await service.searchHolidays('IDUL FITRI', 2026);
  assert.deepEqual(found.map((holiday) => holiday.date), ['2026-03-20', '2027-03-10']);
  const observances = await service.getNationalObservances(2026, 6);
  assert.deepEqual(observances, [{
    date: '2026-06-01',
    name: 'Hari Lahir Pancasila',
    category: 'Nasional',
  }]);
  assert.equal(requests.at(-1)?.searchParams.get('month'), '6');
});

test('surfaces clear errors when both API sources fail', async () => {
  const { service } = serviceWith((url) =>
    response({}, url.hostname === 'app.opica.id' ? 404 : 500)
  );

  await assert.rejects(
    service.getHolidaysByYear(2026),
    (error: unknown) => error instanceof HolidayServiceError &&
      error.code === 'source-unavailable' &&
      /HTTP 404/.test(error.message) &&
      /HTTP 500/.test(error.message)
  );
});
