const API_BASE_URL = 'https://api.myquran.com/v3';
const STATIC_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const DYNAMIC_CACHE_TTL_MS = 3 * 60 * 60 * 1000;

export type QuranDivision = 'juz' | 'page' | 'manzil' | 'ruku' | 'hizb';

export interface IslamServiceOptions {
  fetcher?: typeof fetch;
  now?: () => number;
}

export interface SholatCity {
  id: string;
  name: string;
}

export interface QuranSurah {
  number: number;
  name: string;
  nameLatin: string;
  numberOfAyahs: number;
  translation: string;
  revelation: string;
}

export interface QuranAyah {
  id: number;
  surahNumber: number;
  ayahNumber: number;
  arab: string;
  translation: string;
  audioUrl: string | null;
  imageUrl: string | null;
  tafsir: {
    kemenag: { short: string; long: string };
    quraish: string;
    jalalayn: string;
  };
  meta: Record<string, unknown>;
  surah?: QuranSurah;
}

export interface QuranResult {
  items: QuranAyah[];
  total: number | null;
  pagination: Record<string, unknown> | null;
  raw: unknown;
}

export interface HadisResult {
  items: Record<string, unknown>[];
  total: number | null;
  raw: unknown;
}

export interface HusnaEntry {
  id: number;
  arab: string;
  latin: string;
  indo: string;
}

export interface CalendarResult {
  method: string;
  adjustment: number;
  ce: Record<string, unknown>;
  hijr: Record<string, unknown>;
}

export interface GeoLocation {
  lat: number;
  lon: number;
  displayName: string;
}

export interface QiblaResult {
  latitude: number;
  longitude: number;
  direction: number;
}

interface CachedValue {
  value: unknown;
  expiresAt: number;
}

export class IslamServiceError extends Error {
  constructor(
    readonly code: 'bad-request' | 'not-found' | 'rate-limit' | 'server-error' | 'api-error',
    message: string,
    readonly retryAfterSeconds?: number
  ) {
    super(message);
    this.name = 'IslamServiceError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function asRecord(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function unwrapData(payload: unknown): unknown {
  if (!isRecord(payload)) throw new Error('Respons MyQuran API tidak memiliki format yang dikenali.');
  if (payload.status !== true) {
    const message = asString(payload.message) || 'MyQuran API gagal memproses permintaan.';
    throw new IslamServiceError('api-error', message);
  }
  if (!('data' in payload)) throw new Error('Respons MyQuran API tidak memuat data.');
  return payload.data;
}

function parseCity(value: unknown): SholatCity | null {
  if (!isRecord(value)) return null;
  const id = asString(value.id);
  const name = asString(value.lokasi ?? value.name);
  return id && name ? { id, name } : null;
}

function parseSurah(value: unknown): QuranSurah | null {
  if (!isRecord(value)) return null;
  const number = asNumber(value.number);
  const nameLatin = asString(value.name_latin ?? value.nameLatin ?? value.name);
  if (number === null || !nameLatin) return null;
  return {
    number,
    name: asString(value.name),
    nameLatin,
    numberOfAyahs: asNumber(value.number_of_ayahs ?? value.numberOfAyahs) || 0,
    translation: asString(value.translation),
    revelation: asString(value.revelation),
  };
}

function parseAyah(value: unknown): QuranAyah | null {
  if (!isRecord(value)) return null;
  const id = asNumber(value.id);
  const surahNumber = asNumber(value.surah_number);
  const ayahNumber = asNumber(value.ayah_number);
  if (id === null || surahNumber === null || ayahNumber === null) return null;
  const tafsir = asRecord(value.tafsir);
  const kemenag = asRecord(tafsir.kemenag);
  const surah = parseSurah(value.surah);
  return {
    id,
    surahNumber,
    ayahNumber,
    arab: asString(value.arab),
    translation: asString(value.translation),
    audioUrl: asString(value.audio_url) || null,
    imageUrl: asString(value.image_url) || null,
    tafsir: {
      kemenag: {
        short: asString(kemenag.short),
        long: asString(kemenag.long),
      },
      quraish: asString(tafsir.quraish),
      jalalayn: asString(tafsir.jalalayn),
    },
    meta: asRecord(value.meta),
    ...(surah ? { surah } : {}),
  };
}

function collectionFromData(data: unknown, keys: readonly string[] = []): unknown[] {
  if (Array.isArray(data)) return data;
  if (!isRecord(data)) return [];
  for (const key of keys) {
    if (Array.isArray(data[key])) return data[key] as unknown[];
  }
  return [];
}

function parseQuranResult(payload: unknown, keys: readonly string[] = ['ayahs']): QuranResult {
  const data = unwrapData(payload);
  const items = collectionFromData(data, keys)
    .map(parseAyah)
    .filter((ayah): ayah is QuranAyah => ayah !== null);
  const root = asRecord(payload);
  const pagination = isRecord(root.pagination) ? root.pagination : null;
  const paginationRecord = asRecord(pagination);
  const dataRecord = asRecord(data);
  const total = asNumber(paginationRecord.total_data ?? paginationRecord.total ?? dataRecord.total);
  return { items, total, pagination, raw: data };
}

function parseHadisResult(payload: unknown): HadisResult {
  const data = unwrapData(payload);
  const dataRecord = asRecord(data);
  const items = collectionFromData(data, ['hadis', 'results', 'items'])
    .filter(isRecord);
  const paging = asRecord(dataRecord.paging);
  return {
    items,
    total: asNumber(paging.total_data),
    raw: data,
  };
}

function parseHusna(value: unknown): HusnaEntry | null {
  if (!isRecord(value)) return null;
  const id = asNumber(value.id);
  if (id === null) return null;
  return {
    id,
    arab: asString(value.arab),
    latin: asString(value.latin),
    indo: asString(value.indo),
  };
}

export class IslamService {
  private readonly fetcher: typeof fetch;
  private readonly now: () => number;
  private readonly cache = new Map<string, CachedValue>();

  constructor({ fetcher = fetch, now = Date.now }: IslamServiceOptions = {}) {
    this.fetcher = fetcher;
    this.now = now;
  }

  async getSholatInfo(): Promise<Record<string, unknown>> {
    return this.cached('static:sholat-info', STATIC_CACHE_TTL_MS, async () =>
      asRecord(unwrapData(await this.request('/sholat')))
    );
  }

  async getAllCities(): Promise<SholatCity[]> {
    return this.cached('static:cities', STATIC_CACHE_TTL_MS, async () =>
      collectionFromData(unwrapData(await this.request('/sholat/kabkota/semua')))
        .map(parseCity)
        .filter((city): city is SholatCity => city !== null)
    );
  }

  async searchCities(keyword: string): Promise<SholatCity[]> {
    const normalized = keyword.trim();
    if (!normalized) throw new Error('Masukkan nama kabupaten atau kota.');
    const cacheKey = `dynamic:city-search:${normalized.toLowerCase()}`;
    return this.cached(cacheKey, DYNAMIC_CACHE_TTL_MS, async () => {
      const data = unwrapData(await this.request(
        `/sholat/kabkota/cari/${encodeURIComponent(normalized)}`
      ));
      return collectionFromData(data).map(parseCity).filter(
        (city): city is SholatCity => city !== null
      );
    });
  }

  async getSholatToday(cityOrId: string, tz = 'Asia/Jakarta'): Promise<Record<string, unknown>> {
    const id = await this.resolveCityId(cityOrId);
    const dateParts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date(this.now()));
    const dateValues = Object.fromEntries(dateParts.map(({ type, value }) => [type, value]));
    const localDate = `${dateValues.year}-${dateValues.month}-${dateValues.day}`;
    return this.cached(`dynamic:sholat:${id}:today:${tz}:${localDate}`, DYNAMIC_CACHE_TTL_MS, async () =>
      asRecord(unwrapData(await this.request(
        `/sholat/jadwal/${encodeURIComponent(id)}/today`,
        { query: { tz } }
      )))
    );
  }

  async getSholatByPeriod(cityOrId: string, period: string): Promise<Record<string, unknown>> {
    if (!/^\d{4}-\d{2}(?:-\d{2})?$/.test(period)) {
      throw new Error('Tanggal harus berformat YYYY-MM atau YYYY-MM-DD.');
    }
    const id = await this.resolveCityId(cityOrId);
    return this.cached(`dynamic:sholat:${id}:${period}`, DYNAMIC_CACHE_TTL_MS, async () =>
      asRecord(unwrapData(await this.request(
        `/sholat/jadwal/${encodeURIComponent(id)}/${encodeURIComponent(period)}`
      )))
    );
  }

  async getSurahList(): Promise<QuranSurah[]> {
    return this.cached('static:quran:surah-list', STATIC_CACHE_TTL_MS, async () =>
      collectionFromData(unwrapData(await this.request('/quran')))
        .map(parseSurah)
        .filter((surah): surah is QuranSurah => surah !== null)
    );
  }

  async resolveSurah(value: string): Promise<QuranSurah | null> {
    const input = value.trim().toLowerCase().replace(/[\s_]+/g, '-').replace(/-+/g, '-');
    const surahs = await this.getSurahList();
    if (/^\d+$/.test(input)) return surahs.find((surah) => surah.number === Number(input)) || null;
    const normalize = (name: string) => name.toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    return surahs.find((surah) =>
      normalize(surah.nameLatin) === input ||
      normalize(surah.name) === input ||
      normalize(surah.nameLatin).replace(/^al-/, '') === input.replace(/^al-/, '')
    ) || null;
  }

  async getRandomAyah(): Promise<QuranAyah> {
    const ayah = parseAyah(unwrapData(await this.request('/quran/random')));
    if (!ayah) throw new Error('Respons ayat acak MyQuran tidak dikenali.');
    return ayah;
  }

  async getSajdahAyahs(): Promise<QuranAyah[]> {
    return this.cached('static:quran:sajda', STATIC_CACHE_TTL_MS, async () =>
      collectionFromData(unwrapData(await this.request('/quran/sajda')))
        .map(parseAyah)
        .filter((ayah): ayah is QuranAyah => ayah !== null)
    );
  }

  async getAyahsByDivision(type: QuranDivision, number: number): Promise<QuranResult> {
    if (!Number.isSafeInteger(number) || number < 1) throw new Error('Nomor pembagian mushaf tidak valid.');
    const data = await this.cached(`dynamic:quran:${type}:${number}`, DYNAMIC_CACHE_TTL_MS, async () =>
      this.request(`/quran/${type}/${number}`, { query: { limit: '1000' } })
    );
    return parseQuranResult(data);
  }

  async getSurahOrRange(surah: number, start?: number, end?: number): Promise<QuranResult> {
    if (!Number.isSafeInteger(surah) || surah < 1 || surah > 114) {
      throw new Error('Nomor surat harus berada pada rentang 1–114.');
    }
    if (start !== undefined || end !== undefined) {
      if (
        start === undefined || end === undefined ||
        !Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
        start < 1 || end < start || end - start > 99
      ) {
        throw new Error('Rentang ayat tidak valid atau terlalu panjang (maksimal 100 ayat).');
      }
      const payload = await this.cached(
        `dynamic:quran:range:${surah}:${start}:${end}`,
        DYNAMIC_CACHE_TTL_MS,
        () => this.request(`/quran/${surah}/ayat/range`, { query: { start, end } })
      );
      return parseQuranResult(payload, ['ayahs']);
    }
    const payload = await this.cached(`dynamic:quran:surah:${surah}`, DYNAMIC_CACHE_TTL_MS, () =>
      this.request(`/quran/${surah}`, { query: { limit: '1000' } })
    );
    return parseQuranResult(payload);
  }

  async getAyahDetail(surah: number, ayah: number): Promise<QuranAyah> {
    if (!Number.isSafeInteger(surah) || surah < 1 || surah > 114 ||
        !Number.isSafeInteger(ayah) || ayah < 1) {
      throw new Error('Nomor surat atau ayat tidak valid.');
    }
    return this.cached(`dynamic:quran:ayah:${surah}:${ayah}`, DYNAMIC_CACHE_TTL_MS, async () => {
      const result = parseAyah(unwrapData(await this.request(`/quran/${surah}/${ayah}`)));
      if (!result) throw new Error('Detail ayat MyQuran tidak dikenali.');
      return result;
    });
  }

  async searchQuran(keyword: string): Promise<QuranResult> {
    const normalized = keyword.trim();
    if (!normalized) throw new Error('Masukkan kata kunci pencarian ayat.');
    const payload = await this.cached(`dynamic:quran:search:${normalized.toLowerCase()}`, DYNAMIC_CACHE_TTL_MS, () =>
      this.request('/quran/search', {
        method: 'POST',
        body: JSON.stringify({ keyword: normalized, page: 1, limit: 20 }),
      })
    );
    return parseQuranResult(payload);
  }

  async getHadisPerawi(): Promise<Record<string, unknown>> {
    return this.cached('static:hadis:perawi', STATIC_CACHE_TTL_MS, async () => {
      const summaryPayload = await this.request('/hadis/perawi');
      const browsePayload = await this.request('/hadist/perawi/browse', {
        query: { page: 1, limit: 20 },
      });
      return {
        summary: unwrapData(summaryPayload),
        rawi: asRecord(unwrapData(browsePayload)),
      };
    });
  }

  async searchHadis(keyword: string, perawi?: string): Promise<HadisResult> {
    const normalized = keyword.trim();
    if (!normalized) throw new Error('Masukkan kata kunci pencarian hadis.');
    const effectiveKeyword = perawi ? `${perawi.trim()} ${normalized}`.trim() : normalized;
    const payload = await this.cached(
      `dynamic:hadis:search:${effectiveKeyword.toLowerCase()}`,
      DYNAMIC_CACHE_TTL_MS,
      () => this.request(`/hadis/enc/cari/${encodeURIComponent(effectiveKeyword)}`, {
        query: { page: 1, limit: 5 },
      })
    );
    return parseHadisResult(payload);
  }

  async getHadisById(id: string | number): Promise<Record<string, unknown>> {
    const normalized = String(id).trim();
    if (!/^\d+$/.test(normalized)) throw new Error('ID hadis harus berupa angka.');
    return this.cached(`dynamic:hadis:id:${normalized}`, DYNAMIC_CACHE_TTL_MS, async () =>
      asRecord(unwrapData(await this.request(`/hadis/enc/show/${encodeURIComponent(normalized)}`)))
    );
  }

  async getRandomHadis(): Promise<Record<string, unknown>> {
    return asRecord(unwrapData(await this.request('/hadis/enc/random')));
  }

  async getArbainList(): Promise<Record<string, unknown>[]> {
    return this.cached('static:hadis:arbain', STATIC_CACHE_TTL_MS, async () =>
      collectionFromData(unwrapData(await this.request('/hadis/arbain')))
        .filter(isRecord)
    );
  }

  async getArbainDetail(nomor: number): Promise<Record<string, unknown>> {
    if (!Number.isSafeInteger(nomor) || nomor < 1 || nomor > 42) {
      throw new Error('Nomor hadis Arbain harus berada pada rentang 1–42.');
    }
    return this.cached(`dynamic:hadis:arbain:${nomor}`, DYNAMIC_CACHE_TTL_MS, async () =>
      asRecord(unwrapData(await this.request(`/hadis/arbain/${nomor}`)))
    );
  }

  async getRandomArbain(): Promise<Record<string, unknown>> {
    return asRecord(unwrapData(await this.request('/hadis/arbain/random')));
  }

  async getAllHusna(): Promise<HusnaEntry[]> {
    return this.cached('static:husna:all', STATIC_CACHE_TTL_MS, async () =>
      collectionFromData(unwrapData(await this.request('/husna')))
        .map(parseHusna)
        .filter((entry): entry is HusnaEntry => entry !== null)
    );
  }

  async getHusnaDetail(number: number): Promise<HusnaEntry> {
    if (!Number.isSafeInteger(number) || number < 1 || number > 99) {
      throw new Error('Nomor Asmaul Husna harus berada pada rentang 1–99.');
    }
    return this.cached(`dynamic:husna:${number}`, DYNAMIC_CACHE_TTL_MS, async () => {
      const result = parseHusna(unwrapData(await this.request(`/husna/${number}`)));
      if (!result) throw new Error('Detail Asmaul Husna tidak dikenali.');
      return result;
    });
  }

  async getRandomHusna(): Promise<HusnaEntry> {
    const result = parseHusna(unwrapData(await this.request('/husna/random')));
    if (!result) throw new Error('Respons Asmaul Husna acak tidak dikenali.');
    return result;
  }

  async getKalenderToday(): Promise<CalendarResult> {
    return this.cached('dynamic:calendar:today', DYNAMIC_CACHE_TTL_MS, async () =>
      this.parseCalendar(unwrapData(await this.request('/cal/today', {
        query: { tz: 'Asia/Jakarta' },
      })))
    );
  }

  async convertMasehiToHijri(dateStr: string): Promise<CalendarResult> {
    this.validateDate(dateStr);
    return this.cached(`dynamic:calendar:hijr:${dateStr}`, DYNAMIC_CACHE_TTL_MS, async () =>
      this.parseCalendar(unwrapData(await this.request(`/cal/hijr/${encodeURIComponent(dateStr)}`)))
    );
  }

  async convertHijriToMasehi(dateStr: string): Promise<CalendarResult> {
    this.validateDate(dateStr, true);
    return this.cached(`dynamic:calendar:ce:${dateStr}`, DYNAMIC_CACHE_TTL_MS, async () =>
      this.parseCalendar(unwrapData(await this.request(`/cal/ce/${encodeURIComponent(dateStr)}`)))
    );
  }

  async geocodeLocation(query: string): Promise<GeoLocation> {
    const normalized = query.trim();
    if (!normalized) throw new Error('Masukkan nama kota atau alamat.');
    return this.cached(`dynamic:geocode:${normalized.toLowerCase()}`, DYNAMIC_CACHE_TTL_MS, async () => {
      const data = asRecord(unwrapData(await this.request('/tools/geocode', {
        method: 'POST',
        body: JSON.stringify({ query: normalized }),
      })));
      const lat = Number(data.lat);
      const lon = Number(data.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        throw new Error('Koordinat lokasi tidak ditemukan dalam respons geocode.');
      }
      return {
        lat,
        lon,
        displayName: asString(data.display_name) || normalized,
      };
    });
  }

  async getQiblaDirection(locationOrCoords: string): Promise<QiblaResult & { displayName: string }> {
    const input = locationOrCoords.trim();
    const coordinateMatch = /^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/.exec(input);
    const location = coordinateMatch
      ? {
          lat: Number(coordinateMatch[1]),
          lon: Number(coordinateMatch[2]),
          displayName: input,
        }
      : await this.geocodeLocation(input);
    if (location.lat < -90 || location.lat > 90 || location.lon < -180 || location.lon > 180) {
      throw new Error('Koordinat harus memiliki latitude -90 sampai 90 dan longitude -180 sampai 180.');
    }
    const coordinate = `${location.lat},${location.lon}`;
    const data = asRecord(unwrapData(await this.cached(
      `dynamic:qibla:${coordinate}`,
      DYNAMIC_CACHE_TTL_MS,
      () => this.request(`/qibla/${encodeURIComponent(coordinate)}`)
    )));
    const latitude = asNumber(data.latitude);
    const longitude = asNumber(data.longitude);
    const direction = asNumber(data.direction);
    if (latitude === null || longitude === null || direction === null) {
      throw new Error('Respons arah kiblat MyQuran tidak dikenali.');
    }
    return { latitude, longitude, direction, displayName: location.displayName };
  }

  async checkHealth(): Promise<Record<string, unknown>> {
    const payload = await this.request('/health');
    if (!isRecord(payload) || payload.status !== true) {
      const message = isRecord(payload) && asString(payload.message)
        ? asString(payload.message)
        : 'Health check MyQuran gagal.';
      throw new IslamServiceError('api-error', message);
    }
    return payload;
  }

  private async resolveCityId(cityOrId: string): Promise<string> {
    const input = cityOrId.trim();
    if (/^[a-f0-9]{32}$/i.test(input)) return input;
    const cities = await this.searchCities(input);
    const normalized = input.toLocaleLowerCase('id-ID');
    const exact = cities.find((city) => city.name.toLocaleLowerCase('id-ID') === normalized);
    const city = exact || cities[0];
    if (!city) throw new IslamServiceError('not-found', `Kota/kabupaten "${input}" tidak ditemukan.`);
    return city.id;
  }

  private parseCalendar(value: unknown): CalendarResult {
    const calendar = asRecord(value);
    const ce = asRecord(calendar.ce);
    const hijr = asRecord(calendar.hijr);
    if (Object.keys(ce).length === 0 || Object.keys(hijr).length === 0) {
      throw new Error('Respons kalender MyQuran tidak memiliki tanggal Masehi dan Hijriah.');
    }
    return {
      method: asString(calendar.method) || 'standar',
      adjustment: asNumber(calendar.adjustment) || 0,
      ce,
      hijr,
    };
  }

  private validateDate(dateStr: string, hijri = false): void {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      throw new Error('Tanggal harus berformat YYYY-MM-DD.');
    }
    const [year, month, day] = dateStr.split('-').map(Number);
    if (hijri) {
      if (month! < 1 || month! > 12 || day! < 1 || day! > 30) {
        throw new Error('Tanggal Hijriah harus memiliki bulan 1–12 dan hari 1–30.');
      }
      return;
    }
    const date = new Date(Date.UTC(year!, month! - 1, day));
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month! - 1 ||
      date.getUTCDate() !== day
    ) {
      throw new Error('Tanggal harus berformat YYYY-MM-DD yang valid.');
    }
  }

  private async request(
    path: string,
    options: { method?: 'GET' | 'POST'; query?: Record<string, string | number>; body?: string } = {}
  ): Promise<unknown> {
    const url = new URL(`${API_BASE_URL}${path}`);
    for (const [key, value] of Object.entries(options.query || {})) {
      url.searchParams.set(key, String(value));
    }
    const method = options.method || 'GET';
    const response = await this.fetcher(url.toString(), {
      method,
      headers: {
        Accept: 'application/json',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(options.body ? { body: options.body } : {}),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      const retryAfterValue = response.headers.get('retry-after');
      const retryAfterSeconds = retryAfterValue && /^\d+$/.test(retryAfterValue)
        ? Number(retryAfterValue)
        : undefined;
      const retrySuffix = retryAfterSeconds
        ? ` Coba lagi dalam ${retryAfterSeconds} detik.`
        : '';
      if (response.status === 400) {
        throw new IslamServiceError('bad-request', 'Format atau parameter permintaan tidak valid.');
      }
      if (response.status === 404) {
        throw new IslamServiceError('not-found', 'Data yang diminta tidak ditemukan.');
      }
      if (response.status === 429) {
        throw new IslamServiceError('rate-limit', `Batas permintaan MyQuran tercapai.${retrySuffix}`, retryAfterSeconds);
      }
      if (response.status >= 500) {
        throw new IslamServiceError('server-error', 'Server MyQuran sedang bermasalah. Coba lagi nanti.');
      }
      throw new IslamServiceError('api-error', `MyQuran API merespons HTTP ${response.status}.`);
    }
    return response.json() as Promise<unknown>;
  }

  private async cached<T>(key: string, ttl: number, load: () => Promise<T>): Promise<T> {
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > this.now()) return cached.value as T;
    if (cached) this.cache.delete(key);
    const value = await load();
    this.cache.set(key, { value, expiresAt: this.now() + ttl });
    return value;
  }
}

export const islamService = new IslamService();
