import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  ProvinceUmpDetail,
  RegencyUmkResult,
  WageHistoryPoint,
  WageRecord,
} from '../models/wage.service.js';
import { WageViewModel, type WageServiceContract } from './wage.vm.js';

const record: WageRecord = {
  year: 2026,
  provinceCode: '33',
  provinceName: 'Jawa Tengah',
  amountIdr: 2_327_386,
  sourceInstrument: 'Keputusan Gubernur Jawa Tengah Tahun 2025',
  effectiveDate: '2026-01-01',
  sourceUrl: 'https://example.test/ump.pdf',
};

const detail: ProvinceUmpDetail = {
  ...record,
  previousYear: 2025,
  previousAmountIdr: 2_169_349,
  increaseIdr: 158_037,
  increasePercent: 7.285,
};

const history: WageHistoryPoint[] = [
  {
    ...record,
    previousYear: 2025,
    previousAmountIdr: 2_169_349,
    increaseIdr: 158_037,
    increasePercent: 7.285,
  },
];

const umkResult: RegencyUmkResult = {
  regencyCode: '33.19',
  regencyName: 'Kabupaten Kudus',
  provinceCode: '33',
  provinceName: 'Jawa Tengah',
  umk: {
    ...record,
    regencyCode: '33.19',
    regencyName: 'Kabupaten Kudus',
  },
  history: [],
};

const unsupported = async (): Promise<never> => {
  throw new Error('Unexpected service call.');
};

function createService(
  overrides: Partial<WageServiceContract> = {}
): WageServiceContract {
  const defaults: WageServiceContract = {
    getAllUmp: unsupported,
    getProvinceUmpDetail: unsupported,
    getProvinceUmpHistory: unsupported,
    getRegencyUmk: unsupported,
  };
  return { ...defaults, ...overrides };
}

test('shows help and UMP highlights for the parent command and supports help subcommand', async () => {
  const vm = new WageViewModel(createService({
    getAllUmp: async () => [
      { ...record, provinceName: 'DKI Jakarta', amountIdr: 5_729_876 },
      { ...record, provinceName: 'Jawa Tengah', amountIdr: 2_327_386 },
    ],
  }));
  const text = await vm.handleCommand('.ump');
  assert.match(text, /Panduan UMP\/UMK Indonesia/);
  assert.match(text, /tertinggi DKI Jakarta/);
  assert.match(text, /terendah Jawa Tengah/);
  assert.match(text, /Sumber: Refnusa \(Keputusan Gubernur & BPS\)/);
  assert.match(await vm.handleCommand('.ump help'), /\.ump riwayat Jawa Tengah/);
});

test('lists all UMP records and formats province details with increase and source', async () => {
  let requestedYear: number | undefined;
  const vm = new WageViewModel(createService({
    getAllUmp: async (year) => {
      requestedYear = year;
      return [record];
    },
    getProvinceUmpDetail: async (province, year) => {
      assert.equal(province, 'jateng');
      assert.equal(year, 2025);
      return { ...detail, year: 2025 };
    },
  }));

  const list = await vm.handleCommand('.ump list 2026');
  assert.equal(requestedYear, 2026);
  assert.match(list, /UMP Seluruh Provinsi — 2026/);
  assert.match(list, /Jawa Tengah: Rp/);

  const province = await vm.handleCommand('.ump jateng 2025');
  assert.match(province, /UMP Jawa Tengah — 2025/);
  assert.match(province, /Kenaikan dari 2025: \+Rp/);
  assert.match(province, /Keputusan Gubernur Jawa Tengah/);
  assert.match(province, /2026-01-01/);
  assert.match(province, /Sumber: Refnusa/);
});

test('formats recent UMP history with year-over-year percentages', async () => {
  let limit: number | undefined;
  const vm = new WageViewModel(createService({
    getProvinceUmpHistory: async (_province, requestedLimit) => {
      limit = requestedLimit;
      return history;
    },
  }));

  const text = await vm.handleCommand('.ump riwayat Jawa Tengah');
  assert.equal(limit, 10);
  assert.match(text, /Riwayat UMP Jawa Tengah/);
  assert.match(text, /2026: Rp.*\+7,29% dari 2025/);
  assert.match(text, /Sumber: Refnusa/);
});

test('routes the direct UMK alias and formats the provincial UMP fallback clearly', async () => {
  let requestedArea = '';
  const vm = new WageViewModel(createService({
    getRegencyUmk: async (area, year) => {
      requestedArea = area;
      assert.equal(year, 2026);
      return {
        ...umkResult,
        umk: null,
        fallbackUmp: detail,
      };
    },
  }));

  const text = await vm.handleCommand('.umk Kudus 2026');
  assert.equal(requestedArea, 'Kudus');
  assert.match(text, /UMK Kabupaten Kudus tahun 2026 belum tercantum/);
  assert.match(text, /UMP Jawa Tengah/);
  assert.match(text, /Sumber: Refnusa/);
});

test('formats a listed UMK and reports service errors with attribution', async () => {
  const vm = new WageViewModel(createService({
    getRegencyUmk: async () => umkResult,
    getAllUmp: async () => { throw new Error('Server Refnusa sedang bermasalah (HTTP 500).'); },
  }));
  const umk = await vm.handleCommand('.ump umk Kabupaten Kudus');
  assert.match(umk, /UMK Kabupaten Kudus — 2026/);
  assert.match(umk, /Provinsi: Jawa Tengah/);
  assert.match(umk, /Rp/);
  const error = await vm.handleCommand('.ump');
  assert.match(error, /Sorotan UMP tidak dapat dimuat: Server Refnusa/);
  assert.match(error, /Sumber: Refnusa/);
});
