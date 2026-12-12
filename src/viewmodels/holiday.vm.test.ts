import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  DateCheckResult,
  Holiday,
  HolidayWithCountdown,
  NationalObservance,
} from '../models/holiday.service.js';
import { HolidayViewModel, type HolidayServiceContract } from './holiday.vm.js';

const upcomingFixture: HolidayWithCountdown[] = [
  {
    date: '2026-01-01',
    name: 'Tahun Baru',
    type: 'libur_nasional',
    isJointLeave: false,
    daysUntil: 0,
  },
  {
    date: '2026-01-02',
    name: 'Cuti Bersama',
    type: 'cuti_bersama',
    isJointLeave: true,
    daysUntil: 1,
  },
];

const holidaysFixture: Holiday[] = [
  {
    date: '2026-01-01',
    name: 'Tahun Baru',
    type: 'libur_nasional',
    isJointLeave: false,
  },
  {
    date: '2026-01-02',
    name: 'Cuti Bersama',
    type: 'cuti_bersama',
    isJointLeave: true,
  },
];

const unsupported = async (): Promise<never> => {
  throw new Error('Unexpected service call.');
};

function createService(overrides: Partial<HolidayServiceContract> = {}): HolidayServiceContract {
  const defaults: HolidayServiceContract = {
    getHolidaysByYear: unsupported,
    getHolidaysByMonth: unsupported,
    checkDate: unsupported,
    getUpcomingHolidays: unsupported,
    searchHolidays: unsupported,
    getNationalObservances: unsupported,
  };
  return { ...defaults, ...overrides };
}

const fixedNow = () => Date.parse('2026-01-01T04:30:00.000Z');

test('shows upcoming holidays with Indonesian dates, countdown labels, and current-month listing', async () => {
  const vm = new HolidayViewModel(createService({
    getUpcomingHolidays: async () => upcomingFixture,
    getHolidaysByMonth: async () => holidaysFixture,
  }), fixedNow);

  const text = await vm.execute([]);
  assert.match(text, /Hari Libur & Cuti Bersama Terdekat/);
  assert.match(text, /Hari ini!/);
  assert.match(text, /Besok \(H-1\)/);
  assert.match(text, /Kamis, 1 Januari 2026/);
  assert.match(text, /Cuti Bersama/);
  assert.match(text, /Sisa libur bulan januari/i);
  assert.match(text, /Sumber: SKB 3 Menteri \(API Libur Indonesia\)/);
});

test('parses Indonesian and numeric month commands and displays year totals', async () => {
  const monthCalls: Array<[number, number]> = [];
  const vm = new HolidayViewModel(createService({
    getHolidaysByMonth: async (year, month) => {
      monthCalls.push([year, month]);
      return holidaysFixture;
    },
    getHolidaysByYear: async () => holidaysFixture,
  }), fixedNow);

  assert.match(await vm.execute(['desember']), /Hari Libur desember 2026/i);
  assert.match(await vm.execute(['12', '2027']), /Hari Libur desember 2027/i);
  assert.deepEqual(monthCalls, [[2026, 12], [2027, 12]]);
  const yearText = await vm.execute(['2026']);
  assert.match(yearText, /2 hari — 1 libur nasional, 1 cuti bersama/);
});

test('checks today, tomorrow, and explicit dates using Jakarta calendar date', async () => {
  const checked: string[] = [];
  const vm = new HolidayViewModel(createService({
    checkDate: async (date): Promise<DateCheckResult> => {
      checked.push(date);
      return {
        date,
        dayName: 'Kamis',
        status: date === '2026-01-02' ? 'akhir_pekan' : 'hari_kerja',
        holidays: [],
        isWeekend: date === '2026-01-02',
      };
    },
  }), fixedNow);

  assert.match(await vm.execute(['hariini']), /Kamis, 1 Januari 2026/);
  assert.match(await vm.execute(['besok']), /Akhir Pekan/);
  assert.match(await vm.execute(['2026-01-02']), /Akhir Pekan/);
  assert.deepEqual(checked, ['2026-01-01', '2026-01-02', '2026-01-02']);
});

test('searches holiday names and lists national observances by requested month', async () => {
  const observance: NationalObservance = {
    date: '2026-06-01',
    name: 'Hari Lahir Pancasila',
    category: 'Nasional',
  };
  const vm = new HolidayViewModel(createService({
    searchHolidays: async () => holidaysFixture,
    getNationalObservances: async (year, month) => {
      assert.equal(year, 2026);
      assert.equal(month, 6);
      return [observance];
    },
  }), fixedNow);

  assert.match(await vm.execute(['cari', 'idul', 'fitri']), /Hasil pencarian libur: idul fitri/);
  const text = await vm.execute(['peringatan', 'juni']);
  assert.match(text, /Hari Peringatan Nasional — juni 2026/i);
  assert.match(text, /\*Hari Lahir Pancasila\* \(Nasional\)/);
});

test('returns help and presents service failures clearly', async () => {
  const vm = new HolidayViewModel(createService({
    getHolidaysByYear: async () => { throw new Error('API tidak tersedia.'); },
  }), fixedNow);
  assert.match(await vm.execute(['help']), /\.libur peringatan/);
  assert.match(await vm.execute(['2026']), /API tidak tersedia/);
});
