import assert from 'node:assert/strict';
import test from 'node:test';
import type { PostalCodeEntry } from '../models/postal-code.service.js';
import {
  PostalCodeViewModel,
  type PostalCodeServiceContract,
} from './postal-code.vm.js';

const gambir: PostalCodeEntry = {
  postalCode: '10110',
  village: 'Gambir',
  district: 'Gambir',
  regency: 'Kota Administrasi Jakarta Pusat',
  province: 'DKI Jakarta',
};

const kalirejo: PostalCodeEntry = {
  postalCode: '59311',
  village: 'Kalirejo',
  district: 'Undaan',
  regency: 'Kabupaten Kudus',
  province: 'Jawa Tengah',
};

const unsupported = async (): Promise<never> => {
  throw new Error('Unexpected service call.');
};

function createService(
  overrides: Partial<PostalCodeServiceContract> = {}
): PostalCodeServiceContract {
  const defaults: PostalCodeServiceContract = {
    lookupByPostalCode: unsupported,
    searchByArea: unsupported,
    listProvinces: unsupported,
    listRegencies: unsupported,
  };
  return { ...defaults, ...overrides };
}

test('shows help for the parent command and help subcommand', async () => {
  const vm = new PostalCodeViewModel();
  const help = await vm.handleCommand('');
  assert.match(help, /Panduan Kode Pos Indonesia/);
  assert.match(help, /\.kodepos 10110/);
  assert.match(help, /Sumber: Direktori Kode Pos Indonesia/);
  assert.match(await vm.handleCommand('.kodepos help'), /\.kodepos Kalirejo, Kudus/);
});

test('formats postal-code details with the five-digit code and administrative hierarchy', async () => {
  const vm = new PostalCodeViewModel(createService({
    lookupByPostalCode: async (code) => {
      assert.equal(code, '10110');
      return [gambir];
    },
  }));
  const text = await vm.handleCommand('.kodepos 10110');
  assert.match(text, /\*10110\*/);
  assert.match(text, /Desa\/Kel\.: Gambir/);
  assert.match(text, /Kecamatan: Gambir/);
  assert.match(text, /Kota Administrasi Jakarta Pusat/);
  assert.match(text, /DKI Jakarta/);
});

test('searches by area and passes the comma-separated query to the service', async () => {
  const queries: Array<[string, number | undefined]> = [];
  const vm = new PostalCodeViewModel(createService({
    searchByArea: async (query, limit) => {
      queries.push([query, limit]);
      return query.includes('Kalirejo') ? [kalirejo] : [gambir];
    },
  }));

  const oneWord = await vm.handleCommand('pos Gambir');
  assert.match(oneWord, /\*10110\*/);
  const nested = await vm.handleCommand('kodepos Kalirejo, Kudus');
  assert.match(nested, /\*59311\*/);
  assert.match(nested, /Kabupaten Kudus/);
  assert.deepEqual(queries, [['Gambir', 10], ['Kalirejo, Kudus', 10]]);
});

test('lists provinces and kabupaten/kota for a selected province', async () => {
  const calls: string[] = [];
  const vm = new PostalCodeViewModel(createService({
    listProvinces: async () => ['DKI Jakarta', 'Jawa Tengah'],
    listRegencies: async (province) => {
      calls.push(province || '');
      return ['Kabupaten Kudus', 'Kota Semarang'];
    },
  }));
  const provinces = await vm.handleCommand('postal provinsi');
  assert.match(provinces, /Provinsi di Indonesia \(2\)/);
  assert.match(provinces, /Jawa Tengah/);
  const regencies = await vm.handleCommand('.cekkodepos kab Jawa Tengah');
  assert.match(regencies, /Kabupaten\/Kota — Jawa Tengah/);
  assert.match(regencies, /Kota Semarang/);
  assert.deepEqual(calls, ['Jawa Tengah']);
});

test('reports empty results, missing province arguments, and service failures with attribution', async () => {
  const vm = new PostalCodeViewModel(createService({
    searchByArea: async () => [],
    listRegencies: async () => { throw new Error('HTTP 429. Coba lagi setelah 45 detik.'); },
  }));
  assert.match(await vm.handleCommand('kodepos nama-tidak-dikenal'), /Tidak ditemukan hasil kode pos/);
  const missingProvince = await vm.handleCommand('kodepos kab');
  assert.match(missingProvince, /Gunakan \.kodepos kab/);
  const error = await vm.handleCommand('kodepos kab Jawa Tengah');
  assert.match(error, /HTTP 429/);
  assert.match(error, /Sumber: Direktori Kode Pos Indonesia/);
});
