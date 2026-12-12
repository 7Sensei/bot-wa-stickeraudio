import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  CalendarResult,
  HadisResult,
  QuranAyah,
  QuranResult,
  QuranSurah,
  SholatCity,
} from '../models/islam.service.js';
import { IslamViewModel, type IslamServiceContract } from './islam.vm.js';

const ayah: QuranAyah = {
  id: 1,
  surahNumber: 2,
  ayahNumber: 255,
  arab: 'اللَّهُ لَا إِلَٰهَ إِلَّا هُوَ',
  translation: 'Allah, tidak ada tuhan selain Dia.',
  audioUrl: 'https://audio.example/ayah.mp3',
  imageUrl: 'https://image.example/ayah.png',
  tafsir: {
    kemenag: { short: 'Ringkas <b>tafsir</b>', long: 'Panjang<br>tafsir' },
    quraish: 'Quraish',
    jalalayn: 'Jalalayn',
  },
  meta: { juz: 3, page: 42, manzil: 1, ruku: 5 },
};

const surah: QuranSurah = {
  number: 2,
  name: 'البقرة',
  nameLatin: 'Al-Baqarah',
  numberOfAyahs: 286,
  translation: 'Sapi Betina',
  revelation: 'Madaniyah',
};

const unsupported = async (): Promise<never> => {
  throw new Error('Unexpected service call in this test.');
};

function createService(overrides: Partial<IslamServiceContract> = {}): IslamServiceContract {
  const defaults: IslamServiceContract = {
    getSholatInfo: unsupported,
    getAllCities: unsupported,
    searchCities: unsupported,
    getSholatToday: unsupported,
    getSholatByPeriod: unsupported,
    getSurahList: unsupported,
    resolveSurah: unsupported,
    getRandomAyah: unsupported,
    getSajdahAyahs: unsupported,
    getAyahsByDivision: unsupported,
    getSurahOrRange: unsupported,
    getAyahDetail: unsupported,
    searchQuran: unsupported,
    getHadisPerawi: unsupported,
    searchHadis: unsupported,
    getHadisById: unsupported,
    getRandomHadis: unsupported,
    getArbainList: unsupported,
    getArbainDetail: unsupported,
    getRandomArbain: unsupported,
    getAllHusna: unsupported,
    getHusnaDetail: unsupported,
    getRandomHusna: unsupported,
    getKalenderToday: unsupported,
    convertMasehiToHijri: unsupported,
    convertHijriToMasehi: unsupported,
    getQiblaDirection: unsupported,
    checkHealth: unsupported,
  };
  return { ...defaults, ...overrides };
}

test('shows help for the parent command and handles nested module syntax', async () => {
  const vm = new IslamViewModel();
  const help = await vm.handleCommand('');
  assert.match(help, /Fitur Islami & Ibadah/);
  assert.match(help, /\.quran 2:255/);
  assert.match(help, /Sumber: MyQuran API v3/);

  const schedule = {
    kabko: 'Kudus',
    jadwal: { '2026-01-02': { tanggal: 'Jumat, 2 Januari', subuh: '04:20', maghrib: '17:55' } },
  };
  const nested = new IslamViewModel(createService({
    getSholatToday: async (city, timezone) => {
      assert.equal(city, 'Kudus');
      assert.equal(timezone, 'Asia/Makassar');
      return schedule;
    },
  }));
  const result = await nested.handleCommand('islam sholat Kudus wita');
  assert.match(result, /Jadwal Sholat Kudus/);
  assert.match(result, /Subuh: 04:20/);
});

test('formats prayer schedule and city search results', async () => {
  const calls: string[] = [];
  const vm = new IslamViewModel(createService({
    getSholatToday: async (city) => {
      calls.push(city);
      return { kabko: 'Kudus', jadwal: { today: { subuh: '04:20', isya: '19:10' } } };
    },
    searchCities: async (query): Promise<SholatCity[]> => [
      { id: 'city-1', name: `Kota ${query}` },
    ],
  }));

  const today = await vm.handleCommand('sholat Kudus');
  assert.match(today, /Subuh: 04:20/);
  assert.match(today, /Isya: 19:10/);
  assert.deepEqual(calls, ['Kudus']);

  const cities = await vm.handleCommand('sholat kota Semarang');
  assert.match(cities, /Kota Semarang/);
  assert.match(cities, /city-1/);
});

test('lists prayer cities and exposes public prayer API information', async () => {
  const vm = new IslamViewModel(createService({
    getAllCities: async () => [
      { id: 'city-1', name: 'Kudus' },
      { id: 'city-2', name: 'Semarang' },
    ],
    getSholatInfo: async () => ({ source: 'Kemenag', last_update: '2026-01-01' }),
  }));
  assert.match(await vm.handleCommand('sholat kota list'), /Kudus/);
  assert.match(await vm.handleCommand('sholat info'), /Kemenag/);
});

test('resolves Quran references, cleans tafsir HTML, and returns verse image', async () => {
  const vm = new IslamViewModel(createService({
    resolveSurah: async (value) => value === '2' || value.toLowerCase() === 'al-baqarah' ? surah : null,
    getAyahDetail: async () => ayah,
  }));

  const result = await vm.handleCommandResult('quran tafsir 2:255');
  assert.match(result.text, /Al-Baqarah 2:255/);
  assert.match(result.text, /Panjang\ntafsir/);
  assert.doesNotMatch(result.text, /<b>|<br>/);
  assert.equal(result.imageUrl, ayah.imageUrl);
});

test('formats Quran range, search, division, and random image result', async () => {
  const quranResult: QuranResult = {
    items: [{ ...ayah, surah }],
    total: 1,
    pagination: null,
    raw: {},
  };
  const vm = new IslamViewModel(createService({
    resolveSurah: async () => surah,
    getSurahOrRange: async () => quranResult,
    searchQuran: async (keyword): Promise<QuranResult> => {
      assert.equal(keyword, 'sabar');
      return quranResult;
    },
    getAyahsByDivision: async (division, number) => {
      assert.equal(division, 'juz');
      assert.equal(number, 1);
      return quranResult;
    },
    getRandomAyah: async () => ayah,
    getSurahList: async () => [surah],
  }));

  assert.match(await vm.handleCommand('quran al-baqarah 1-3'), /Al-Baqarah 1-3/);
  assert.match(await vm.handleCommand('quran cari sabar'), /Hasil Quran: sabar/);
  assert.match(await vm.handleCommand('quran juz 1'), /Al-Quran — JUZ 1/);
  assert.equal((await vm.handleCommandResult('quran random')).imageUrl, ayah.imageUrl);
  assert.match(await vm.handleCommand('quran list'), /Al-Baqarah/);
});

test('handles hadith search, detail, narrator information, and Arbain shortcut', async () => {
  const hadisResult: HadisResult = {
    items: [{ id: 42, text: { ar: 'نص', id: 'Kesabaran itu baik.' } }],
    total: 1,
    raw: {},
  };
  const vm = new IslamViewModel(createService({
    searchHadis: async (keyword, perawi) => {
      assert.equal(keyword, 'sabar');
      assert.equal(perawi, 'Bukhari');
      return hadisResult;
    },
    getHadisById: async () => ({
      id: 42,
      judul: 'Hadis tentang sabar',
      text: { ar: 'نص', id: 'Kesabaran itu baik.' },
      grade: 'Sahih',
      prev: 41,
      next: 43,
    }),
    getHadisPerawi: async () => ({
      summary: { total: 1, last_update: '2026-01-01' },
      rawi: { rawi: [{ id: 1, name: 'Abu Hurairah', grade: 'Sahabat' }] },
    }),
    getArbainDetail: async (number) => ({ no: String(number), judul: 'Niat', arab: 'نص', indo: 'Amal bergantung niat.' }),
    getArbainList: async () => [{ no: '1', judul: 'Niat' }],
  }));

  assert.match(await vm.handleCommand('hadis cari sabar perawi Bukhari'), /perawi: Bukhari/);
  assert.match(await vm.handleCommand('hadis id 42'), /Hadis tentang sabar/);
  assert.match(await vm.handleCommand('hadis perawi'), /Abu Hurairah/);
  assert.match(await vm.handleCommand('arbain 1'), /Amal bergantung niat/);
  assert.match(await vm.handleCommand('arbain'), /Daftar 42 Hadis/);
});

test('supports Husna, Hijriah, qibla, and health commands', async () => {
  const entry = { id: 1, arab: 'الرَّحْمَٰنُ', latin: 'Ar-Rahman', indo: 'Maha Pengasih' };
  const calendar: CalendarResult = {
    method: 'Hisab',
    adjustment: 0,
    ce: { today: '2026-01-01' },
    hijr: { day: 1, monthName: 'Muharam', year: 1447 },
  };
  const vm = new IslamViewModel(createService({
    getHusnaDetail: async () => entry,
    getRandomHusna: async () => entry,
    getAllHusna: async () => [entry],
    getKalenderToday: async () => calendar,
    convertMasehiToHijri: async () => calendar,
    convertHijriToMasehi: async () => calendar,
    getQiblaDirection: async () => ({
      latitude: -6.8,
      longitude: 110.8,
      direction: 294.2,
      displayName: 'Kudus',
    }),
    checkHealth: async () => ({ status: true, message: 'healthy' }),
  }));

  assert.match(await vm.handleCommand('husna 1'), /Maha Pengasih/);
  assert.match(await vm.handleCommand('husna list'), /Ar-Rahman/);
  assert.match(await vm.handleCommand('husna cari pengasih'), /Ar-Rahman/);
  assert.match(await vm.handleCommand('hijriah'), /Muharam/);
  assert.match(await vm.handleCommand('hijriah 2026-01-01'), /2026-01-01/);
  assert.match(await vm.handleCommand('hijriah masehi 1447-01-01'), /Kalender Masehi/);
  assert.match(await vm.handleCommand('kiblat Kudus'), /294\.20°/);
  assert.match(await vm.handleCommand('health'), /MyQuran API berfungsi/);
});

test('returns clear validation and service errors, and keeps replies below WhatsApp limit', async () => {
  const vm = new IslamViewModel(createService({
    resolveSurah: async (value) => value === '2' ? surah : null,
    getAllHusna: async () => Array.from({ length: 99 }, (_, index) => ({
      id: index + 1,
      arab: 'ع',
      latin: `name-${index}`,
      indo: 'x'.repeat(100),
    })),
    getAyahDetail: async () => { throw new Error('Data tidak ditemukan.'); },
  }));

  assert.match(await vm.handleCommand('hijriah 2026-99-99'), /Format tanggal Masehi/);
  assert.match(await vm.handleCommand('quran unknown:1'), /Gunakan \.quran/);
  assert.match(await vm.handleCommand('quran tafsir 2:255'), /Data tidak ditemukan/);
  const longReply = await vm.handleCommand('husna cari name');
  assert.ok(longReply.length <= 3500);
  assert.match(longReply, /Sumber: MyQuran API v3/);
});
