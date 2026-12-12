const API_BASE_URL = 'https://refnusa.dev/v1';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 10_000;

const RUPIAH_FORMATTER = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  maximumFractionDigits: 0,
});

export interface WageRecord {
  year: number;
  provinceCode: string;
  provinceName: string;
  amountIdr: number;
  sourceInstrument: string;
  effectiveDate: string;
  sourceUrl?: string;
}

export interface RegencyWageRecord extends WageRecord {
  regencyCode: string;
  regencyName: string;
}

export interface WageHistoryPoint extends WageRecord {
  previousYear: number | null;
  previousAmountIdr: number | null;
  increaseIdr: number | null;
  increasePercent: number | null;
}

export interface ProvinceUmpDetail extends WageRecord {
  previousYear: number | null;
  previousAmountIdr: number | null;
  increaseIdr: number | null;
  increasePercent: number | null;
}

export interface RegencyUmkResult {
  regencyCode: string;
  regencyName: string;
  provinceCode: string;
  provinceName: string;
  umk: RegencyWageRecord | null;
  history: WageHistoryPoint[];
  fallbackUmp?: ProvinceUmpDetail;
}

export interface WageServiceOptions {
  fetcher?: typeof fetch;
  now?: () => number;
}

interface Region {
  code: string;
  name: string;
  level: string;
  parentCode?: string;
}

interface CacheEntry {
  value: unknown;
  expiresAt: number;
}

const PROVINCE_ALIASES: Record<string, string> = {
  aceh: 'aceh',
  sumut: 'sumatera utara',
  sumbar: 'sumatera barat',
  riau: 'riau',
  jambi: 'jambi',
  sumsel: 'sumatera selatan',
  sumselt: 'sumatera selatan',
  bengkulu: 'bengkulu',
  lampung: 'lampung',
  babel: 'kepulauan bangka belitung',
  kepbabel: 'kepulauan bangka belitung',
  kepri: 'kepulauan riau',
  dki: 'jakarta',
  jakarta: 'jakarta',
  jabar: 'jawa barat',
  jateng: 'jawa tengah',
  jatim: 'jawa timur',
  diy: 'yogyakarta',
  jogja: 'yogyakarta',
  banten: 'banten',
  bali: 'bali',
  ntb: 'nusa tenggara barat',
  ntt: 'nusa tenggara timur',
  kalbar: 'kalimantan barat',
  kalteng: 'kalimantan tengah',
  kalsel: 'kalimantan selatan',
  kaltim: 'kalimantan timur',
  kaltara: 'kalimantan utara',
  sulut: 'sulawesi utara',
  sulteng: 'sulawesi tengah',
  sulsel: 'sulawesi selatan',
  sultra: 'sulawesi tenggara',
  sulbar: 'sulawesi barat',
  gorontalo: 'gorontalo',
  maluku: 'maluku',
  malut: 'maluku utara',
  papua: 'papua',
  pabar: 'papua barat',
  papbar: 'papua barat',
  papsel: 'papua selatan',
  paput: 'papua tengah',
  papeg: 'papua pegunungan',
  papbaratdaya: 'papua barat daya',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringValue(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

function numberValue(value: unknown): number | null {
  const parsed = Number(value);
  return value !== undefined && value !== null && Number.isFinite(parsed) ? parsed : null;
}

function normalizeArea(value: string): string {
  return value.toLocaleLowerCase('id-ID')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\bdaerah khusus ibukota\b/g, ' ')
    .replace(/\bdaerah istimewa\b/g, ' ')
    .replace(/\bprovinsi\b|\bprov\.\b|\bprov\b/g, ' ')
    .replace(/\bkabupaten administrasi\b|\bkota administrasi\b/g, ' ')
    .replace(/\bkabupaten\b|\bkab\.\b|\bkab\b|\bkota\b/g, ' ')
    .replace(/^di\s+(?=yogyakarta\b)/, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function aliasProvince(value: string): string {
  const normalized = normalizeArea(value).replace(/\s+/g, '');
  return PROVINCE_ALIASES[normalized] || normalizeArea(value);
}

function regionMatches(query: string, name: string): boolean {
  const normalizedQuery = normalizeArea(query);
  const normalizedName = normalizeArea(name);
  return Boolean(normalizedQuery && normalizedName) &&
    (normalizedQuery === normalizedName ||
      (normalizedQuery.length >= 4 && normalizedName.includes(normalizedQuery)));
}

function parseRegion(value: unknown): Region | null {
  if (!isRecord(value)) return null;
  const code = stringValue(value.code);
  const name = stringValue(value.name);
  const level = stringValue(value.level);
  const parentCode = stringValue(value.parent_code);
  return code && name && level
    ? { code, name, level, ...(parentCode ? { parentCode } : {}) }
    : null;
}

function parseWageRecord(
  value: unknown,
  fallbackYear: number,
  kind: 'ump' | 'umk',
  fallbackProvinceName = ''
): WageRecord | RegencyWageRecord | null {
  if (!isRecord(value)) return null;
  const year = numberValue(value.year) ?? fallbackYear;
  const amountIdr = numberValue(value.amount_idr);
  const sourceInstrument = stringValue(value.source_instrument);
  const effectiveDate = stringValue(value.effective_date);
  if (
    !Number.isInteger(year) ||
    year < 1997 ||
    year > 2100 ||
    amountIdr === null ||
    !sourceInstrument ||
    !effectiveDate
  ) return null;
  const sourceUrl = stringValue(value.source_url);
  if (kind === 'ump') {
    const provinceCode = stringValue(value.province_code);
    const provinceName = stringValue(value.province_name);
    if (!/^\d{2}$/.test(provinceCode) || !provinceName) return null;
    return {
      year,
      provinceCode,
      provinceName,
      amountIdr,
      sourceInstrument,
      effectiveDate,
      ...(sourceUrl ? { sourceUrl } : {}),
    };
  }
  const regencyCode = stringValue(value.regency_code);
  const regencyName = stringValue(value.regency_name);
  const provinceCode = stringValue(value.province_code);
  const provinceName = stringValue(value.province_name) || fallbackProvinceName;
  if (!/^\d{2}\.\d{2}$/.test(regencyCode) || !regencyName || !/^\d{2}$/.test(provinceCode)) return null;
  return {
    year,
    regencyCode,
    regencyName,
    provinceCode,
    provinceName,
    amountIdr,
    sourceInstrument,
    effectiveDate,
    ...(sourceUrl ? { sourceUrl } : {}),
  };
}

function historyChanges(records: WageRecord[]): WageHistoryPoint[] {
  const sorted = [...records].sort((a, b) => a.year - b.year);
  return sorted.map((record, index) => {
    const previous = sorted[index - 1];
    const increaseIdr = previous ? record.amountIdr - previous.amountIdr : null;
    return {
      ...record,
      previousYear: previous?.year ?? null,
      previousAmountIdr: previous?.amountIdr ?? null,
      increaseIdr,
      increasePercent: previous && previous.amountIdr !== 0
        ? ((record.amountIdr - previous.amountIdr) / previous.amountIdr) * 100
        : null,
    };
  });
}

async function forEachLimit<T, R>(
  values: readonly T[],
  limit: number,
  callback: (value: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(values.length);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(limit, values.length) }, async () => {
    while (true) {
      const index = nextIndex++;
      if (index >= values.length) return;
      results[index] = await callback(values[index]!);
    }
  });
  await Promise.all(workers);
  return results;
}

export class WageServiceError extends Error {
  constructor(
    readonly code:
      | 'bad-request'
      | 'not-found'
      | 'rate-limited'
      | 'server-error'
      | 'network-error'
      | 'invalid-response'
      | 'region-not-found'
      | 'source-unavailable',
    message: string,
    options?: ErrorOptions
  ) {
    super(message, options);
    this.name = 'WageServiceError';
  }
}

export class WageService {
  private readonly fetcher: typeof fetch;
  private readonly now: () => number;
  private readonly cache = new Map<string, CacheEntry>();
  private readonly pending = new Map<string, Promise<unknown>>();

  constructor({ fetcher = fetch, now = Date.now }: WageServiceOptions = {}) {
    this.fetcher = fetcher;
    this.now = now;
  }

  formatRupiah(amountIdr: number): string {
    return RUPIAH_FORMATTER.format(amountIdr);
  }

  async getAllUmp(year?: number): Promise<WageRecord[]> {
    this.validateYear(year);
    const url = new URL(`${API_BASE_URL}/wages/ump`);
    if (year !== undefined) url.searchParams.set('year', String(year));
    const payload = await this.getJson(url.toString());
    const responseYear = isRecord(payload) ? numberValue(payload.year) : null;
    const targetYear = year ?? responseYear;
    if (targetYear === undefined || targetYear === null) {
      throw new WageServiceError('invalid-response', 'Respons UMP Refnusa tidak menyertakan tahun data.');
    }
    const umpEntries = this.wageArray(payload, 'ump');
    const parsedRecords = umpEntries
      .map((item) => parseWageRecord(item, targetYear, 'ump'));
    if (parsedRecords.some((record) => record === null)) {
      throw new WageServiceError('invalid-response', 'Satu atau lebih data UMP Refnusa tidak memiliki format yang valid.');
    }
    const records = parsedRecords
      .filter((record): record is WageRecord => record !== null)
      .sort((a, b) => b.amountIdr - a.amountIdr);
    if (records.length === 0) {
      throw new WageServiceError(
        'not-found',
        `Data UMP${year ? ` tahun ${year}` : ''} belum tersedia.`
      );
    }
    return records;
  }

  async getProvinceUmpDetail(provinceQuery: string, year?: number): Promise<ProvinceUmpDetail> {
    this.validateYear(year);
    const province = await this.resolveProvince(provinceQuery);
    const url = new URL(`${API_BASE_URL}/wages/ump`);
    if (year !== undefined) url.searchParams.set('year', String(year));
    url.searchParams.set('province_code', province.code);
    const payload = await this.getJson(url.toString());
    const responseYear = isRecord(payload) ? numberValue(payload.year) : null;
    const targetYear = year ?? responseYear;
    if (targetYear === undefined || targetYear === null) {
      throw new WageServiceError('invalid-response', 'Respons UMP Refnusa tidak menyertakan tahun data.');
    }
    const umpEntries = this.wageArray(payload, 'ump');
    const parsedEntries = umpEntries.map((item) => parseWageRecord(item, targetYear, 'ump'));
    if (parsedEntries.some((record) => record === null)) {
      throw new WageServiceError('invalid-response', 'Data UMP Refnusa tidak memiliki format yang valid.');
    }
    const current = parsedEntries.find((record): record is WageRecord => record !== null);
    if (!current) {
      throw new WageServiceError(
        'not-found',
        `Data UMP ${province.name}${year ? ` tahun ${year}` : ''} belum tersedia.`
      );
    }
    let history: WageRecord[] = [];
    try {
      history = await this.getProvinceHistoryRecords(province.code);
    } catch (error) {
      if (!(error instanceof WageServiceError) || error.code !== 'not-found') throw error;
    }
    const previous = history
      .filter((record) => record.year < current.year)
      .sort((a, b) => b.year - a.year)[0];
    const increaseIdr = previous ? current.amountIdr - previous.amountIdr : null;
    return {
      ...current,
      provinceName: current.provinceName || province.name,
      previousYear: previous?.year ?? null,
      previousAmountIdr: previous?.amountIdr ?? null,
      increaseIdr,
      increasePercent: previous && previous.amountIdr !== 0
        ? ((current.amountIdr - previous.amountIdr) / previous.amountIdr) * 100
        : null,
    };
  }

  async getProvinceUmpHistory(provinceQuery: string, limit = 10): Promise<WageHistoryPoint[]> {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
      throw new WageServiceError('bad-request', 'Batas riwayat harus antara 1 dan 100 tahun.');
    }
    const province = await this.resolveProvince(provinceQuery);
    const records = await this.getProvinceHistoryRecords(province.code);
    return historyChanges(records).slice(-limit).reverse();
  }

  async getRegencyUmk(regencyQuery: string, year?: number): Promise<RegencyUmkResult> {
    this.validateYear(year);
    const regency = await this.resolveRegency(regencyQuery);
    const provinceCode = regency.parentCode || regency.code.split('.')[0]!;
    const province = await this.getProvinceByCode(provinceCode);
    const url = new URL(`${API_BASE_URL}/wages/umk`);
    if (year !== undefined) url.searchParams.set('year', String(year));
    url.searchParams.set('regency_code', regency.code);

    let records: RegencyWageRecord[] = [];
    try {
      const payload = await this.getJson(url.toString());
      const responseYear = isRecord(payload) ? numberValue(payload.year) : null;
      const targetYear = year ?? responseYear;
      if (targetYear === undefined || targetYear === null) {
        throw new WageServiceError('invalid-response', 'Respons UMK Refnusa tidak menyertakan tahun data.');
      }
      const umkEntries = this.wageArray(payload, 'umk');
      const parsedUmk = umkEntries
        .map((item) => parseWageRecord(item, targetYear, 'umk', province.name))
        .filter((record): record is RegencyWageRecord => record !== null);
      if (parsedUmk.length !== umkEntries.length) {
        throw new WageServiceError('invalid-response', 'Satu atau lebih data UMK Refnusa tidak memiliki format yang valid.');
      }
      records = parsedUmk;
    } catch (error) {
      if (!(error instanceof WageServiceError) || error.code !== 'not-found') throw error;
    }
    const current = records.find((record) => year === undefined || record.year === year);
    if (!current) {
      const fallbackUmp = await this.getProvinceUmpDetail(province.code, year);
      return {
        regencyCode: regency.code,
        regencyName: regency.name,
        provinceCode,
        provinceName: province.name,
        umk: null,
        history: [],
        fallbackUmp,
      };
    }

    let historyRecords: WageRecord[] = [];
    try {
      const payload = await this.getJson(
        `${API_BASE_URL}/wages/umk/history?regency_code=${encodeURIComponent(regency.code)}`
      );
      const historyEntries = this.historyArray(payload, 'history');
      const parsedHistory = historyEntries
        .map((item) => parseWageRecord(item, current.year, 'umk', province.name))
        .filter((record): record is RegencyWageRecord => record !== null);
      if (parsedHistory.length !== historyEntries.length) {
        throw new WageServiceError('invalid-response', 'Satu atau lebih riwayat UMK Refnusa tidak memiliki format yang valid.');
      }
      historyRecords = parsedHistory;
    } catch (error) {
      if (!(error instanceof WageServiceError) || error.code !== 'not-found') throw error;
    }
    return {
      regencyCode: regency.code,
      regencyName: current.regencyName || regency.name,
      provinceCode,
      provinceName: current.provinceName || province.name,
      umk: current,
      history: historyChanges(historyRecords),
    };
  }

  private async resolveProvince(query: string): Promise<Region> {
    const normalized = aliasProvince(query);
    if (!normalized) {
      throw new WageServiceError('bad-request', 'Masukkan nama atau singkatan provinsi.');
    }
    const cacheKey = `resolve:province:${normalized}`;
    return this.cached(cacheKey, async () => {
      const provinces = await this.getProvinceRegions();
      const directCode = /^\d{2}$/.test(query.trim())
        ? provinces.find((province) => province.code === query.trim())
        : undefined;
      const province = directCode || provinces.find((item) =>
        normalizeArea(item.name) === normalized || regionMatches(normalized, item.name)
      );
      if (!province) {
        throw new WageServiceError('region-not-found', `Provinsi "${query}" tidak ditemukan.`);
      }
      return province;
    });
  }

  private async resolveRegency(query: string): Promise<Region> {
    const parts = query.split(',').map((part) => part.trim()).filter(Boolean);
    const areaQuery = parts[0] || query.trim();
    const provinceHint = parts.length > 1 ? parts.slice(1).join(' ') : '';
    const normalized = normalizeArea(areaQuery);
    if (!normalized) {
      throw new WageServiceError('bad-request', 'Masukkan nama kabupaten atau kota.');
    }
    const province = provinceHint ? await this.resolveProvince(provinceHint) : undefined;
    const cacheKey = `resolve:regency:${normalized}:${province?.code || ''}`;
    return this.cached(cacheKey, async () => {
      const provinces = province ? [province] : await this.getProvinceRegions();
      const regenciesByProvince = await forEachLimit(provinces, 8, async (item) =>
        this.getChildRegions(item.code)
      );
      const regencies = regenciesByProvince.flat()
        .filter((region) => region.level === 'kabupaten');
      const candidates = regencies.filter((region) => normalizeArea(region.name) === normalized);
      const preferredType = /\bkota\b/i.test(areaQuery)
        ? 'kota'
        : /\bkabupaten\b|\bkab\./i.test(areaQuery)
          ? 'kabupaten'
          : '';
      const selected = (preferredType
        ? candidates.find((candidate) =>
          preferredType === 'kota'
            ? /\bkota\b/i.test(candidate.name)
            : /\bkabupaten\b/i.test(candidate.name)
        )
        : undefined) ||
        candidates[0] ||
        regencies.find((region) => regionMatches(areaQuery, region.name));
      if (!selected) {
        throw new WageServiceError('region-not-found', `Kabupaten/kota "${areaQuery}" tidak ditemukan.`);
      }
      return selected;
    });
  }

  private async getProvinceRegions(): Promise<Region[]> {
    return this.cached('regions:provinces', async () => {
      const payload = await this.getJson(`${API_BASE_URL}/wilayah`);
      const regions = this.regionArray(payload);
      if (regions.some((region) => region.level !== 'provinsi')) {
        throw new WageServiceError('invalid-response', 'Daftar provinsi Refnusa memuat level wilayah yang tidak sesuai.');
      }
      return regions
        .filter((region) => region.level === 'provinsi');
    });
  }

  private async getChildRegions(parentCode: string): Promise<Region[]> {
    return this.cached(`regions:children:${parentCode}`, async () => {
      const url = new URL(`${API_BASE_URL}/wilayah`);
      url.searchParams.set('parent_code', parentCode);
      const payload = await this.getJson(url.toString());
      return this.regionArray(payload);
    });
  }

  private async getProvinceByCode(code: string): Promise<Region> {
    const province = (await this.getProvinceRegions()).find((item) => item.code === code);
    if (!province) {
      throw new WageServiceError('region-not-found', `Data provinsi induk kode ${code} tidak ditemukan.`);
    }
    return province;
  }

  private async getProvinceHistoryRecords(code: string): Promise<WageRecord[]> {
    const payload = await this.getJson(
      `${API_BASE_URL}/wages/ump/history?province_code=${encodeURIComponent(code)}`
    );
    const entries = this.historyArray(payload, 'history');
    const records = entries
      .map((item) => parseWageRecord(item, 0, 'ump'))
      .filter((record): record is WageRecord => record !== null)
      .sort((a, b) => a.year - b.year);
    if (records.length !== entries.length) {
      throw new WageServiceError('invalid-response', 'Satu atau lebih riwayat UMP Refnusa tidak memiliki format yang valid.');
    }
    return records;
  }

  private regionArray(payload: unknown): Region[] {
    if (!isRecord(payload) || !Array.isArray(payload.items)) {
      throw new WageServiceError('invalid-response', 'Format daftar wilayah Refnusa tidak dikenali.');
    }
    const regions = payload.items
      .map(parseRegion)
      .filter((region): region is Region => region !== null);
    if (regions.length !== payload.items.length) {
      throw new WageServiceError('invalid-response', 'Satu atau lebih wilayah Refnusa tidak memiliki format yang valid.');
    }
    return regions;
  }

  private wageArray(payload: unknown, key: 'ump' | 'umk'): unknown[] {
    if (!isRecord(payload) || !Array.isArray(payload[key])) {
      throw new WageServiceError('invalid-response', `Format data ${key.toUpperCase()} Refnusa tidak dikenali.`);
    }
    return payload[key];
  }

  private historyArray(payload: unknown, key: 'history'): unknown[] {
    if (!isRecord(payload) || !Array.isArray(payload[key])) {
      throw new WageServiceError('invalid-response', 'Format riwayat upah Refnusa tidak dikenali.');
    }
    return payload[key];
  }

  private validateYear(year?: number): void {
    if (year !== undefined && (!Number.isInteger(year) || year < 1997 || year > 2100)) {
      throw new WageServiceError('bad-request', 'Tahun harus berupa angka antara 1997 dan 2100.');
    }
  }

  private async getJson(url: string): Promise<unknown> {
    return this.cached(`request:${url}`, async () => {
      let response: Response;
      try {
        response = await this.fetcher(url, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
      } catch (error) {
        throw new WageServiceError(
          'network-error',
          'Tidak dapat menghubungi Refnusa API. Periksa koneksi lalu coba lagi.',
          { cause: error }
        );
      }
      if (!response.ok) throw this.httpError(response);
      try {
        return await response.json() as unknown;
      } catch (error) {
        throw new WageServiceError(
          'invalid-response',
          'Respons JSON dari Refnusa API tidak dapat dibaca.',
          { cause: error }
        );
      }
    });
  }

  private httpError(response: Response): WageServiceError {
    if (response.status === 400) {
      return new WageServiceError('bad-request', 'Parameter permintaan Refnusa tidak valid (HTTP 400).');
    }
    if (response.status === 404) {
      return new WageServiceError('not-found', 'Data upah/wilayah tidak ditemukan (HTTP 404).');
    }
    if (response.status === 429) {
      const retryAfter = response.headers.get('retry-after');
      const retryInfo = retryAfter && /^\d+$/.test(retryAfter)
        ? `${retryAfter} detik`
        : retryAfter;
      return new WageServiceError(
        'rate-limited',
        `Refnusa API membatasi permintaan (HTTP 429).${retryInfo ? ` Coba lagi setelah ${retryInfo}.` : ' Coba beberapa saat lagi.'}`
      );
    }
    if (response.status >= 500) {
      return new WageServiceError('server-error', `Server Refnusa sedang bermasalah (HTTP ${response.status}).`);
    }
    return new WageServiceError('server-error', `Refnusa API merespons HTTP ${response.status}.`);
  }

  private async cached<T>(key: string, load: () => Promise<T>): Promise<T> {
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > this.now()) return cached.value as T;
    if (cached) this.cache.delete(key);
    const pending = this.pending.get(key);
    if (pending) return pending as Promise<T>;
    const promise = load()
      .then((value) => {
        this.cache.set(key, { value, expiresAt: this.now() + CACHE_TTL_MS });
        return value;
      })
      .finally(() => this.pending.delete(key));
    this.pending.set(key, promise);
    return promise;
  }
}

export const wageService = new WageService();
