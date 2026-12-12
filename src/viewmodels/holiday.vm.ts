import {
  holidayService,
  type DateCheckResult,
  type Holiday,
  type HolidayWithCountdown,
  type NationalObservance,
} from '../models/holiday.service.js';

export interface HolidayServiceContract {
  getHolidaysByYear(year: number): Promise<Holiday[]>;
  getHolidaysByMonth(year: number, month: number): Promise<Holiday[]>;
  checkDate(dateStr: string): Promise<DateCheckResult>;
  getUpcomingHolidays(referenceDate?: string, limit?: number): Promise<HolidayWithCountdown[]>;
  searchHolidays(keyword: string, baseYear?: number): Promise<Holiday[]>;
  getNationalObservances(year: number, month?: number): Promise<NationalObservance[]>;
}

const SOURCE = 'Sumber: SKB 3 Menteri (API Libur Indonesia)';
const MONTHS: Record<string, number> = {
  januari: 1, jan: 1,
  februari: 2, feb: 2,
  maret: 3, mar: 3,
  april: 4, apr: 4,
  mei: 5, may: 5,
  juni: 6, jun: 6,
  juli: 7, jul: 7,
  agustus: 8, agu: 8, aug: 8,
  september: 9, sep: 9,
  oktober: 10, okt: 10, oct: 10,
  november: 11, nov: 11,
  desember: 12, des: 12, dec: 12,
};

function getJakartaDate(now: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(now));
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function addDays(date: string, days: number): string {
  const result = new Date(`${date}T00:00:00Z`);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

function formatDate(date: string): string {
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`));
}

function parseMonth(value: string): number | null {
  const token = value.trim().toLocaleLowerCase('id-ID');
  if (/^\d{1,2}$/.test(token)) {
    const numeric = Number(token);
    return numeric >= 1 && numeric <= 12 ? numeric : null;
  }
  return MONTHS[token] || null;
}

function monthName(month: number): string {
  return new Intl.DateTimeFormat('id-ID', { month: 'long', timeZone: 'UTC' })
    .format(new Date(Date.UTC(2020, month - 1, 1)));
}

function holidayLabel(holiday: Holiday): string {
  return holiday.isJointLeave
    ? `🤝 *Cuti Bersama* — ${holiday.name}`
    : `🇮🇩 *Libur Nasional* — ${holiday.name}`;
}

function countdownLabel(daysUntil: number): string {
  if (daysUntil === 0) return 'Hari ini!';
  if (daysUntil === 1) return 'Besok (H-1)';
  return `H-${daysUntil}`;
}

function dateStatusLabel(result: DateCheckResult): string {
  switch (result.status) {
    case 'libur_nasional':
      return '🇮🇩 Libur Nasional';
    case 'cuti_bersama':
      return '🤝 Cuti Bersama';
    case 'akhir_pekan':
      return '🏖️ Akhir Pekan';
    default:
      return '💼 Hari Kerja';
  }
}

export class HolidayViewModel {
  constructor(
    private readonly service: HolidayServiceContract = holidayService,
    private readonly now: () => number = Date.now
  ) {}

  async execute(args: readonly string[]): Promise<string> {
    try {
      if (args.length === 0) return await this.handleUpcoming();
      const [first, ...rest] = args;
      const command = first!.toLocaleLowerCase('id-ID');
      if (command === 'help') return this.help();
      if (command === 'hariini') return await this.handleDate(getJakartaDate(this.now()));
      if (command === 'besok') return await this.handleDate(addDays(getJakartaDate(this.now()), 1));
      if (/^\d{4}-\d{2}-\d{2}$/.test(command)) return await this.handleDate(command);
      if (command === 'cari') {
        const keyword = rest.join(' ').trim();
        if (!keyword) return this.withSource('Gunakan .libur cari <kata kunci>, contoh: .libur cari idul fitri.');
        return await this.handleSearch(keyword);
      }
      if (command === 'peringatan') return await this.handleObservances(rest);
      if (/^\d{4}$/.test(command)) {
        if (rest.length > 0) return this.withSource('Gunakan .libur <tahun>, contoh: .libur 2026.');
        return await this.handleYear(Number(command));
      }
      return await this.handleMonthCommand(command, rest);
    } catch (error) {
      const message = error instanceof Error
        ? error.message
        : 'Terjadi kesalahan saat mengambil kalender hari libur.';
      return this.withSource(`❌ ${message}`);
    }
  }

  private async handleUpcoming(): Promise<string> {
    const today = getJakartaDate(this.now());
    const [upcoming, monthHolidays] = await Promise.all([
      this.service.getUpcomingHolidays(today, 6),
      this.service.getHolidaysByMonth(
        Number(today.slice(0, 4)),
        Number(today.slice(5, 7))
      ),
    ]);
    const lines = [
      `🗓️ *Hari Libur & Cuti Bersama Terdekat*`,
      ...(
        upcoming.length
          ? upcoming.map((holiday) =>
            `• *${countdownLabel(holiday.daysUntil)}* — ${formatDate(holiday.date)}\n  ${holidayLabel(holiday)}`
          )
          : ['Tidak ada jadwal libur mendatang yang tersedia.']
      ),
    ];
    const remainingThisMonth = monthHolidays.filter((holiday) => holiday.date >= today);
    if (remainingThisMonth.length > 0) {
      lines.push('', `*Sisa libur bulan ${monthName(Number(today.slice(5, 7)))}:*`);
      lines.push(...remainingThisMonth.map((holiday) =>
        `• ${formatDate(holiday.date)} — ${holidayLabel(holiday)}`
      ));
    }
    return this.withSource(lines.join('\n'));
  }

  private async handleYear(year: number): Promise<string> {
    const holidays = await this.service.getHolidaysByYear(year);
    const nationalCount = holidays.filter((holiday) => !holiday.isJointLeave).length;
    const jointLeaveCount = holidays.filter((holiday) => holiday.isJointLeave).length;
    return this.withSource([
      `🇮🇩 *Hari Libur Nasional & Cuti Bersama ${year}*`,
      `Total: ${holidays.length} hari — ${nationalCount} libur nasional, ${jointLeaveCount} cuti bersama.`,
      ...(holidays.length
        ? holidays.map((holiday) => `• ${formatDate(holiday.date)}\n  ${holidayLabel(holiday)}`)
        : ['Belum ada data hari libur untuk tahun ini.']),
    ].join('\n'));
  }

  private async handleMonthCommand(command: string, rest: string[]): Promise<string> {
    const month = parseMonth(command);
    if (!month) {
      return this.withSource(
        /^\d{1,2}$/.test(command)
          ? 'Bulan harus antara 1–12.'
          : `Perintah "${command}" tidak dikenal. Ketik .libur help untuk panduan.`
      );
    }
    if (rest.length > 1 || (rest.length === 1 && !/^\d{4}$/.test(rest[0]!))) {
      return this.withSource('Gunakan .libur <bulan> [tahun], contoh: .libur maret 2027.');
    }
    const year = rest[0] ? Number(rest[0]) : Number(getJakartaDate(this.now()).slice(0, 4));
    const holidays = await this.service.getHolidaysByMonth(year, month);
    return this.withSource([
      `🗓️ *Hari Libur ${monthName(month)} ${year}*`,
      ...(holidays.length
        ? holidays.map((holiday) => `• ${formatDate(holiday.date)}\n  ${holidayLabel(holiday)}`)
        : ['Tidak ada hari libur nasional atau cuti bersama pada bulan ini.']),
    ].join('\n'));
  }

  private async handleDate(date: string): Promise<string> {
    const result = await this.service.checkDate(date);
    const lines = [
      `📅 *${formatDate(result.date)}*`,
      `Status: *${dateStatusLabel(result)}*`,
      ...(result.holidays.map((holiday) => `• ${holidayLabel(holiday)}`)),
    ];
    if (result.isWeekend && result.holidays.length > 0) lines.push('Tanggal ini juga bertepatan dengan akhir pekan.');
    if (result.holidays.length === 0 && !result.isWeekend) {
      lines.push('Tidak ada libur nasional atau cuti bersama pada tanggal ini.');
    }
    return this.withSource(lines.join('\n'));
  }

  private async handleSearch(keyword: string): Promise<string> {
    const holidays = await this.service.searchHolidays(keyword);
    return this.withSource([
      `🔎 *Hasil pencarian libur: ${keyword}*`,
      ...(holidays.length
        ? holidays.slice(0, 12).map((holiday) =>
          `• ${formatDate(holiday.date)} — ${holidayLabel(holiday)}`
        )
        : ['Tidak ditemukan hari libur yang cocok.']),
      ...(holidays.length > 12 ? [`… dan ${holidays.length - 12} hasil lainnya.`] : []),
    ].join('\n'));
  }

  private async handleObservances(args: string[]): Promise<string> {
    if (args.length > 1) {
      return this.withSource('Gunakan .libur peringatan [bulan].');
    }
    const today = getJakartaDate(this.now());
    const month = args[0] ? parseMonth(args[0]) : Number(today.slice(5, 7));
    if (!month) return this.withSource('Bulan peringatan harus berada pada rentang 1–12 atau nama bulan yang dikenal.');
    const year = Number(today.slice(0, 4));
    const observances = await this.service.getNationalObservances(year, month);
    return this.withSource([
      `📌 *Hari Peringatan Nasional — ${monthName(month)} ${year}*`,
      ...(observances.length
        ? observances.map((item) =>
          `• ${formatDate(item.date)} — *${item.name}*${item.category ? ` (${item.category})` : ''}`
        )
        : ['Tidak ada data peringatan nasional untuk bulan ini.']),
    ].join('\n'));
  }

  private withSource(message: string): string {
    return `${message}\n${SOURCE}`;
  }

  private help(): string {
    return [
      '🗓️ *Panduan Hari Libur Indonesia*',
      '• Terdekat: .libur',
      '• Tahun: .libur 2026',
      '• Bulan: .libur desember atau .libur maret 2027',
      '• Cek tanggal: .libur 2026-12-25 | .libur hariini | .libur besok',
      '• Cari hari libur: .libur cari idul fitri',
      '• Hari peringatan non-libur: .libur peringatan [bulan]',
      SOURCE,
    ].join('\n');
  }
}

export const holidayViewModel = new HolidayViewModel();
