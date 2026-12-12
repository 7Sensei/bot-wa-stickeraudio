const EARTHQUAKE_BASE_URL = 'https://data.bmkg.go.id/DataMKG/TEWS';
const REGION_BASE_URL = 'https://devs.web.id/api/wilayah';
const WEATHER_URL = 'https://api.bmkg.go.id/publik/prakiraan-cuaca';
const WARNING_URL = 'https://www.bmkg.go.id/alerts/nowcast/id';
const REGION_CACHE_TTL = 24 * 60 * 60 * 1000;
const WEATHER_CACHE_TTL = 30 * 60 * 1000;
const EARTHQUAKE_CACHE_TTL = 5 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 15_000;

export interface Earthquake {
  tanggal: string;
  jam: string;
  dateTime: string;
  coordinates: string;
  lintang: string;
  bujur: string;
  magnitude: string;
  kedalaman: string;
  wilayah: string;
  potensi?: string;
  dirasakan?: string;
  shakemapUrl?: string;
}

export interface WeatherLocation {
  adm4: string;
  provinsi: string;
  kotkab: string;
  kecamatan: string;
  desa: string;
  timezone: string;
}

export interface WeatherForecastSlot {
  localDatetime: string;
  temperature: number | null;
  humidity: number | null;
  weatherDescription: string;
  windSpeed: number | null;
  windDirection: string;
}

export interface WeatherForecast {
  location: WeatherLocation;
  forecasts: WeatherForecastSlot[];
}

export interface WeatherWarning {
  title: string;
  description: string;
  pubDate: string;
  link: string;
}

export interface BmkgServiceOptions {
  fetcher?: typeof fetch;
  now?: () => number;
}

interface CacheEntry {
  value: unknown;
  expiresAt: number;
}

interface Region {
  code: string;
  name: string;
}

export class BmkgServiceError extends Error {
  constructor(
    readonly code:
      | 'bad-request'
      | 'not-found'
      | 'rate-limited'
      | 'server-error'
      | 'network-error'
      | 'invalid-response'
      | 'region-not-found',
    message: string,
    options?: ErrorOptions
  ) {
    super(message, options);
    this.name = 'BmkgServiceError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringValue(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

function arrayValue(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (isRecord(value) && Array.isArray(value.data)) return value.data;
  return [];
}

function numberValue(value: unknown): number | null {
  const parsed = Number(value);
  return value !== null && value !== undefined && Number.isFinite(parsed) ? parsed : null;
}

function normalizeRegionName(value: string): string {
  return value.toLocaleLowerCase('id-ID')
    .replace(/\bdaerah khusus ibukota\b/g, ' ')
    .replace(/\bdaerah istimewa\b/g, ' ')
    .replace(/\bkep\./g, 'kepulauan')
    .replace(/\bkepulauan\b/g, ' ')
    .replace(/\bkabupaten administrasi\b/g, ' ')
    .replace(/\bkota administrasi\b/g, ' ')
    .replace(/\bkota\s+adm\.?(?=\s|$)/g, ' ')
    .replace(/\bkabupaten\b|\bkab\.(?=\s|$)|\bkab\b/g, ' ')
    .replace(/\bkota\b|\bprovinsi\b|\bprov\.(?=\s|$)|\bprov\b/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function matchesRegion(query: string, name: string): boolean {
  const normalizedQuery = normalizeRegionName(query);
  const normalizedName = normalizeRegionName(name);
  if (!normalizedQuery || !normalizedName) return false;
  return normalizedQuery === normalizedName ||
    (normalizedQuery.length >= 4 && normalizedName.includes(normalizedQuery));
}

function findRegion(regions: Region[], query: string): Region | undefined {
  const normalizedQuery = normalizeRegionName(query);
  return regions.find((region) => normalizeRegionName(region.name) === normalizedQuery) ||
    regions.find((region) => matchesRegion(query, region.name));
}

function normalizeTimezone(value: string): string {
  if (value === '+0700' || value === '+07:00') return 'Asia/Jakarta';
  if (value === '+0800' || value === '+08:00') return 'Asia/Makassar';
  if (value === '+0900' || value === '+09:00') return 'Asia/Jayapura';
  return value || 'Asia/Jakarta';
}

function parseRegion(value: unknown): Region | null {
  if (!isRecord(value)) return null;
  const code = stringValue(value.kode ?? value.code ?? value.id);
  const name = stringValue(value.nama ?? value.name ?? value.nm);
  return code && name ? { code, name } : null;
}

function parseEarthquake(value: unknown): Earthquake | null {
  if (!isRecord(value)) return null;
  const tanggal = stringValue(value.Tanggal);
  const jam = stringValue(value.Jam);
  const wilayah = stringValue(value.Wilayah);
  const magnitude = stringValue(value.Magnitude);
  if (!tanggal || !jam || !wilayah || !magnitude) return null;
  const shakemap = stringValue(value.Shakemap);
  return {
    tanggal,
    jam,
    dateTime: stringValue(value.DateTime),
    coordinates: stringValue(value.Coordinates),
    lintang: stringValue(value.Lintang),
    bujur: stringValue(value.Bujur),
    magnitude,
    kedalaman: stringValue(value.Kedalaman),
    wilayah,
    ...(value.Potensi ? { potensi: stringValue(value.Potensi) } : {}),
    ...(value.Dirasakan ? { dirasakan: stringValue(value.Dirasakan) } : {}),
    ...(shakemap ? { shakemapUrl: `${EARTHQUAKE_BASE_URL}/${shakemap.replace(/^\/+/, '')}` } : {}),
  };
}

function decodeXmlText(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_match, digits: string) => {
      const codePoint = Number(digits);
      return Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff
        ? String.fromCodePoint(codePoint)
        : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_match, digits: string) => {
      const codePoint = parseInt(digits, 16);
      return Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff
        ? String.fromCodePoint(codePoint)
        : '';
    })
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function xmlElement(item: string, name: string): string {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`<${escapedName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escapedName}\\s*>`, 'i')
    .exec(item);
  return match ? decodeXmlText(match[1]!) : '';
}

function canonicalProvince(value: string): string {
  return normalizeRegionName(value)
    .replace(/\bdki\b/g, '')
    .replace(/\bdi yogyakarta\b/g, 'yogyakarta')
    .replace(/\byogyakarta\b/g, 'yogyakarta')
    .replace(/\bntb\b/g, 'nusa tenggara barat')
    .replace(/\bntt\b/g, 'nusa tenggara timur')
    .replace(/\bsulut\b/g, 'sulawesi utara')
    .replace(/\bsulsel\b/g, 'sulawesi selatan')
    .replace(/\bsultra\b/g, 'sulawesi tenggara')
    .replace(/\bsulbar\b/g, 'sulawesi barat')
    .replace(/\bsulteng\b/g, 'sulawesi tengah')
    .trim();
}

async function forEachLimit<T, R>(
  values: readonly T[],
  limit: number,
  callback: (value: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(values.length);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(limit, values.length) }, async () => {
    while (true) {
      const index = nextIndex++;
      if (index >= values.length) return;
      results[index] = await callback(values[index]!, index);
    }
  });
  await Promise.all(workers);
  return results;
}

export class BmkgService {
  private readonly fetcher: typeof fetch;
  private readonly now: () => number;
  private readonly cache = new Map<string, CacheEntry>();
  private readonly pending = new Map<string, Promise<unknown>>();

  constructor({ fetcher = fetch, now = Date.now }: BmkgServiceOptions = {}) {
    this.fetcher = fetcher;
    this.now = now;
  }

  async getLatestEarthquake(): Promise<Earthquake> {
    const payload = await this.getJson(`${EARTHQUAKE_BASE_URL}/autogempa.json`, EARTHQUAKE_CACHE_TTL);
    const info = isRecord(payload) ? payload.Infogempa : undefined;
    const raw = isRecord(info) ? info.gempa : undefined;
    const earthquake = parseEarthquake(raw);
    if (!earthquake) {
      throw new BmkgServiceError('invalid-response', 'Data gempa terbaru dari BMKG tidak valid.');
    }
    return earthquake;
  }

  async getRecentEarthquakes(): Promise<Earthquake[]> {
    return this.getEarthquakeList('gempaterkini.json');
  }

  async getFeltEarthquakes(): Promise<Earthquake[]> {
    return this.getEarthquakeList('gempadirasakan.json');
  }

  async resolveAdm4(query: string): Promise<string> {
    const normalizedQuery = query.trim();
    if (/^\d{2}\.\d{2}\.\d{2}\.\d{4}$/.test(normalizedQuery)) return normalizedQuery;
    if (normalizedQuery.length < 2) {
      throw new BmkgServiceError('bad-request', 'Masukkan nama kabupaten, kota, kecamatan, desa, atau kode adm4.');
    }
    const cacheKey = `region:resolve:${normalizeRegionName(normalizedQuery)}`;
    return this.cached(cacheKey, REGION_CACHE_TTL, () => this.resolveRegion(normalizedQuery));
  }

  async getWeatherForecast(locationOrAdm4: string): Promise<WeatherForecast> {
    const adm4 = await this.resolveAdm4(locationOrAdm4);
    const url = `${WEATHER_URL}?adm4=${encodeURIComponent(adm4)}`;
    const payload = await this.getJson(url, WEATHER_CACHE_TTL);
    if (!isRecord(payload)) {
      throw new BmkgServiceError('invalid-response', 'Format prakiraan cuaca BMKG tidak dikenali.');
    }
    const data = arrayValue(payload.data);
    const first = isRecord(data[0]) ? data[0] : {};
    const locationRaw = isRecord(payload.lokasi)
      ? payload.lokasi
      : isRecord(first.lokasi)
        ? first.lokasi
        : {};
    const location: WeatherLocation = {
      adm4: stringValue(locationRaw.adm4) || adm4,
      provinsi: stringValue(locationRaw.provinsi),
      kotkab: stringValue(locationRaw.kotkab),
      kecamatan: stringValue(locationRaw.kecamatan),
      desa: stringValue(locationRaw.desa),
      timezone: normalizeTimezone(stringValue(locationRaw.timezone)),
    };
    const forecastGroups = data.flatMap((entry) => {
      if (!isRecord(entry)) return [];
      return Array.isArray(entry.cuaca) ? entry.cuaca : [];
    });
    const forecasts = forecastGroups.flatMap((group) => {
      const slots = Array.isArray(group) ? group : [group];
      return slots.flatMap((slot): WeatherForecastSlot[] => {
        if (!isRecord(slot)) return [];
        const localDatetime = stringValue(slot.local_datetime);
        if (!localDatetime) return [];
        return [{
          localDatetime,
          temperature: numberValue(slot.t),
          humidity: numberValue(slot.hu),
          weatherDescription: stringValue(slot.weather_desc) || 'Kondisi tidak tersedia',
          windSpeed: numberValue(slot.ws),
          windDirection: stringValue(slot.wd),
        }];
      });
    }).sort((a, b) => a.localDatetime.localeCompare(b.localDatetime));
    if (forecasts.length === 0 || !location.provinsi || !location.kotkab) {
      throw new BmkgServiceError('invalid-response', 'Data prakiraan atau lokasi BMKG tidak lengkap.');
    }
    return { location, forecasts };
  }

  async getWeatherWarnings(provinceFilter?: string): Promise<WeatherWarning[]> {
    const xml = await this.getText(WARNING_URL, WEATHER_CACHE_TTL);
    const warnings = [...xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item\s*>/gi)]
      .map((match): WeatherWarning | null => {
        const item = match[1]!;
        const warning = {
          title: xmlElement(item, 'title'),
          description: xmlElement(item, 'description'),
          pubDate: xmlElement(item, 'pubDate'),
          link: xmlElement(item, 'link'),
        };
        return warning.title && warning.description ? warning : null;
      })
      .filter((warning): warning is WeatherWarning => warning !== null);
    const filter = provinceFilter?.trim();
    if (!filter) return warnings;
    const normalizedFilter = canonicalProvince(filter);
    return warnings.filter((warning) =>
      canonicalProvince(`${warning.title} ${warning.description}`).includes(normalizedFilter)
    );
  }

  private async getEarthquakeList(fileName: string): Promise<Earthquake[]> {
    const payload = await this.getJson(`${EARTHQUAKE_BASE_URL}/${fileName}`, EARTHQUAKE_CACHE_TTL);
    const info = isRecord(payload) ? payload.Infogempa : undefined;
    const raw = isRecord(info) ? info.gempa : undefined;
    if (!Array.isArray(raw)) {
      throw new BmkgServiceError('invalid-response', 'Daftar gempa dari BMKG tidak valid.');
    }
    return raw
      .map(parseEarthquake)
      .filter((earthquake): earthquake is Earthquake => earthquake !== null);
  }

  private async resolveRegion(query: string): Promise<string> {
    const provinces = await this.getRegions(`${REGION_BASE_URL}/provinsi.json`);
    const matchingProvinces = provinces.filter((province) => matchesRegion(query, province.name));
    const provinceCandidates = matchingProvinces.length > 0 ? matchingProvinces : provinces;
    const kabupatenByProvince = await forEachLimit(provinceCandidates, 8, (province) =>
      this.getRegions(`${REGION_BASE_URL}/kabupaten/${encodeURIComponent(province.code)}.json`)
    );
    const allKabupaten = kabupatenByProvince.flat();
    const matchedKabupaten = findRegion(allKabupaten, query);
    if (matchedKabupaten) return this.resolveWithinKabupaten(matchedKabupaten, query);
    if (matchingProvinces.length > 0 && allKabupaten.length > 0) {
      return this.resolveWithinKabupaten(allKabupaten[0]!, query);
    }

    const kecamatanByKabupaten = await forEachLimit(allKabupaten, 8, (kabupaten) =>
      this.getRegions(`${REGION_BASE_URL}/kecamatan/${encodeURIComponent(kabupaten.code)}.json`)
    );
    const allKecamatan = kecamatanByKabupaten.flat();
    const matchedKecamatan = findRegion(allKecamatan, query);
    if (matchedKecamatan) return this.resolveWithinKecamatan(matchedKecamatan, query);

    const desaByKecamatan = await forEachLimit(allKecamatan, 8, (kecamatan) =>
      this.getRegions(`${REGION_BASE_URL}/desa/${encodeURIComponent(kecamatan.code)}.json`)
    );
    for (const desaList of desaByKecamatan) {
      const desa = findRegion(desaList, query);
      if (desa && /^\d{2}\.\d{2}\.\d{2}\.\d{4}$/.test(desa.code)) return desa.code;
    }
    throw new BmkgServiceError(
      'region-not-found',
      `Wilayah "${query}" tidak ditemukan pada data administratif Kemendagri. Coba nama kabupaten/kota yang lebih spesifik atau kode adm4.`
    );
  }

  private async resolveWithinKabupaten(kabupaten: Region, query: string): Promise<string> {
    const kecamatan = await this.getRegions(
      `${REGION_BASE_URL}/kecamatan/${encodeURIComponent(kabupaten.code)}.json`
    );
    if (kecamatan.length === 0) {
      throw new BmkgServiceError('region-not-found', `Data kecamatan untuk ${kabupaten.name} tidak tersedia.`);
    }
    const matchedKecamatan = findRegion(kecamatan, query);
    return this.resolveWithinKecamatan(matchedKecamatan || kecamatan[0]!, query);
  }

  private async resolveWithinKecamatan(kecamatan: Region, query: string): Promise<string> {
    const desa = await this.getRegions(
      `${REGION_BASE_URL}/desa/${encodeURIComponent(kecamatan.code)}.json`
    );
    if (desa.length === 0) {
      throw new BmkgServiceError('region-not-found', `Data desa/kelurahan untuk ${kecamatan.name} tidak tersedia.`);
    }
    const selected = findRegion(desa, query) || desa[0]!;
    if (!/^\d{2}\.\d{2}\.\d{2}\.\d{4}$/.test(selected.code)) {
      throw new BmkgServiceError('invalid-response', `Kode adm4 untuk ${selected.name} tidak valid.`);
    }
    return selected.code;
  }

  private async getRegions(url: string): Promise<Region[]> {
    const payload = await this.getJson(url, REGION_CACHE_TTL);
    const regions = arrayValue(payload)
      .map(parseRegion)
      .filter((region): region is Region => region !== null);
    if (regions.length === 0) {
      throw new BmkgServiceError('invalid-response', 'Data wilayah administratif dari sumber publik tidak valid.');
    }
    return regions;
  }

  private async getJson(url: string, ttl: number): Promise<unknown> {
    return this.cached(`json:${url}`, ttl, async () => {
      const response = await this.request(url);
      if (!response.ok) throw this.httpError(response.status);
      try {
        return await response.json() as unknown;
      } catch (error) {
        throw new BmkgServiceError('invalid-response', 'Respons JSON dari BMKG/data wilayah tidak dapat dibaca.', { cause: error });
      }
    });
  }

  private async getText(url: string, ttl: number): Promise<string> {
    return this.cached(`text:${url}`, ttl, async () => {
      const response = await this.request(url);
      if (!response.ok) throw this.httpError(response.status);
      return response.text();
    });
  }

  private async request(url: string): Promise<Response> {
    try {
      return await this.fetcher(url, {
        headers: { Accept: 'application/json, application/rss+xml, application/xml, text/xml' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      throw new BmkgServiceError(
        'network-error',
        'Tidak dapat menghubungi layanan BMKG atau data wilayah publik. Periksa koneksi lalu coba lagi.',
        { cause: error }
      );
    }
  }

  private httpError(status: number): BmkgServiceError {
    if (status === 400) {
      return new BmkgServiceError('bad-request', 'Parameter permintaan BMKG tidak valid (HTTP 400).');
    }
    if (status === 404) {
      return new BmkgServiceError('not-found', 'Data yang diminta tidak ditemukan (HTTP 404).');
    }
    if (status === 429) {
      return new BmkgServiceError('rate-limited', 'Layanan BMKG sedang membatasi permintaan (HTTP 429). Coba beberapa saat lagi.');
    }
    if (status >= 500) {
      return new BmkgServiceError('server-error', `Server BMKG sedang bermasalah (HTTP ${status}).`);
    }
    return new BmkgServiceError('server-error', `Layanan BMKG merespons HTTP ${status}.`);
  }

  private async cached<T>(key: string, ttl: number, load: () => Promise<T>): Promise<T> {
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > this.now()) return cached.value as T;
    if (cached) this.cache.delete(key);
    const pending = this.pending.get(key);
    if (pending) return pending as Promise<T>;
    const promise = load()
      .then((value) => {
        this.cache.set(key, { value, expiresAt: this.now() + ttl });
        return value;
      })
      .finally(() => this.pending.delete(key));
    this.pending.set(key, promise);
    return promise;
  }
}

export const bmkgService = new BmkgService();
