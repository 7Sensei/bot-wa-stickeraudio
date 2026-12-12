const PRIMARY_API_URL = 'https://app.opica.id/api-libur/api';
const FALLBACK_API_URL = 'https://devs.web.id/api/libur';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export type HolidayType = 'libur_nasional' | 'cuti_bersama';
export type HolidayStatus = HolidayType | 'akhir_pekan' | 'hari_kerja';

export interface Holiday {
  date: string;
  name: string;
  type: HolidayType;
  isJointLeave: boolean;
}

export interface HolidayWithCountdown extends Holiday {
  daysUntil: number;
}

export interface DateCheckResult {
  date: string;
  dayName: string;
  status: HolidayStatus;
  holidays: Holiday[];
  isWeekend: boolean;
}

export interface NationalObservance {
  date: string;
  name: string;
  category: string;
}

export interface HolidayServiceOptions {
  fetcher?: typeof fetch;
  now?: () => number;
}

interface CachedValue {
  value: unknown;
  expiresAt: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringValue(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

function arrayFromPayload(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  if (isRecord(payload) && Array.isArray(payload.data)) return payload.data;
  throw new HolidayServiceError(
    'invalid-response',
    'Format data hari libur dari API tidak dikenali.'
  );
}

function normalizeDate(value: unknown): string | null {
  const input = stringValue(value).trim();
  let year: number;
  let month: number;
  let day: number;
  const yearFirst = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(input);
  const dayFirst = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(input);
  if (yearFirst) {
    year = Number(yearFirst[1]);
    month = Number(yearFirst[2]);
    day = Number(yearFirst[3]);
  } else if (dayFirst) {
    day = Number(dayFirst[1]);
    month = Number(dayFirst[2]);
    year = Number(dayFirst[3]);
  } else {
    return null;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year.toString().padStart(4, '0')}-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}`;
}

function normalizeHoliday(item: unknown, fallbackSource: boolean): Holiday | null {
  if (!isRecord(item)) return null;
  const date = normalizeDate(item.holiday_date ?? item.tanggal ?? item.date);
  const name = stringValue(
    item.description ?? item.keterangan ?? item.nama ?? item.name
  ).trim();
  if (!date || !name) return null;

  const rawType = stringValue(
    item.holiday_type ?? item.jenis ?? item.type
  ).toLocaleLowerCase('id-ID');
  const isJointLeave = /cuti|joint/.test(rawType) || /cuti bersama/i.test(name);
  if (!fallbackSource && rawType !== 'cuti_bersama' && rawType !== 'libur_nasional') {
    return null;
  }
  return {
    date,
    name,
    type: isJointLeave ? 'cuti_bersama' : 'libur_nasional',
    isJointLeave,
  };
}

function sortHolidays(holidays: Holiday[]): Holiday[] {
  return holidays.sort((a, b) =>
    a.date.localeCompare(b.date) ||
    a.type.localeCompare(b.type) ||
    a.name.localeCompare(b.name, 'id-ID')
  );
}

function jakartaDate(now: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(now));
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function dayDifference(fromDate: string, toDate: string): number {
  const from = Date.parse(`${fromDate}T00:00:00Z`);
  const to = Date.parse(`${toDate}T00:00:00Z`);
  return Math.round((to - from) / 86_400_000);
}

export class HolidayServiceError extends Error {
  constructor(
    readonly code:
      | 'bad-request'
      | 'not-found'
      | 'server-error'
      | 'network-error'
      | 'invalid-response'
      | 'invalid-date'
      | 'source-unavailable',
    message: string,
    options?: ErrorOptions
  ) {
    super(message, options);
    this.name = 'HolidayServiceError';
  }
}

export class HolidayService {
  private readonly fetcher: typeof fetch;
  private readonly now: () => number;
  private readonly cache = new Map<string, CachedValue>();

  constructor({ fetcher = fetch, now = Date.now }: HolidayServiceOptions = {}) {
    this.fetcher = fetcher;
    this.now = now;
  }

  async getHolidaysByYear(year: number): Promise<Holiday[]> {
    this.validateYear(year);
    return this.cached(`holidays:year:${year}`, async () => {
      let primaryError: unknown;
      try {
        const payload = await this.requestJson(
          `${PRIMARY_API_URL}?year=${year}`,
          `sumber utama tahun ${year}`
        );
        const entries = arrayFromPayload(payload)
          .map((item) => normalizeHoliday(item, false))
          .filter((holiday): holiday is Holiday => holiday !== null);
        if (entries.length === 0 && arrayFromPayload(payload).length > 0) {
          throw new HolidayServiceError(
            'invalid-response',
            `Data hari libur tahun ${year} dari sumber utama tidak valid.`
          );
        }
        return sortHolidays(entries);
      } catch (error) {
        primaryError = error;
      }

      try {
        const payload = await this.requestJson(
          `${FALLBACK_API_URL}/${year}.json`,
          `sumber cadangan tahun ${year}`
        );
        const entries = arrayFromPayload(payload)
          .map((item) => normalizeHoliday(item, true))
          .filter((holiday): holiday is Holiday => holiday !== null);
        if (entries.length === 0 && arrayFromPayload(payload).length > 0) {
          throw new HolidayServiceError(
            'invalid-response',
            `Data hari libur tahun ${year} dari sumber cadangan tidak valid.`
          );
        }
        return sortHolidays(entries);
      } catch (fallbackError) {
        throw new HolidayServiceError(
          'source-unavailable',
          `Gagal memuat data hari libur tahun ${year} dari API utama maupun sumber cadangan. ${this.errorMessage(primaryError)} ${this.errorMessage(fallbackError)}`,
          { cause: fallbackError }
        );
      }
    });
  }

  async getHolidaysByMonth(year: number, month: number): Promise<Holiday[]> {
    this.validateYear(year);
    this.validateMonth(month);
    return (await this.getHolidaysByYear(year))
      .filter((holiday) => Number(holiday.date.slice(5, 7)) === month);
  }

  async checkDate(dateStr: string): Promise<DateCheckResult> {
    const date = this.validateDate(dateStr);
    const [yearText, monthText, dayText] = date.split('-');
    const year = Number(yearText);
    const weekday = new Intl.DateTimeFormat('id-ID', {
      weekday: 'long',
      timeZone: 'UTC',
    }).format(new Date(`${date}T00:00:00Z`));
    const holidays = (await this.getHolidaysByYear(year))
      .filter((holiday) => holiday.date === date);
    const dayOfWeek = new Date(Date.UTC(year, Number(monthText) - 1, Number(dayText))).getUTCDay();
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
    const status = holidays[0]?.type || (isWeekend ? 'akhir_pekan' : 'hari_kerja');
    return { date, dayName: weekday, status, holidays, isWeekend };
  }

  async getUpcomingHolidays(
    referenceDate?: string,
    limit = 6
  ): Promise<HolidayWithCountdown[]> {
    if (!Number.isSafeInteger(limit) || limit < 0 || limit > 100) {
      throw new HolidayServiceError('bad-request', 'Batas jumlah hari libur harus antara 0 dan 100.');
    }
    const reference = this.validateDate(referenceDate || jakartaDate(this.now()));
    if (limit === 0) return [];
    const year = Number(reference.slice(0, 4));
    const currentYear = (await this.getHolidaysByYear(year))
      .filter((holiday) => holiday.date >= reference);
    let candidates = currentYear;
    if (currentYear.length < limit && year < 9999) {
      candidates = [
        ...currentYear,
        ...(await this.getHolidaysByYear(year + 1)),
      ];
    }
    return candidates.slice(0, limit).map((holiday) => ({
      ...holiday,
      daysUntil: dayDifference(reference, holiday.date),
    }));
  }

  async searchHolidays(keyword: string, baseYear?: number): Promise<Holiday[]> {
    const query = keyword.trim();
    if (!query) throw new HolidayServiceError('bad-request', 'Masukkan kata kunci nama hari libur.');
    const year = baseYear ?? Number(jakartaDate(this.now()).slice(0, 4));
    this.validateYear(year);
    const [thisYear, nextYear] = await Promise.all([
      this.getHolidaysByYear(year),
      year < 9999 ? this.getHolidaysByYear(year + 1) : Promise.resolve([]),
    ]);
    const normalized = query.toLocaleLowerCase('id-ID');
    return sortHolidays([...thisYear, ...nextYear]
      .filter((holiday) => holiday.name.toLocaleLowerCase('id-ID').includes(normalized)));
  }

  async getNationalObservances(year: number, month?: number): Promise<NationalObservance[]> {
    this.validateYear(year);
    if (month !== undefined) this.validateMonth(month);
    const key = `observances:${year}:${month ?? 'all'}`;
    return this.cached(key, async () => {
      const url = new URL(`${PRIMARY_API_URL}/hari-nasional`);
      url.searchParams.set('year', String(year));
      if (month !== undefined) url.searchParams.set('month', String(month));
      const payload = await this.requestJson(url.toString(), 'daftar hari peringatan nasional');
      return arrayFromPayload(payload)
        .map((item): NationalObservance | null => {
          if (!isRecord(item)) return null;
          const date = normalizeDate(item.date ?? item.tanggal);
          const name = stringValue(item.name ?? item.nama ?? item.description).trim();
          const category = stringValue(item.category ?? item.kategori).trim();
          return date && name && category ? { date, name, category } : null;
        })
        .filter((observance): observance is NationalObservance => observance !== null)
        .sort((a, b) => a.date.localeCompare(b.date));
    });
  }

  private async requestJson(url: string, sourceName: string): Promise<unknown> {
    let response: Response;
    try {
      response = await this.fetcher(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      throw new HolidayServiceError(
        'network-error',
        `Tidak dapat menghubungi ${sourceName}. Periksa koneksi lalu coba lagi.`,
        { cause: error }
      );
    }
    if (!response.ok) {
      if (response.status === 400) {
        throw new HolidayServiceError('bad-request', `Parameter permintaan ke ${sourceName} tidak valid (HTTP 400).`);
      }
      if (response.status === 404) {
        throw new HolidayServiceError('not-found', `Data tidak ditemukan di ${sourceName} (HTTP 404).`);
      }
      if (response.status >= 500) {
        throw new HolidayServiceError('server-error', `Server ${sourceName} sedang bermasalah (HTTP ${response.status}).`);
      }
      throw new HolidayServiceError('server-error', `${sourceName} merespons HTTP ${response.status}.`);
    }
    try {
      return await response.json() as unknown;
    } catch (error) {
      throw new HolidayServiceError(
        'invalid-response',
        `Respons JSON dari ${sourceName} tidak dapat dibaca.`,
        { cause: error }
      );
    }
  }

  private validateYear(year: number): void {
    if (!Number.isInteger(year) || year < 1900 || year > 9999) {
      throw new HolidayServiceError('bad-request', 'Tahun harus berupa angka antara 1900 dan 9999.');
    }
  }

  private validateMonth(month: number): void {
    if (!Number.isInteger(month) || month < 1 || month > 12) {
      throw new HolidayServiceError('bad-request', 'Bulan harus berada pada rentang 1–12.');
    }
  }

  private validateDate(dateStr: string): string {
    const normalized = normalizeDate(dateStr);
    if (!normalized || normalized !== dateStr) {
      throw new HolidayServiceError('invalid-date', 'Tanggal harus berformat YYYY-MM-DD yang valid.');
    }
    return normalized;
  }

  private async cached<T>(key: string, load: () => Promise<T>): Promise<T> {
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > this.now()) return cached.value as T;
    if (cached) this.cache.delete(key);
    const value = await load();
    this.cache.set(key, { value, expiresAt: this.now() + CACHE_TTL_MS });
    return value;
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : 'Sumber mengalami kesalahan yang tidak diketahui.';
  }
}

export const holidayService = new HolidayService();
