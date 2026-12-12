import {
  IslamService,
  IslamServiceError,
  islamService,
  type CalendarResult,
  type HadisResult,
  type QuranAyah,
  type QuranDivision,
  type QuranResult,
  type QuranSurah,
  type SholatCity,
} from '../models/islam.service.js';

export interface IslamServiceContract {
  getSholatInfo(): Promise<Record<string, unknown>>;
  getAllCities(): Promise<SholatCity[]>;
  searchCities(keyword: string): Promise<SholatCity[]>;
  getSholatToday(cityOrId: string, tz?: string): Promise<Record<string, unknown>>;
  getSholatByPeriod(cityOrId: string, period: string): Promise<Record<string, unknown>>;
  getSurahList(): Promise<QuranSurah[]>;
  resolveSurah(value: string): Promise<QuranSurah | null>;
  getRandomAyah(): Promise<QuranAyah>;
  getSajdahAyahs(): Promise<QuranAyah[]>;
  getAyahsByDivision(type: QuranDivision, number: number): Promise<QuranResult>;
  getSurahOrRange(surah: number, start?: number, end?: number): Promise<QuranResult>;
  getAyahDetail(surah: number, ayah: number): Promise<QuranAyah>;
  searchQuran(keyword: string): Promise<QuranResult>;
  getHadisPerawi(): Promise<Record<string, unknown>>;
  searchHadis(keyword: string, perawi?: string): Promise<HadisResult>;
  getHadisById(id: string | number): Promise<Record<string, unknown>>;
  getRandomHadis(): Promise<Record<string, unknown>>;
  getArbainList(): Promise<Record<string, unknown>[]>;
  getArbainDetail(nomor: number): Promise<Record<string, unknown>>;
  getRandomArbain(): Promise<Record<string, unknown>>;
  getAllHusna(): Promise<Array<{ id: number; arab: string; latin: string; indo: string }>>;
  getHusnaDetail(number: number): Promise<{ id: number; arab: string; latin: string; indo: string }>;
  getRandomHusna(): Promise<{ id: number; arab: string; latin: string; indo: string }>;
  getKalenderToday(): Promise<CalendarResult>;
  convertMasehiToHijri(dateStr: string): Promise<CalendarResult>;
  convertHijriToMasehi(dateStr: string): Promise<CalendarResult>;
  getQiblaDirection(locationOrCoords: string): Promise<{
    latitude: number;
    longitude: number;
    direction: number;
    displayName: string;
  }>;
  checkHealth(): Promise<Record<string, unknown>>;
}

export interface IslamCommandResult {
  text: string;
  imageUrl?: string;
}

const SOURCE = 'Sumber: MyQuran API v3 (Bimas Islam Kemenag RI)';
const MAX_TEXT_LENGTH = 3500;

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function text(value: unknown, fallback = '-'): string {
  return typeof value === 'string' || typeof value === 'number'
    ? String(value)
    : fallback;
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function cleanText(value: string): string {
  return value
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function limited(lines: string[], remaining = 0): string {
  const sourceLine = SOURCE;
  const bodyLines = lines.filter(Boolean);
  let output = [...bodyLines, sourceLine].join('\n');
  if (output.length <= MAX_TEXT_LENGTH) return output;

  const suffix = remaining > 0
    ? `\n… dan ${remaining} data lainnya. Gunakan perintah dengan nomor/halaman tertentu untuk melanjutkan.`
    : '\n… teks dipersingkat agar nyaman dibaca di WhatsApp.';
  const budget = MAX_TEXT_LENGTH - sourceLine.length - suffix.length - 1;
  let body = '';
  for (const line of bodyLines) {
    const addition = `${body ? '\n' : ''}${line}`;
    if (body.length + addition.length > budget) break;
    body += addition;
  }
  output = `${body}${suffix}\n${sourceLine}`;
  return output.slice(0, MAX_TEXT_LENGTH);
}

function objectEntries(value: unknown): Array<[string, unknown]> {
  return Object.entries(record(value));
}

function ayahLines(ayah: QuranAyah, includeTafsir = false): string[] {
  const surah = ayah.surah?.nameLatin || `Surat ${ayah.surahNumber}`;
  const lines = [
    `📖 *${surah} ${ayah.surahNumber}:${ayah.ayahNumber}*`,
    ayah.arab,
    cleanText(ayah.translation),
  ];
  const shortTafsir = cleanText(ayah.tafsir.kemenag.short);
  const longTafsir = cleanText(ayah.tafsir.kemenag.long);
  if (includeTafsir) {
    if (longTafsir) lines.push(`*Tafsir Kemenag:*\n${longTafsir}`);
    if (ayah.tafsir.quraish) lines.push(`*Quraish Shihab:*\n${cleanText(ayah.tafsir.quraish)}`);
    if (ayah.tafsir.jalalayn) lines.push(`*Jalalayn:*\n${cleanText(ayah.tafsir.jalalayn)}`);
  } else if (shortTafsir) {
    lines.push(`*Tafsir Kemenag:*\n${shortTafsir}`);
  }
  const meta = ayah.meta;
  const metaLines = [
    ['Juz', meta.juz],
    ['Halaman', meta.page],
    ['Manzil', meta.manzil],
    ['Ruku', meta.ruku],
  ].filter(([, value]) => value !== null && value !== undefined)
    .map(([label, value]) => `${label} ${String(value)}`);
  if (metaLines.length > 0) lines.push(`• ${metaLines.join(' | ')}`);
  if (ayah.audioUrl) lines.push(`🎧 Audio: ${ayah.audioUrl}`);
  return lines;
}

function parseDate(date: string, hijri = false): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const [year, month, day] = date.split('-').map(Number);
  if (hijri) return month! >= 1 && month! <= 12 && day! >= 1 && day! <= 30;
  const parsed = new Date(Date.UTC(year!, month! - 1, day));
  return parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month! - 1 &&
    parsed.getUTCDate() === day;
}

function formatCalendarDate(value: unknown): string {
  const data = record(value);
  const date = text(data.today, '');
  if (date) return date;
  return [
    text(data.dayName, ''),
    `${text(data.day, '')} ${text(data.monthName, '')} ${text(data.year, '')}`,
  ].filter(Boolean).join(', ');
}

function formatHadisLines(hadis: Record<string, unknown>, heading = '📚 *Hadis*'): string[] {
  const content = record(hadis.text);
  const arab = text(content.ar, '');
  const translation = text(content.id ?? hadis.indo, '');
  const lines = [
    heading,
    `• ID/No: ${text(hadis.id ?? hadis.no)}`,
  ];
  const title = text(hadis.judul, '');
  if (title) lines.push(`• Judul: ${title}`);
  if (arab) lines.push(arab);
  if (translation) lines.push(cleanText(translation));
  if (hadis.grade) lines.push(`• Derajat: ${text(hadis.grade)}`);
  if (hadis.takhrij) lines.push(`• Perawi/Takhrij: ${cleanText(text(hadis.takhrij))}`);
  if (hadis.hikmah) lines.push(`• Hikmah: ${cleanText(text(hadis.hikmah))}`);
  if (hadis.prev !== null && hadis.prev !== undefined) lines.push(`← Sebelumnya: .hadis id ${text(hadis.prev)}`);
  if (hadis.next !== null && hadis.next !== undefined) lines.push(`→ Berikutnya: .hadis id ${text(hadis.next)}`);
  return lines;
}

function formatArbainLines(hadis: Record<string, unknown>): string[] {
  return [
    `📚 *Hadis Arbain Nawawi No. ${text(hadis.no)} — ${text(hadis.judul)}*`,
    text(hadis.arab, ''),
    cleanText(text(hadis.indo, '')),
  ].filter(Boolean);
}

export class IslamViewModel {
  constructor(private readonly service: IslamServiceContract = islamService) {}

  async handleCommand(rawInput: string): Promise<string> {
    return (await this.handleCommandResult(rawInput)).text;
  }

  async handleCommandResult(rawInput: string): Promise<IslamCommandResult> {
    const input = this.normalizeInput(rawInput.trim());
    if (!input) return { text: this.help() };
    const [module, ...args] = input.split(/\s+/);
    try {
      switch (module) {
        case 'sholat':
          return await this.sholat(args);
        case 'quran':
          return await this.quran(args);
        case 'hadis':
          return await this.hadis(args);
        case 'husna':
          return await this.husna(args);
        case 'hijriah':
          return await this.hijriah(args);
        case 'kiblat':
          return await this.kiblat(args);
        case 'health':
          return await this.health();
        default:
          return { text: this.withSource(`Modul "${module}" tidak dikenal. Ketik .islam untuk bantuan.`) };
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Terjadi kesalahan saat menghubungi MyQuran API.';
      return { text: this.withSource(`❌ ${message}`) };
    }
  }

  private normalizeInput(input: string): string {
    if (!input) return '';
    const [first, ...rest] = input.split(/\s+/);
    const command = first!.toLowerCase();
    const shortcuts: Record<string, string> = {
      muslim: 'islam',
      islami: 'islam',
      jadwalsholat: 'sholat',
      imsak: 'sholat',
      alquran: 'quran',
      ayat: 'quran',
      surat: 'quran',
      surah: 'quran',
      hadits: 'hadis',
      asmaulhusna: 'husna',
      kalender: 'hijriah',
      hijri: 'hijriah',
      qibla: 'kiblat',
    };
    if (command === 'islam' || command === 'muslim' || command === 'islami') {
      const subcommand = rest[0]?.toLowerCase();
      if (!subcommand) return '';
      return this.normalizeInput(rest.join(' '));
    }
    if (command === 'arbain') return `hadis arbain ${rest.join(' ')}`.trim();
    const normalized = shortcuts[command] || command;
    return [normalized, ...rest].join(' ').trim();
  }

  private async sholat(args: string[]): Promise<IslamCommandResult> {
    if (args[0]?.toLowerCase() === 'info') {
      const info = await this.service.getSholatInfo();
      const details = objectEntries(info)
        .filter(([, value]) => typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
        .map(([key, value]) => `• ${key}: ${String(value)}`);
      return { text: limited(['🕌 *Informasi Jadwal Sholat*', ...details]) };
    }
    if (args[0]?.toLowerCase() === 'kota') {
      const keyword = args.slice(1).join(' ').trim();
      if (!keyword || keyword.toLowerCase() === 'list') {
        const cities = await this.service.getAllCities();
        return {
          text: limited([
            `📍 *Daftar kabupaten/kota* (${cities.length} tersedia)`,
            ...cities.slice(0, 25).map((city) => `• ${city.name} — ID: \`${city.id}\``),
            'Cari lebih spesifik: .sholat kota <nama kota>',
          ], Math.max(0, cities.length - 25)),
        };
      }
      const cities = await this.service.searchCities(keyword);
      return {
        text: limited([
          `📍 *Kabupaten/kota cocok: ${keyword}*`,
          ...(cities.length
            ? cities.map((city) => `• ${city.name} — ID: \`${city.id}\``)
            : ['Tidak ada kota/kabupaten yang cocok.']),
        ], Math.max(0, cities.length - 20)),
      };
    }
    if (args.length === 0) {
      return { text: this.withSource('Gunakan .sholat <nama kota> [YYYY-MM-DD|YYYY-MM]. Contoh: .sholat Kudus atau .sholat Jakarta wita.') };
    }
    const timezoneWord = args.at(-1)?.toLowerCase();
    const tz = timezoneWord === 'wita'
      ? 'Asia/Makassar'
      : timezoneWord === 'wit'
        ? 'Asia/Jayapura'
        : 'Asia/Jakarta';
    const cityArgs = ['wib', 'wita', 'wit'].includes(timezoneWord || '')
      ? args.slice(0, -1)
      : args;
    const period = cityArgs.at(-1);
    const hasPeriod = Boolean(period && /^\d{4}-\d{2}(?:-\d{2})?$/.test(period));
    const city = (hasPeriod ? cityArgs.slice(0, -1) : cityArgs).join(' ').trim();
    if (!city) return { text: this.withSource('Masukkan nama kota atau ID kota.') };
    const schedule = hasPeriod
      ? await this.service.getSholatByPeriod(city, period!)
      : await this.service.getSholatToday(city, tz);
    const jadwal = record(schedule.jadwal);
    const entries = objectEntries(jadwal);
    const lines = [
      `🕌 *Jadwal Sholat ${text(schedule.kabko, city)}${schedule.prov ? `, ${text(schedule.prov)}` : ''}*`,
      ...(hasPeriod ? [`Periode: ${period}`] : [`Zona waktu: ${tz}`]),
    ];
    for (const [date, value] of entries.slice(0, 10)) {
      const day = record(value);
      lines.push(`\n*${text(day.tanggal, date)}*`);
      for (const prayer of ['imsak', 'subuh', 'terbit', 'dhuha', 'dzuhur', 'ashar', 'maghrib', 'isya']) {
        if (day[prayer] !== undefined) {
          lines.push(`• ${prayer[0]!.toUpperCase()}${prayer.slice(1)}: ${text(day[prayer])}`);
        }
      }
    }
    if (entries.length === 0) {
      const day = schedule;
      lines.push(`\n*${text(day.tanggal, 'Jadwal')}*`);
      for (const prayer of ['imsak', 'subuh', 'terbit', 'dhuha', 'dzuhur', 'ashar', 'maghrib', 'isya']) {
        if (day[prayer] !== undefined) lines.push(`• ${prayer}: ${text(day[prayer])}`);
      }
    }
    return { text: limited(lines, Math.max(0, entries.length - 10)) };
  }

  private async quran(args: string[]): Promise<IslamCommandResult> {
    const command = args[0]?.toLowerCase();
    if (!command || command === 'surat' || command === 'surah' || command === 'list') {
      const surahs = await this.service.getSurahList();
      if (!command || command === 'list') {
        return {
          text: limited([
            '📖 *Daftar Surat Al-Quran*',
            ...surahs.map((surah) => `${surah.number}. ${surah.nameLatin} — ${surah.translation} (${surah.numberOfAyahs} ayat)`),
            'Contoh: .quran 2:255 | .quran al-kahfi 1-10',
          ], Math.max(0, surahs.length - 40)),
        };
      }
      const keyword = args.slice(1).join(' ').trim();
      if (!keyword) {
        return { text: this.withSource('Cari surat dengan .quran <nama surat> atau baca ayat dengan .quran <surat>:<ayat>.') };
      }
      const matches = surahs.filter((surah) =>
        surah.nameLatin.toLowerCase().includes(keyword.toLowerCase()) ||
        surah.translation.toLowerCase().includes(keyword.toLowerCase())
      );
      return {
        text: limited([
          `📖 *Surat cocok: ${keyword}*`,
          ...(matches.length
            ? matches.map((surah) => `${surah.number}. ${surah.nameLatin} — ${surah.translation} (${surah.numberOfAyahs} ayat)`)
            : ['Surat tidak ditemukan.']),
        ], Math.max(0, matches.length - 30)),
      };
    }
    if (command === 'random') {
      const ayah = await this.service.getRandomAyah();
      return {
        text: limited(ayahLines(ayah)),
        ...(ayah.imageUrl ? { imageUrl: ayah.imageUrl } : {}),
      };
    }
    if (command === 'sajdah' || command === 'sajda') {
      const ayahs = await this.service.getSajdahAyahs();
      return {
        text: limited([
          '🤲 *Ayat Sajdah*',
          ...ayahs.map((ayah) => `• ${ayah.surah?.nameLatin || `Surat ${ayah.surahNumber}`} ${ayah.surahNumber}:${ayah.ayahNumber} — ${cleanText(ayah.translation)}`),
        ], Math.max(0, ayahs.length - 20)),
      };
    }
    if (command === 'cari' || command === 'search') {
      const keyword = args.slice(1).join(' ').trim();
      if (!keyword) return { text: this.withSource('Gunakan .quran cari <kata kunci>.') };
      const result = await this.service.searchQuran(keyword);
      return {
        text: limited([
          `🔎 *Hasil Quran: ${keyword}*`,
          ...(result.items.length
            ? result.items.slice(0, 10).map((ayah) =>
              `• ${ayah.surah?.nameLatin || `Surat ${ayah.surahNumber}`} ${ayah.surahNumber}:${ayah.ayahNumber} — ${cleanText(ayah.translation)}`
            )
            : ['Tidak ada ayat yang cocok.']),
          `Total hasil: ${result.total ?? result.items.length}`,
        ], Math.max(0, result.items.length - 10)),
      };
    }
    if (['juz', 'page', 'manzil', 'ruku', 'hizb'].includes(command)) {
      const number = Number(args[1]);
      if (!Number.isSafeInteger(number) || number < 1) {
        return { text: this.withSource(`Gunakan .quran ${command} <nomor>.`) };
      }
      const result = await this.service.getAyahsByDivision(command as QuranDivision, number);
      return {
        text: limited([
          `📖 *Al-Quran — ${command.toUpperCase()} ${number}*`,
          `Total ayat: ${result.total ?? result.items.length}`,
          ...result.items.slice(0, 5).map((ayah) => [
            `\n${ayah.surah?.nameLatin || `Surat ${ayah.surahNumber}`} ${ayah.surahNumber}:${ayah.ayahNumber}`,
            ayah.arab,
            cleanText(ayah.translation),
          ].join('\n')),
          'Untuk melihat bagian lain, gunakan pembagian atau nomor halaman yang diinginkan.',
        ], Math.max(0, (result.total ?? result.items.length) - 5)),
      };
    }
    if (command === 'tafsir') {
      const reference = args.slice(1).join(' ');
      const resolved = await this.resolveAyahReference(reference);
      if (!resolved) return { text: this.withSource('Format tafsir: .quran tafsir <surat>:<ayat>.') };
      const ayah = await this.service.getAyahDetail(resolved.surah.number, resolved.ayah);
      return {
        text: limited(ayahLines({ ...ayah, surah: resolved.surah }, true)),
        ...(ayah.imageUrl ? { imageUrl: ayah.imageUrl } : {}),
      };
    }

    const reference = args.join(' ');
    const resolved = await this.resolveAyahReference(reference);
    if (!resolved) {
      return { text: this.withSource('Gunakan .quran <surat>:<ayat>, .quran <nama surat> <ayat>, atau .quran <surat> <awal>-<akhir>.') };
    }
    if (resolved.end !== undefined) {
      const result = await this.service.getSurahOrRange(
        resolved.surah.number,
        resolved.ayah,
        resolved.end
      );
      const items = result.items.slice(0, 10);
      const lines = [
        `📖 *${resolved.surah.nameLatin} ${resolved.ayah}-${resolved.end}*`,
        ...items.flatMap((ayah) => [
          `\n*${ayah.surahNumber}:${ayah.ayahNumber}*`,
          ayah.arab,
          cleanText(ayah.translation),
        ]),
      ];
      return { text: limited(lines, Math.max(0, result.items.length - items.length)) };
    }
    const ayah = await this.service.getAyahDetail(resolved.surah.number, resolved.ayah);
    const namedAyah = { ...ayah, surah: resolved.surah };
    return {
      text: limited(ayahLines(namedAyah)),
      ...(ayah.imageUrl ? { imageUrl: ayah.imageUrl } : {}),
    };
  }

  private async resolveAyahReference(
    input: string
  ): Promise<{ surah: QuranSurah; ayah: number; end?: number } | null> {
    const trimmed = input.trim();
    const colon = /^(.+?):(\d+)(?:-(\d+))?$/.exec(trimmed);
    if (colon) {
      const surah = await this.service.resolveSurah(colon[1]!);
      if (!surah) return null;
      return {
        surah,
        ayah: Number(colon[2]),
        ...(colon[3] ? { end: Number(colon[3]) } : {}),
      };
    }
    const tokens = trimmed.split(/\s+/);
    const range = /^(\d+)-(\d+)$/.exec(tokens.at(-1) || '');
    const singleAyah = /^\d+$/.test(tokens.at(-1) || '') && tokens.length > 1;
    if (!range && !singleAyah) return null;
    const surahInput = tokens.slice(0, -1).join(' ');
    const surah = await this.service.resolveSurah(surahInput);
    if (!surah) return null;
    return range
      ? { surah, ayah: Number(range[1]), end: Number(range[2]) }
      : { surah, ayah: Number(tokens.at(-1)) };
  }

  private async hadis(args: string[]): Promise<IslamCommandResult> {
    const command = args[0]?.toLowerCase();
    if (!command || command === 'random') {
      return { text: limited(formatHadisLines(await this.service.getRandomHadis())) };
    }
    if (command === 'arbain') {
      const next = args[1]?.toLowerCase();
      if (next === 'random') {
        return { text: limited(formatArbainLines(await this.service.getRandomArbain())) };
      }
      const number = next ? Number(next) : 0;
      if (number > 0) {
        return { text: limited(formatArbainLines(await this.service.getArbainDetail(number))) };
      }
      const items = await this.service.getArbainList();
      return {
        text: limited([
          '📚 *Daftar 42 Hadis Arbain Nawawi*',
          ...items.map((item) => `• ${text(item.no)}. ${text(item.judul)} — .arbain ${text(item.no)}`),
        ], Math.max(0, items.length - 30)),
      };
    }
    if (command === 'cari' || command === 'search') {
      const searchArgs = args.slice(1);
      const perawiIndex = searchArgs.findIndex((argument) => argument.toLowerCase() === 'perawi');
      const keyword = (perawiIndex >= 0 ? searchArgs.slice(0, perawiIndex) : searchArgs).join(' ').trim();
      const perawi = perawiIndex >= 0 ? searchArgs.slice(perawiIndex + 1).join(' ').trim() : undefined;
      if (!keyword) return { text: this.withSource('Gunakan .hadis cari <kata kunci>.') };
      if (perawiIndex >= 0 && !perawi) {
        return { text: this.withSource('Tambahkan nama perawi setelah kata perawi, contoh: .hadis cari sabar perawi Bukhari.') };
      }
      const result = await this.service.searchHadis(keyword, perawi);
      return {
        text: limited([
          `🔎 *Hasil hadis: ${keyword}${perawi ? ` (perawi: ${perawi})` : ''}*`,
          ...(result.items.length
            ? result.items.slice(0, 5).map((item) =>
              `• ID ${text(item.id)} — ${cleanText(text(item.text, ''))}`
            )
            : ['Tidak ada hadis yang cocok.']),
          'Detail: .hadis id <id>',
        ], Math.max(0, result.items.length - 5)),
      };
    }
    if (command === 'id') {
      if (!args[1]) return { text: this.withSource('Gunakan .hadis id <id>.') };
      return { text: limited(formatHadisLines(await this.service.getHadisById(args[1]))) };
    }
    if (command === 'perawi') {
      const result = await this.service.getHadisPerawi();
      const summary = record(result.summary);
      const data = record(result.rawi);
      const rawi = list(data.rawi).map(record);
      return {
        text: limited([
          '📚 *Data Perawi Hadis*',
          `Total perawi: ${text(summary.total)}`,
          `Pembaruan data: ${text(summary.last_update)}`,
          ...rawi.map((entry) => `• ID ${text(entry.id)} — ${text(entry.name)}${entry.grade ? ` (${text(entry.grade)})` : ''}`),
          'Sumber data perawi: API MyQuran',
        ], Math.max(0, Number(summary.total || 0) - rawi.length)),
      };
    }
    return { text: this.withSource('Gunakan .hadis random, .hadis cari <kata>, .hadis id <id>, .hadis perawi, atau .hadis arbain.') };
  }

  private async husna(args: string[]): Promise<IslamCommandResult> {
    const command = args[0]?.toLowerCase();
    if (!command) {
      return { text: this.withSource('Asmaul Husna: gunakan .husna <1-99>, .husna list, .husna random, atau .husna cari <kata>.') };
    }
    if (command === 'random') {
      return { text: this.formatHusna(await this.service.getRandomHusna()) };
    }
    if (command === 'cari' || command === 'search') {
      const keyword = args.slice(1).join(' ').trim().toLowerCase();
      if (!keyword) return { text: this.withSource('Gunakan .husna cari <kata>.') };
      const results = (await this.service.getAllHusna()).filter((entry) =>
        `${entry.latin} ${entry.indo}`.toLowerCase().includes(keyword)
      );
      return {
        text: limited([
          `✨ *Asmaul Husna cocok: ${keyword}*`,
          ...(results.length
            ? results.map((entry) => `${entry.id}. ${entry.arab} — *${entry.latin}*: ${entry.indo}`)
            : ['Tidak ada nama yang cocok.']),
        ], Math.max(0, results.length - 20)),
      };
    }
    if (command === 'list') {
      const entries = await this.service.getAllHusna();
      return {
        text: limited([
          '✨ *Daftar Asmaul Husna*',
          ...entries.map((entry) => `${entry.id}. ${entry.arab} — *${entry.latin}*: ${entry.indo}`),
        ], Math.max(0, entries.length - 20)),
      };
    }
    const number = Number(command);
    if (!Number.isSafeInteger(number)) {
      return { text: this.withSource('Gunakan .husna <1-99>, .husna list, .husna random, atau .husna cari <kata>.') };
    }
    return { text: this.formatHusna(await this.service.getHusnaDetail(number)) };
  }

  private formatHusna(entry: { id: number; arab: string; latin: string; indo: string }): string {
    return this.withSource(`✨ *Asmaul Husna ${entry.id}/99*\n${entry.arab}\n*${entry.latin}*\n${entry.indo}`);
  }

  private async hijriah(args: string[]): Promise<IslamCommandResult> {
    if (args.length === 0) {
      const calendar = await this.service.getKalenderToday();
      return { text: this.formatCalendar(calendar) };
    }
    if (args[0]?.toLowerCase() === 'masehi') {
      const date = args[1] || '';
      if (!parseDate(date, true)) {
        return { text: this.withSource('Gunakan .hijriah masehi <YYYY-MM-DD>, contoh: .hijriah masehi 1447-06-21.') };
      }
      return { text: this.formatCalendar(await this.service.convertHijriToMasehi(date)) };
    }
    const date = args[0]!;
    if (!parseDate(date)) {
      return { text: this.withSource('Format tanggal Masehi harus YYYY-MM-DD, contoh: .hijriah 2026-12-12.') };
    }
    return { text: this.formatCalendar(await this.service.convertMasehiToHijri(date)) };
  }

  private formatCalendar(calendar: CalendarResult): string {
    return this.withSource([
      '📅 *Kalender Masehi & Hijriah*',
      `• Masehi: ${formatCalendarDate(calendar.ce)}`,
      `• Hijriah: ${formatCalendarDate(calendar.hijr)}`,
      `• Metode: ${calendar.method}${calendar.adjustment ? ` (penyesuaian ${calendar.adjustment} hari)` : ''}`,
    ].join('\n'));
  }

  private async kiblat(args: string[]): Promise<IslamCommandResult> {
    const location = args.join(' ').trim();
    if (!location) return { text: this.withSource('Gunakan .kiblat <nama kota atau lat,lon>. Contoh: .kiblat Kudus.') };
    const result = await this.service.getQiblaDirection(location);
    return {
      text: this.withSource([
        '🧭 *Arah Kiblat*',
        `• Lokasi: ${result.displayName}`,
        `• Koordinat: ${result.latitude}, ${result.longitude}`,
        `• Arah dari utara sejati: ${result.direction.toFixed(2)}°`,
      ].join('\n')),
    };
  }

  private async health(): Promise<IslamCommandResult> {
    const result = await this.service.checkHealth();
    return { text: this.withSource(`✅ MyQuran API berfungsi: ${text(result.message, 'ok')}`) };
  }

  private withSource(value: string): string {
    return `${value}\n${SOURCE}`;
  }

  private help(): string {
    return [
      '🕌 *Fitur Islami & Ibadah*',
      '• Sholat: .sholat Kudus | .sholat kota Jakarta | .sholat kota list | .sholat info',
      '• Al-Quran: .quran 2:255 | .quran tafsir al-kahfi:10 | .quran random',
      '• Hadis: .hadis | .hadis cari sabar perawi Bukhari | .hadis id 2750',
      '• Arbain: .arbain | .arbain 1 | .arbain random',
      '• Asmaul Husna: .husna 1 | .husna random | .husna cari rahman',
      '• Kalender Hijriah: .hijriah | .hijriah 2026-12-12',
      '• Arah kiblat: .kiblat Kudus | .kiblat -6.8048,110.8405',
      'Shortcut tersedia: .sholat, .quran, .hadis, .arbain, .husna, .hijriah, .kiblat.',
      SOURCE,
    ].join('\n');
  }
}

export const islamViewModel = new IslamViewModel();
