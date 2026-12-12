import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  Earthquake,
  WeatherForecast,
  WeatherWarning,
} from '../models/bmkg.service.js';
import { BmkgViewModel, type BmkgServiceContract } from './bmkg.vm.js';

const latestEarthquake: Earthquake = {
  tanggal: '12 Des 2026',
  jam: '09:05:55 WIB',
  dateTime: '2026-12-12T02:05:55+00:00',
  coordinates: '-8.18,118.47',
  lintang: '8.18 LS',
  bujur: '118.47 BT',
  magnitude: '3.8',
  kedalaman: '10 km',
  wilayah: 'Pusat gempa berada di laut 39 km utara Dompu',
  potensi: 'Tidak berpotensi tsunami',
  dirasakan: 'III Bima',
  shakemapUrl: 'https://data.bmkg.go.id/DataMKG/TEWS/20261212090555.mmi.jpg',
};

const earthquakeList: Earthquake[] = Array.from({ length: 8 }, (_, index) => ({
  ...latestEarthquake,
  tanggal: `12 Des 2026`,
  magnitude: `${5 + index / 10}`,
  wilayah: `Lokasi gempa ${index + 1}`,
  dirasakan: `III-IV Wilayah ${index + 1}`,
}));

function localDate(timezone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function addDays(date: string, count: number): string {
  const result = new Date(`${date}T00:00:00Z`);
  result.setUTCDate(result.getUTCDate() + count);
  return result.toISOString().slice(0, 10);
}

function makeForecast(): WeatherForecast {
  const timezone = 'Asia/Jakarta';
  const today = localDate(timezone);
  const slot = (date: string, time: string, description: string, temperature: number) => ({
    localDatetime: `${date} ${time}:00`,
    temperature,
    humidity: 80,
    weatherDescription: description,
    windSpeed: 4.5,
    windDirection: 'NW',
  });
  return {
    location: {
      adm4: '33.18.11.2001',
      provinsi: 'Jawa Tengah',
      kotkab: 'Kabupaten Pati',
      kecamatan: 'Gembong',
      desa: 'Baleadi',
      timezone,
    },
    forecasts: [
      slot(today, '09:00', 'Cerah Berawan', 29),
      slot(today, '12:00', 'Hujan Ringan', 28),
      slot(addDays(today, 1), '09:00', 'Berawan', 27),
      slot(addDays(today, 1), '12:00', 'Hujan Ringan', 26),
      slot(addDays(today, 2), '09:00', 'Cerah', 30),
    ],
  };
}

const warnings: WeatherWarning[] = [{
  title: 'Hujan Lebat disertai Petir di Jawa Barat',
  description: 'Hujan lebat berpotensi terjadi di Bandung.',
  pubDate: 'Sat, 12 Dec 2026 11:00:00 +0700',
  link: 'https://bmkg.example/warning/1',
}];

const unsupported = async (): Promise<never> => {
  throw new Error('Unexpected service call.');
};

function createService(overrides: Partial<BmkgServiceContract> = {}): BmkgServiceContract {
  const defaults: BmkgServiceContract = {
    getLatestEarthquake: unsupported,
    getRecentEarthquakes: unsupported,
    getFeltEarthquakes: unsupported,
    getWeatherForecast: unsupported,
    getWeatherWarnings: unsupported,
  };
  return { ...defaults, ...overrides };
}

test('shows latest earthquake details and returns shakemap as image URL for parent and shortcut commands', async () => {
  const vm = new BmkgViewModel(createService({
    getLatestEarthquake: async () => latestEarthquake,
  }));
  const direct = await vm.handleCommandResult('gempa');
  assert.match(direct.text, /Magnitudo: M 3\.8/);
  assert.match(direct.text, /Potensi tsunami: Tidak berpotensi tsunami/);
  assert.match(direct.text, /III Bima/);
  assert.match(direct.text, /Sumber: BMKG/);
  assert.equal(direct.imageUrl, latestEarthquake.shakemapUrl);
  const parent = await vm.handleCommandResult('.bmkg gempa');
  assert.equal(parent.imageUrl, latestEarthquake.shakemapUrl);
  assert.match(await vm.handleCommand('infogempa'), /Informasi Gempa Bumi Terbaru/);
});

test('lists at most seven recent and felt earthquakes with MMI descriptions', async () => {
  const vm = new BmkgViewModel(createService({
    getRecentEarthquakes: async () => earthquakeList,
    getFeltEarthquakes: async () => earthquakeList,
  }));
  const recent = await vm.handleCommand('.gempa terkini');
  assert.match(recent, /7 Gempa M 5\.0\+ Terkini/);
  assert.match(recent, /Lokasi gempa 7/);
  assert.doesNotMatch(recent, /Lokasi gempa 8/);
  const m5 = await vm.handleCommand('.bmkg gempa m5');
  assert.match(m5, /M 5\.0\+/);
  const felt = await vm.handleCommand('gempa dirasakan');
  assert.match(felt, /Gempa Dirasakan Terkini/);
  assert.match(felt, /Dirasakan: III-IV Wilayah 1/);
});

test('formats today weather by three-hour slots and summarizes the following two days', async () => {
  const vm = new BmkgViewModel(createService({
    getWeatherForecast: async (query) => {
      assert.equal(query, 'Kemayoran');
      return makeForecast();
    },
  }));

  const text = await vm.handleCommand('cuaca Kemayoran');
  assert.match(text, /Desa|Baleadi/);
  assert.match(text, /Kecamatan Gembong/);
  assert.match(text, /Kabupaten Pati, Jawa Tengah/);
  assert.match(text, /09:00 — Cerah Berawan, 29°C, kelembapan 80%, angin 4\.5 km\/jam NW/);
  assert.match(text, /Ringkasan 2 hari berikutnya/);
  assert.match(text, /Hujan Ringan; 26–27°C/);
  assert.match(text, /Cerah; 30–30°C/);
  assert.match(text, /Sumber: BMKG/);
});

test('supports unfiltered and province-filtered weather warnings', async () => {
  const calls: Array<string | undefined> = [];
  const vm = new BmkgViewModel(createService({
    getWeatherWarnings: async (province) => {
      calls.push(province);
      return warnings;
    },
  }));

  assert.match(await vm.handleCommand('nowcast'), /Peringatan Dini Cuaca Aktif Indonesia/);
  assert.match(await vm.handleCommand('.peringatancuaca Jawa Barat'), /Peringatan Dini Cuaca — Jawa Barat/);
  assert.deepEqual(calls, [undefined, 'Jawa Barat']);
});

test('provides guidance, prompts for missing locations, and reports service errors', async () => {
  const vm = new BmkgViewModel(createService({
    getWeatherForecast: async () => { throw new Error('Layanan cuaca sedang bermasalah.'); },
  }));
  assert.match(await vm.handleCommand('.bmkg'), /Informasi Cuaca & Gempa BMKG/);
  assert.match(await vm.handleCommand('cuaca'), /Gunakan \.cuaca/);
  const error = await vm.handleCommand('cuaca Kudus');
  assert.match(error, /Layanan cuaca sedang bermasalah/);
  assert.match(error, /Sumber: BMKG/);
});
