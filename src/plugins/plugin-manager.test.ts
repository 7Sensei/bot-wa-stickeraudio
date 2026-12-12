import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { ParsedCommand } from '../utils/message-extractor.js';
import { GitHubProfileViewModel } from '../viewmodels/github-profile.vm.js';
import { MyAnimeListViewModel } from '../viewmodels/myanimelist.vm.js';
import { MandiViewModel } from '../viewmodels/mandi.vm.js';
import { KursViewModel } from '../viewmodels/kurs.vm.js';
import { CryptoViewModel } from '../viewmodels/crypto.vm.js';
import { SteamViewModel } from '../viewmodels/steam.vm.js';
import { TcgViewModel } from '../viewmodels/tcg.vm.js';
import { TmdbViewModel } from '../viewmodels/tmdb.vm.js';
import { IslamViewModel } from '../viewmodels/islam.vm.js';
import { AutoSholatViewModel } from '../viewmodels/auto-sholat.vm.js';
import { HolidayViewModel } from '../viewmodels/holiday.vm.js';
import { BmkgViewModel } from '../viewmodels/bmkg.vm.js';
import { PostalCodeViewModel } from '../viewmodels/postal-code.vm.js';
import { WageViewModel } from '../viewmodels/wage.vm.js';
import { FreeFireViewModel } from '../viewmodels/freefire.vm.js';
import { CekGilaViewModel } from '../viewmodels/cek-gila.vm.js';
import { FishingViewModel } from '../viewmodels/fishing.vm.js';
import { StickerViewModel } from '../viewmodels/sticker.vm.js';
import { FishingStore } from '../models/fishing.store.js';
import { AmongUsViewModel } from '../viewmodels/among-us.vm.js';
import { PluginManager } from './plugin-manager.js';

function createKursViewModel(): KursViewModel {
  return new KursViewModel({
    getRate: async (currency) => ({
      baseCode: currency,
      idrRate: 15_000,
      lastUpdateUtc: 'Fri, 11 Dec 2026 00:00:00 +0000',
    }),
  });
}

function createCryptoViewModel(): CryptoViewModel {
  return new CryptoViewModel({
    getTickerPrice: async (symbol) => ({
      name: symbol === 'BTC' ? 'Bitcoin' : 'Ethereum',
      symbol,
      usdPrice: 90_000,
      idrPrice: 1_350_000_000,
      percentChange24h: 2.5,
      lastUpdated: '2026-12-11T12:00:00Z',
    }),
    convertCrypto: async () => 0.5,
  });
}

function createSteamViewModel(): SteamViewModel {
  return new SteamViewModel({
    searchGames: async (query) => [{
      appId: 570,
      name: query,
      isFree: true,
      priceIdr: null,
      initialPriceIdr: null,
      discountPercent: 0,
    }],
    getAppInfo: async (appId) => ({
      appId,
      name: 'Counter-Strike 2',
      isFree: true,
      developers: ['Valve'],
      genres: ['Action'],
      initialPriceIdr: null,
      finalPriceIdr: null,
      initialPriceFormatted: null,
      finalPriceFormatted: null,
      discountPercent: 0,
      currentPlayers: 123_456,
    }),
    getFeaturedSpecials: async () => [{
      appId: 570,
      name: 'Discounted Game',
      discountPercent: 50,
      originalPriceIdr: 100_000,
      finalPriceIdr: 50_000,
    }],
  });
}

function createTcgViewModel(): TcgViewModel {
  const product = {
    id: '253325',
    name: 'Monkey D. Luffy',
    code: 'OP03-070',
    type: 'Character',
    tcgName: 'One Piece Card Game',
    setName: 'Pillars of Strength',
    prices: [{ printing: 'Normal', low: 1, mid: 2, high: 3, market: 2 }],
    imageUrl: 'https://cards.example/luffy.jpg',
    isSilhouette: false,
  };
  return new TcgViewModel({
    getTcgs: async () => [{ name: 'One Piece Card Game', slug: 'one-piece' }],
    getSets: async () => [{
      id: 'op03',
      name: 'Pillars of Strength',
      code: 'OP03',
      releaseDate: '2023-06-30',
    }],
    searchProducts: async () => [product],
    getProductDetail: async () => ({ ...product, attributes: { Artist: 'Eiichiro Oda' } }),
    getPriceHistory: async () => [{
      date: '2026-12-11',
      printing: 'Normal',
      market: 2,
      mid: 2.1,
    }],
  });
}

function createTmdbViewModel(): TmdbViewModel {
  const summary = {
    id: 872585,
    mediaType: 'movie' as const,
    title: 'Oppenheimer',
    year: '2023',
    overview: 'Film',
    voteAverage: 8.5,
    popularity: 20,
    imageUrl: 'https://image.tmdb.org/t/p/w342/poster.jpg',
  };
  const providers = { flatrate: ['Netflix'], rent: [], buy: [] };
  return new TmdbViewModel({
    searchMulti: async (query) => [{ ...summary, title: query }],
    getMovieDetail: async (id) => ({
      id,
      title: 'Oppenheimer',
      originalTitle: 'Oppenheimer',
      releaseDate: '2023-07-21',
      runtime: 180,
      voteAverage: 8.5,
      voteCount: 100,
      genres: ['Drama'],
      tagline: '',
      overview: 'Film',
      budget: 0,
      revenue: 0,
      cast: ['Cillian Murphy'],
      director: 'Christopher Nolan',
      trailerUrl: null,
      providers,
      posterUrl: summary.imageUrl,
    }),
    getTvDetail: async (id) => ({
      id,
      title: 'Serial Example',
      originalTitle: 'Serial Example',
      firstAirDate: '2024-01-01',
      status: 'Ended',
      seasonCount: 1,
      episodeCount: 8,
      voteAverage: 8,
      genres: ['Drama'],
      overview: 'Serial',
      cast: ['Aktor'],
      trailerUrl: null,
      providers,
      posterUrl: summary.imageUrl,
    }),
    getPersonDetail: async (id) => ({
      id,
      name: 'Aktor Example',
      knownForDepartment: 'Acting',
      birthday: null,
      placeOfBirth: null,
      biography: 'Profil',
      profileUrl: summary.imageUrl,
      popularWorks: [],
    }),
    getTrending: async () => [summary],
    getRecommendations: async () => [summary],
  }, {
    getRate: async () => ({
      baseCode: 'USD',
      idrRate: 15_000,
      lastUpdateUtc: 'today',
    }),
  });
}

function createHolidayViewModel(): HolidayViewModel {
  return new HolidayViewModel({
    getHolidaysByYear: async () => [],
    getHolidaysByMonth: async () => [],
    checkDate: async (date) => ({
      date,
      dayName: 'Kamis',
      status: 'hari_kerja',
      holidays: [],
      isWeekend: false,
    }),
    getUpcomingHolidays: async () => [],
    searchHolidays: async () => [],
    getNationalObservances: async () => [],
  });
}

function createBmkgViewModel(): BmkgViewModel {
  const earthquake = {
    tanggal: '12 Des 2026',
    jam: '09:05:55 WIB',
    dateTime: '2026-12-12T02:05:55+00:00',
    coordinates: '-8.18,118.47',
    lintang: '8.18 LS',
    bujur: '118.47 BT',
    magnitude: '3.8',
    kedalaman: '10 km',
    wilayah: '39 km utara Dompu',
    potensi: 'Tidak berpotensi tsunami',
    dirasakan: 'III Bima',
    shakemapUrl: 'https://data.bmkg.go.id/DataMKG/TEWS/20261212090555.mmi.jpg',
  };
  return new BmkgViewModel({
    getLatestEarthquake: async () => earthquake,
    getRecentEarthquakes: async () => [earthquake],
    getFeltEarthquakes: async () => [earthquake],
    getWeatherForecast: async () => ({
      location: {
        adm4: '33.18.11.2001',
        provinsi: 'Jawa Tengah',
        kotkab: 'Kabupaten Pati',
        kecamatan: 'Gembong',
        desa: 'Baleadi',
        timezone: 'Asia/Jakarta',
      },
      forecasts: [],
    }),
    getWeatherWarnings: async () => [],
  });
}

function createPostalCodeViewModel(): PostalCodeViewModel {
  const entry = {
    postalCode: '10110',
    village: 'Gambir',
    district: 'Gambir',
    regency: 'Kota Administrasi Jakarta Pusat',
    province: 'DKI Jakarta',
  };
  return new PostalCodeViewModel({
    lookupByPostalCode: async () => [entry],
    searchByArea: async () => [entry],
    listProvinces: async () => ['DKI Jakarta', 'Jawa Tengah'],
    listRegencies: async (province) => [`Kabupaten ${province || 'Pati'}`],
  });
}

function createWageViewModel(): WageViewModel {
  const record = {
    year: 2026,
    provinceCode: '33',
    provinceName: 'Jawa Tengah',
    amountIdr: 2_327_386,
    sourceInstrument: 'Keputusan Gubernur Jawa Tengah Tahun 2025',
    effectiveDate: '2026-01-01',
  };
  const detail = {
    ...record,
    previousYear: 2025,
    previousAmountIdr: 2_169_349,
    increaseIdr: 158_037,
    increasePercent: 7.28,
  };
  return new WageViewModel({
    getAllUmp: async () => [record],
    getProvinceUmpDetail: async () => detail,
    getProvinceUmpHistory: async () => [{
      ...detail,
      previousYear: 2025,
    }],
    getRegencyUmk: async () => ({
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
    }),
  });
}

function createFreeFireViewModel(): FreeFireViewModel {
  const info = {
    basicInfo: {
      accountId: '10000001',
      nickname: 'Player One',
      level: 72,
      rank: 306,
      maxRank: 320,
      csRank: 18,
      csMaxRank: 20,
      rankingPoints: 4500,
      region: 'SG',
      liked: 1234,
      title: 'Champion',
      badgeId: 'badge-1',
      bannerId: 'banner-1',
    },
    clanBasicInfo: null,
    petInfo: null,
    creditScoreInfo: { creditScore: 100 },
    socialInfo: { signature: 'Ready to play' },
  };
  const modeStats = {
    gamesPlayed: 10,
    wins: 3,
    kills: 24,
    deaths: 8,
    headshots: 12,
    top3: 4,
    top5: 7,
    top10: 9,
    kdRatio: 3,
  };
  return new FreeFireViewModel({
    getPlayerInfo: async () => info,
    getPlayerStats: async () => ({
      brCareer_solo: modeStats,
      brCareer_duo: modeStats,
      brCareer_squad: modeStats,
    }),
    checkBanStatus: async () => ({ isBanned: false, period: 0, status: 'ok' }),
    getPlayerWishlist: async () => [],
    getCraftlandMap: async () => ({ mapName: 'Arena' }),
  });
}

const delay = (milliseconds: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

const context: ParsedCommand = {
  chatId: 'private@s.whatsapp.net',
  senderId: '6281234567890@s.whatsapp.net',
  messageId: 'message-id',
  command: 'testcmd',
  args: [],
  rawText: '.testcmd',
};

test('plugin manager loads commands and hot-reloads updated plugin modules', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'bot-plugins-'));
  const pluginPath = path.join(directory, 'test.plugin.ts');
  const manager = new PluginManager(directory);
  const services = {
    stickerVM: new StickerViewModel(),
    githubVM: new GitHubProfileViewModel(),
    myAnimeListVM: new MyAnimeListViewModel('test-client-id'),
    mandiVM: new MandiViewModel(),
    kursVM: createKursViewModel(),
    cryptoVM: createCryptoViewModel(),
    steamVM: createSteamViewModel(),
    tcgVM: createTcgViewModel(),
    tmdbVM: createTmdbViewModel(),
    islamVM: new IslamViewModel(),
    autoSholatVM: new AutoSholatViewModel(),
    holidayVM: createHolidayViewModel(),
    bmkgVM: createBmkgViewModel(),
    postalCodeVM: createPostalCodeViewModel(),
    wageVM: createWageViewModel(),
    freefireVM: createFreeFireViewModel(),
    cekGilaVM: new CekGilaViewModel(() => 0.5),
    fishingVM: new FishingViewModel(
      new FishingStore(path.join(directory, 'data', 'fishing.json')),
      () => 100_000,
      () => 0.2
    ),
    amongUsVM: new AmongUsViewModel(),
  };

  t.after(async () => {
    await manager.stop();
    await rm(directory, { recursive: true, force: true });
  });

  const writePlugin = (text: string) => writeFile(
    pluginPath,
    `export default {
      name: "test-plugin",
      commands: ["testcmd"],
      requiresGroupMetadata: ["testcmd"],
      handle: async () => ({ isMenu: true, menuText: "${text}" })
    };`
  );
  await writePlugin('version-one');
  await manager.start();
  assert.equal((await manager.dispatch('testcmd', context, services))?.menuText, 'version-one');
  assert.equal(manager.requiresGroupMetadata('testcmd'), true);
  assert.deepEqual(await manager.getCommands(), ['testcmd']);

  await writePlugin('version-two');
  const deadline = Date.now() + 5000;
  let latest: string | undefined;
  while (Date.now() < deadline && latest !== 'version-two') {
    latest = (await manager.dispatch('testcmd', context, services))?.menuText;
    if (latest !== 'version-two') await delay(50);
  }
  assert.equal(latest, 'version-two');
});

test('built-in command plugins register metadata requirements and mandi works in private chats', async (t) => {
  const manager = new PluginManager(path.resolve(process.cwd(), 'src', 'plugins'));
  t.after(() => manager.stop());
  const fishingDirectory = await mkdtemp(path.join(os.tmpdir(), 'fishing-plugin-test-'));
  t.after(() => rm(fishingDirectory, { recursive: true, force: true }));
  const amongUsVM = new AmongUsViewModel(
    () => 0,
    async () => undefined,
    async () => true
  );
  t.after(() => amongUsVM.dispose());

  await manager.start();
  assert.equal(manager.requiresGroupMetadata('gc-close'), true);
  assert.equal(manager.requiresGroupMetadata('join'), false);
  assert.equal(manager.requiresGroupMetadata('autosholat'), true);
  assert.equal(manager.requiresGroupMetadata('autoadzan'), true);
  assert.equal(manager.requiresGroupMetadata('ghstalk'), false);
  assert.equal(manager.requiresGroupMetadata('anime'), false);
  assert.equal(manager.requiresGroupMetadata('animeinfo'), false);
  assert.equal(manager.requiresGroupMetadata('topanime'), false);
  assert.equal(manager.requiresGroupMetadata('seasonal'), false);
  assert.equal(manager.requiresGroupMetadata('manga'), false);
  assert.equal(manager.requiresGroupMetadata('mangainfo'), false);
  assert.equal(manager.requiresGroupMetadata('topmanga'), false);
  const commands = await manager.getCommands();
  assert.equal(commands.some((command) =>
    ['ip', 'iplookup', 'ipbot', 'botip'].includes(command)
  ), false);
  assert.equal(commands.includes('mandi'), true);
  assert.equal(commands.includes('kurs'), true);
  assert.equal(commands.includes('valas'), true);
  assert.equal(commands.includes('crypto'), true);
  assert.equal(commands.includes('koin'), true);
  assert.equal(commands.includes('coin'), true);
  assert.equal(commands.includes('steam'), true);
  assert.equal(commands.includes('tcg'), true);
  assert.equal(commands.includes('card'), true);
  assert.equal(commands.includes('kartu'), true);
  assert.equal(commands.includes('tmdb'), true);
  assert.equal(commands.includes('film'), true);
  assert.equal(commands.includes('movie'), true);
  assert.equal(commands.includes('series'), true);
  for (const command of [
    'islam', 'muslim', 'islami', 'sholat', 'jadwalsholat', 'imsak',
    'quran', 'alquran', 'ayat', 'surat', 'surah', 'hadis', 'hadits',
    'arbain', 'husna', 'asmaulhusna', 'hijriah', 'kalender', 'hijri',
    'kiblat', 'qibla',
  ]) {
    assert.equal(commands.includes(command), true);
  }
  for (const command of ['kodepos', 'pos', 'postal', 'cekkodepos']) {
    assert.equal(commands.includes(command), true);
  }
  assert.equal(commands.includes('autosholat'), true);
  assert.equal(commands.includes('autoadzan'), true);
  for (const command of ['libur', 'harilibur', 'tanggalmerah', 'cuti']) {
    assert.equal(commands.includes(command), true);
  }
  for (const command of [
    'bmkg', 'gempa', 'infogempa', 'cuaca', 'prakiraancuaca', 'nowcast', 'peringatancuaca',
  ]) {
    assert.equal(commands.includes(command), true);
  }
  for (const command of ['ump', 'umk', 'umr', 'upah']) {
    assert.equal(commands.includes(command), true);
  }
  for (const command of ['ff', 'freefire', 'cekff']) {
    assert.equal(commands.includes(command), true);
  }
  for (const command of ['cekgila', 'gila']) {
    assert.equal(commands.includes(command), true);
  }
  for (const command of ['mancing', 'pancing', 'fishing', 'topmancing', 'tasikan']) {
    assert.equal(commands.includes(command), true);
  }
  for (const command of ['amongus', 'au', 'impostor', 'vote', 'tuduh']) {
    assert.equal(commands.includes(command), true);
  }

  const services = {
    stickerVM: new StickerViewModel(),
    githubVM: new GitHubProfileViewModel(),
    myAnimeListVM: new MyAnimeListViewModel('test-client-id'),
    mandiVM: new MandiViewModel(),
    kursVM: createKursViewModel(),
    cryptoVM: createCryptoViewModel(),
    steamVM: createSteamViewModel(),
    tcgVM: createTcgViewModel(),
    tmdbVM: createTmdbViewModel(),
    islamVM: new IslamViewModel(),
    autoSholatVM: new AutoSholatViewModel(),
    holidayVM: createHolidayViewModel(),
    bmkgVM: createBmkgViewModel(),
    postalCodeVM: createPostalCodeViewModel(),
    wageVM: createWageViewModel(),
    freefireVM: createFreeFireViewModel(),
    cekGilaVM: new CekGilaViewModel(() => 0.5),
    fishingVM: new FishingViewModel(
      new FishingStore(path.join(fishingDirectory, 'fishing.json')),
      () => 100_000,
      () => 0.2
    ),
    amongUsVM,
  };
  const fishingHelp = await manager.dispatch('mancing', {
    ...context,
    command: 'mancing',
    args: ['help'],
    senderJid: context.senderId,
    senderName: 'Pemancing',
  }, services);
  assert.match(fishingHelp?.menuText || '', /Mancing Mania — Panduan/);
  const fishingLeaderboard = await manager.dispatch('topmancing', {
    ...context,
    command: 'topmancing',
    args: [],
    senderJid: context.senderId,
  }, services);
  assert.match(fishingLeaderboard?.menuText || '', /Belum ada pemancing/);
  const fishingBag = await manager.dispatch('tasikan', {
    ...context,
    command: 'tasikan',
    args: [],
    senderJid: context.senderId,
  }, services);
  assert.match(fishingBag?.menuText || '', /Tas Pemancing/);
  const amongUsHelp = await manager.dispatch('au', {
    ...context,
    command: 'au',
    args: ['help'],
    isGroup: true,
  }, services);
  assert.match(amongUsHelp?.menuText || '', /Among Us — Panduan/);
  const cekGilaReply = await manager.dispatch('cekgila', {
    ...context,
    command: 'cekgila',
    args: [],
    mentionedJids: ['6281111111111@s.whatsapp.net'],
    senderJid: context.senderId,
    senderName: 'Pengirim',
  }, services);
  assert.match(cekGilaReply?.menuText || '', /Target: @6281111111111/);
  assert.deepEqual(cekGilaReply?.mentions, ['6281111111111@s.whatsapp.net']);
  const islamReply = await manager.dispatch('islam', {
    ...context,
    command: 'islam',
    args: [],
  }, services);
  assert.match(islamReply?.menuText || '', /Fitur Islami & Ibadah/);
  const autoSholatReply = await manager.dispatch('autoadzan', {
    ...context,
    command: 'autoadzan',
    args: ['help'],
  }, services);
  assert.match(autoSholatReply?.menuText || '', /Pengingat Sholat Otomatis/);
  const holidayReply = await manager.dispatch('libur', {
    ...context,
    command: 'libur',
    args: ['help'],
  }, services);
  assert.match(holidayReply?.menuText || '', /Panduan Hari Libur Indonesia/);
  const bmkgReply = await manager.dispatch('bmkg', {
    ...context,
    command: 'bmkg',
    args: [],
  }, services);
  assert.match(bmkgReply?.menuText || '', /Informasi Cuaca & Gempa BMKG/);
  const earthquakeReply = await manager.dispatch('gempa', {
    ...context,
    command: 'gempa',
    args: [],
  }, services);
  assert.match(earthquakeReply?.menuText || '', /Potensi tsunami/);
  assert.equal(earthquakeReply?.imageUrl, 'https://data.bmkg.go.id/DataMKG/TEWS/20261212090555.mmi.jpg');
  const postalHelpReply = await manager.dispatch('kodepos', {
    ...context,
    command: 'kodepos',
    args: [],
  }, services);
  assert.match(postalHelpReply?.menuText || '', /Panduan Kode Pos Indonesia/);
  const postalReply = await manager.dispatch('pos', {
    ...context,
    command: 'pos',
    args: ['10110'],
  }, services);
  assert.match(postalReply?.menuText || '', /\*10110\*/);
  assert.match(postalReply?.menuText || '', /Gambir/);
  const wageHelpReply = await manager.dispatch('ump', {
    ...context,
    command: 'ump',
    args: ['help'],
  }, services);
  assert.match(wageHelpReply?.menuText || '', /Panduan UMP\/UMK Indonesia/);
  const umkReply = await manager.dispatch('umk', {
    ...context,
    command: 'umk',
    args: ['Kudus'],
  }, services);
  assert.match(umkReply?.menuText || '', /UMK Kabupaten Kudus/);
  assert.match(umkReply?.menuText || '', /Sumber: Refnusa/);
  const freeFireHelpReply = await manager.dispatch('ff', {
    ...context,
    command: 'ff',
    args: ['help'],
  }, services);
  assert.match(freeFireHelpReply?.menuText || '', /Panduan Free Fire/);
  const freeFireProfileReply = await manager.dispatch('freefire', {
    ...context,
    command: 'freefire',
    args: ['10000001'],
  }, services);
  assert.match(freeFireProfileReply?.menuText || '', /Player One/);
  assert.match(freeFireProfileReply?.menuText || '', /Sumber: Free Fire Community API/);
  const kursReply = await manager.dispatch('kurs', {
    ...context,
    command: 'kurs',
    args: ['USD', '100'],
  }, services);
  assert.match(kursReply?.menuText || '', /USD\/IDR/);
  assert.match(kursReply?.menuText || '', /1\.500\.000/);
  const valasReply = await manager.dispatch('valas', {
    ...context,
    command: 'valas',
    args: ['SGD'],
  }, services);
  assert.match(valasReply?.menuText || '', /SGD\/IDR/);
  const cryptoReply = await manager.dispatch('crypto', {
    ...context,
    command: 'crypto',
    args: [],
  }, services);
  assert.match(cryptoReply?.menuText || '', /Bitcoin \(BTC\)/);
  const koinReply = await manager.dispatch('koin', {
    ...context,
    command: 'koin',
    args: ['ETH'],
  }, services);
  assert.match(koinReply?.menuText || '', /Ethereum \(ETH\)/);
  const steamReply = await manager.dispatch('steam', {
    ...context,
    command: 'steam',
    args: ['Dota', '2'],
  }, services);
  assert.match(steamReply?.menuText || '', /Dota 2/);
  const steamAppReply = await manager.dispatch('steam', {
    ...context,
    command: 'steam',
    args: ['730'],
  }, services);
  assert.match(steamAppReply?.menuText || '', /Counter-Strike 2/);
  const steamSaleReply = await manager.dispatch('steam', {
    ...context,
    command: 'steam',
    args: ['diskon'],
  }, services);
  assert.match(steamSaleReply?.menuText || '', /Discounted Game/);
  const tcgReply = await manager.dispatch('tcg', {
    ...context,
    command: 'tcg',
    args: ['one-piece', 'luffy'],
  }, services);
  assert.match(tcgReply?.menuText || '', /Monkey D\. Luffy/);
  const cardReply = await manager.dispatch('card', {
    ...context,
    command: 'card',
    args: ['detail', '253325'],
  }, services);
  assert.match(cardReply?.menuText || '', /Eiichiro Oda/);
  assert.equal(cardReply?.imageUrl, 'https://cards.example/luffy.jpg');
  const kartuReply = await manager.dispatch('kartu', {
    ...context,
    command: 'kartu',
    args: ['list'],
  }, services);
  assert.match(kartuReply?.menuText || '', /One Piece Card Game/);
  const tmdbReply = await manager.dispatch('tmdb', {
    ...context,
    command: 'tmdb',
    args: ['Oppenheimer'],
  }, services);
  assert.match(tmdbReply?.menuText || '', /Oppenheimer/);
  const filmReply = await manager.dispatch('film', {
    ...context,
    command: 'film',
    args: ['movie', '872585'],
  }, services);
  assert.match(filmReply?.menuText || '', /Christopher Nolan/);
  assert.equal(filmReply?.imageUrl, 'https://image.tmdb.org/t/p/w342/poster.jpg');
  const movieReply = await manager.dispatch('movie', {
    ...context,
    command: 'movie',
    args: ['tv', '1399'],
  }, services);
  assert.match(movieReply?.menuText || '', /Serial Example/);
  const seriesReply = await manager.dispatch('series', {
    ...context,
    command: 'series',
    args: ['person', '525'],
  }, services);
  assert.match(seriesReply?.menuText || '', /Aktor Example/);

  const privateReply = await manager.dispatch('mandi', { ...context, isGroup: false }, services);
  assert.ok(privateReply?.menuText);
  assert.deepEqual(privateReply?.mentions, []);

  const mentionedJid = '6281234567890@s.whatsapp.net';
  const mentionedReply = await manager.dispatch('mandi', {
    ...context,
    chatId: 'group@g.us',
    mentionedJids: [mentionedJid],
    quotedParticipant: '6289876543210@s.whatsapp.net',
  }, services);
  assert.match(mentionedReply?.menuText || '', /^@6281234567890 /);
  assert.deepEqual(mentionedReply?.mentions, [mentionedJid]);

  const quotedReply = await manager.dispatch('mandi', {
    ...context,
    chatId: 'another-chat@s.whatsapp.net',
    quotedParticipant: mentionedJid,
  }, services);
  assert.match(quotedReply?.menuText || '', /^@6281234567890 /);
  assert.deepEqual(quotedReply?.mentions, [mentionedJid]);
});
