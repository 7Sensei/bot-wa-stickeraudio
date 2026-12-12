const API_BASE_URL = 'https://kodepos.api.hizb.or.id/api/v1';
const FALLBACK_SEARCH_URL = 'https://kodepos.vercel.app/search/';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 10_000;

export interface PostalCodeEntry {
  postalCode: string;
  village: string;
  district: string;
  regency: string;
  province: string;
}

export interface PostalCodeServiceOptions {
  fetcher?: typeof fetch;
  now?: () => number;
}

interface CacheEntry {
  value: unknown;
  expiresAt: number;
}

export class PostalCodeServiceError extends Error {
  constructor(
    readonly code:
      | 'bad-request'
      | 'not-found'
      | 'rate-limited'
      | 'server-error'
      | 'network-error'
      | 'invalid-response'
      | 'source-unavailable',
    message: string,
    options?: ErrorOptions
  ) {
    super(message, options);
    this.name = 'PostalCodeServiceError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringValue(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

function payloadData(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  if (isRecord(payload) && Array.isArray(payload.data)) return payload.data;
  throw new PostalCodeServiceError(
    'invalid-response',
    'Format data direktori kode pos dari API tidak dikenali.'
  );
}

function normalizePostalCode(value: unknown): string | null {
  const raw = stringValue(value);
  if (!/^\d{1,5}$/.test(raw)) return null;
  return raw.padStart(5, '0');
}

function normalizeEntry(value: unknown): PostalCodeEntry | null {
  if (!isRecord(value)) return null;
  const postalCode = normalizePostalCode(
    value.postal_code ?? value.postalCode ?? value.code ?? value.kodepos ?? value.kode_pos
  );
  const village = stringValue(value.name ?? value.village ?? value.kelurahan ?? value.desa);
  if (!postalCode || !village) return null;
  return {
    postalCode,
    village,
    district: stringValue(value.district ?? value.kecamatan),
    regency: stringValue(value.regency ?? value.kabupaten ?? value.kota),
    province: stringValue(value.province ?? value.provinsi),
  };
}

function normalizeArea(value: string): string {
  return value.toLocaleLowerCase('id-ID')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\bkabupaten administrasi\b/g, ' ')
    .replace(/\bkota administrasi\b/g, ' ')
    .replace(/\bkabupaten\b|\bkab\.\b|\bkab\b/g, ' ')
    .replace(/\bkota\b|\bprovinsi\b|\bprov\.\b|\bprov\b/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function areaMatches(actual: string, query: string): boolean {
  const normalizedActual = normalizeArea(actual);
  const normalizedQuery = normalizeArea(query);
  return Boolean(normalizedActual && normalizedQuery) &&
    (normalizedActual === normalizedQuery ||
      normalizedActual.includes(normalizedQuery) ||
      normalizedQuery.includes(normalizedActual));
}

export class PostalCodeService {
  private readonly fetcher: typeof fetch;
  private readonly now: () => number;
  private readonly cache = new Map<string, CacheEntry>();
  private readonly pending = new Map<string, Promise<unknown>>();

  constructor({ fetcher = fetch, now = Date.now }: PostalCodeServiceOptions = {}) {
    this.fetcher = fetcher;
    this.now = now;
  }

  async lookupByPostalCode(code: string): Promise<PostalCodeEntry[]> {
    if (!/^\d{5}$/.test(code)) {
      throw new PostalCodeServiceError('bad-request', 'Kode pos harus terdiri dari tepat 5 digit angka.');
    }
    return this.cached(`lookup:${code}`, async () => {
      let primaryError: unknown;
      try {
        const primary = await this.requestEntries(
          `${API_BASE_URL}/postal-codes/${encodeURIComponent(code)}`,
          false
        );
        if (primary.length > 0) return primary;
      } catch (error) {
        primaryError = error;
      }
      try {
        const fallback = await this.requestEntries(
          this.fallbackUrl(code),
          true
        );
        if (fallback.length > 0 || !primaryError) return fallback;
        throw new PostalCodeServiceError(
          'not-found',
          `Kode pos ${code} tidak ditemukan pada kedua direktori.`
        );
      } catch (fallbackError) {
        if (
          fallbackError instanceof PostalCodeServiceError &&
          fallbackError.code === 'not-found' &&
          (!primaryError ||
            (primaryError instanceof PostalCodeServiceError && primaryError.code === 'not-found'))
        ) {
          throw fallbackError;
        }
        throw this.combinedError('kode pos', primaryError, fallbackError);
      }
    });
  }

  async searchByArea(rawQuery: string, limit = 10): Promise<PostalCodeEntry[]> {
    const query = rawQuery.trim();
    if (!query) {
      throw new PostalCodeServiceError('bad-request', 'Masukkan nama desa, kecamatan, kabupaten, atau wilayah.');
    }
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
      throw new PostalCodeServiceError('bad-request', 'Batas hasil pencarian harus antara 1 dan 100.');
    }
    const cacheKey = `search:${query.toLocaleLowerCase('id-ID')}:${limit}`;
    return this.cached(cacheKey, async () => {
      const parts = query.split(',').map((part) => part.trim()).filter(Boolean);
      let primaryError: unknown;
      try {
        const primary = await this.searchPrimary(parts, limit);
        const filtered = this.filterByAreaParts(primary, parts).slice(0, limit);
        if (filtered.length > 0) return filtered;
      } catch (error) {
        primaryError = error;
      }
      try {
        const fallback = await this.requestEntries(this.fallbackUrl(query), true);
        const filtered = this.filterByAreaParts(fallback, parts).slice(0, limit);
        if (filtered.length > 0 || !primaryError) return filtered;
        throw new PostalCodeServiceError('not-found', `Wilayah "${query}" tidak ditemukan.`);
      } catch (fallbackError) {
        if (
          fallbackError instanceof PostalCodeServiceError &&
          fallbackError.code === 'not-found' &&
          (!primaryError ||
            (primaryError instanceof PostalCodeServiceError && primaryError.code === 'not-found'))
        ) {
          throw fallbackError;
        }
        throw this.combinedError(`wilayah "${query}"`, primaryError, fallbackError);
      }
    });
  }

  async listProvinces(): Promise<string[]> {
    return this.cached('provinces', async () => {
      const payload = await this.requestJson(
        `${API_BASE_URL}/provinces?limit=100`,
        'daftar provinsi'
      );
      return this.namesFromPayload(payload, ['name', 'province', 'nama'])
        .sort((a, b) => a.localeCompare(b, 'id-ID'));
    });
  }

  async listRegencies(provinceQuery?: string): Promise<string[]> {
    const province = provinceQuery?.trim();
    const url = new URL(`${API_BASE_URL}/regencies`);
    if (province) url.searchParams.set('province', province);
    url.searchParams.set('limit', '100');
    return this.cached(
      `regencies:${province?.toLocaleLowerCase('id-ID') || 'all'}`,
      async () => {
        const payload = await this.requestJson(url.toString(), 'daftar kabupaten/kota');
        return this.namesFromPayload(payload, ['name', 'regency', 'nama'])
          .sort((a, b) => a.localeCompare(b, 'id-ID'));
      }
    );
  }

  private async searchPrimary(parts: string[], limit: number): Promise<PostalCodeEntry[]> {
    const params = new URLSearchParams();
    params.set('q', parts[0]!);
    params.set('limit', String(limit));
    const queryUrl = `${API_BASE_URL}/villages?${params.toString()}`;
    let entries = await this.requestEntries(queryUrl, false);
    if (parts.length > 1) return entries;
    if (entries.length > 0) return entries;

    for (const field of ['district', 'regency'] as const) {
      const fallbackParams = new URLSearchParams();
      fallbackParams.set(field, parts[0]!);
      fallbackParams.set('limit', String(limit));
      entries = await this.requestEntries(
        `${API_BASE_URL}/villages?${fallbackParams.toString()}`,
        false
      );
      if (entries.length > 0) return entries;
    }
    return [];
  }

  private filterByAreaParts(entries: PostalCodeEntry[], parts: string[]): PostalCodeEntry[] {
    if (parts.length > 1) {
      const area = parts[1]!;
      entries = entries.filter((entry) =>
        areaMatches(entry.regency, area) || areaMatches(entry.district, area)
      );
    }
    if (parts.length > 2) {
      const province = parts[2]!;
      entries = entries.filter((entry) => areaMatches(entry.province, province));
    }
    const seen = new Set<string>();
    return entries.filter((entry) => {
      const key = [
        entry.postalCode,
        entry.village.toLocaleLowerCase('id-ID'),
        entry.district.toLocaleLowerCase('id-ID'),
        entry.regency.toLocaleLowerCase('id-ID'),
      ].join('|');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  private async requestEntries(url: string, fallback: boolean): Promise<PostalCodeEntry[]> {
    const payload = await this.requestJson(url, fallback ? 'direktori cadangan' : 'direktori utama');
    return payloadData(payload)
      .map(normalizeEntry)
      .filter((entry): entry is PostalCodeEntry => entry !== null);
  }

  private async requestJson(url: string, source: string): Promise<unknown> {
    let response: Response;
    try {
      response = await this.fetcher(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      throw new PostalCodeServiceError(
        'network-error',
        `Tidak dapat menghubungi ${source} kode pos. Periksa koneksi lalu coba lagi.`,
        { cause: error }
      );
    }
    if (!response.ok) throw this.httpError(response);
    try {
      return await response.json() as unknown;
    } catch (error) {
      throw new PostalCodeServiceError(
        'invalid-response',
        `Respons JSON dari ${source} kode pos tidak dapat dibaca.`,
        { cause: error }
      );
    }
  }

  private namesFromPayload(payload: unknown, fields: string[]): string[] {
    return [...new Set(payloadData(payload)
      .flatMap((item) => {
        if (typeof item === 'string') return [item.trim()];
        if (!isRecord(item)) return [];
        for (const field of fields) {
          const value = stringValue(item[field]);
          if (value) return [value];
        }
        return [];
      })
      .filter(Boolean))];
  }

  private fallbackUrl(query: string): string {
    const url = new URL(FALLBACK_SEARCH_URL);
    url.searchParams.set('q', query);
    return url.toString();
  }

  private httpError(response: Response): PostalCodeServiceError {
    if (response.status === 400) {
      return new PostalCodeServiceError('bad-request', 'Parameter permintaan kode pos tidak valid (HTTP 400).');
    }
    if (response.status === 404) {
      return new PostalCodeServiceError('not-found', 'Data kode pos tidak ditemukan (HTTP 404).');
    }
    if (response.status === 429) {
      const retryAfter = response.headers.get('retry-after');
      const retryInfo = retryAfter && /^\d+$/.test(retryAfter)
        ? `${retryAfter} detik`
        : retryAfter;
      return new PostalCodeServiceError(
        'rate-limited',
        `Direktori kode pos membatasi permintaan (HTTP 429).${retryInfo ? ` Coba lagi setelah ${retryInfo}.` : ' Coba beberapa saat lagi.'}`
      );
    }
    if (response.status >= 500) {
      return new PostalCodeServiceError('server-error', `Server direktori kode pos bermasalah (HTTP ${response.status}).`);
    }
    return new PostalCodeServiceError('server-error', `Direktori kode pos merespons HTTP ${response.status}.`);
  }

  private combinedError(
    subject: string,
    primaryError: unknown,
    fallbackError: unknown
  ): PostalCodeServiceError {
    const details = [primaryError, fallbackError]
      .filter((error): error is Error => error instanceof Error)
      .map((error) => error.message);
    return new PostalCodeServiceError(
      'source-unavailable',
      `Gagal mencari ${subject} pada direktori utama maupun cadangan. ${details.join(' ')}`
    );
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

export const postalCodeService = new PostalCodeService();
