const STEAM_API_URL = 'https://api.steampowered.com';
const STEAM_STORE_URL = 'https://store.steampowered.com/api';
const CACHE_TTL_MS = 3 * 60 * 1000;

export type SteamServiceErrorCode = 'not-found' | 'rate-limit';

export class SteamServiceError extends Error {
  constructor(readonly code: SteamServiceErrorCode, message: string) {
    super(message);
    this.name = 'SteamServiceError';
  }
}

export interface SteamSearchGame {
  appId: number;
  name: string;
  isFree: boolean;
  priceIdr: number | null;
  initialPriceIdr: number | null;
  discountPercent: number;
}

export interface SteamAppInfo {
  appId: number;
  name: string;
  isFree: boolean;
  developers: string[];
  genres: string[];
  initialPriceIdr: number | null;
  finalPriceIdr: number | null;
  initialPriceFormatted: string | null;
  finalPriceFormatted: string | null;
  discountPercent: number;
  currentPlayers: number;
}

export interface SteamFeaturedSpecial {
  appId: number;
  name: string;
  discountPercent: number;
  originalPriceIdr: number;
  finalPriceIdr: number;
}

export interface SteamServiceOptions {
  fetcher?: typeof fetch;
  now?: () => number;
}

interface CachedValue<T> {
  value: T;
  expiresAt: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toIdrPrice(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return value / 100;
}

export class SteamService {
  private readonly fetcher: typeof fetch;
  private readonly now: () => number;
  private readonly searchCache = new Map<string, CachedValue<SteamSearchGame[]>>();
  private readonly appCache = new Map<number, CachedValue<SteamAppInfo>>();
  private specialsCache: CachedValue<SteamFeaturedSpecial[]> | null = null;

  constructor({ fetcher = fetch, now = Date.now }: SteamServiceOptions = {}) {
    this.fetcher = fetcher;
    this.now = now;
  }

  async searchGames(query: string): Promise<SteamSearchGame[]> {
    const term = query.trim();
    if (!term) throw new Error('Masukkan nama game yang ingin dicari.');

    const cacheKey = term.toLocaleLowerCase('id-ID');
    const cached = this.getCached(this.searchCache, cacheKey);
    if (cached) return cached;

    const url = new URL(`${STEAM_STORE_URL}/storesearch/`);
    url.searchParams.set('term', term);
    url.searchParams.set('l', 'indonesian');
    url.searchParams.set('cc', 'ID');
    const payload = await this.requestJson(url.toString(), 'pencarian game');
    if (!isRecord(payload) || !Array.isArray(payload.items)) {
      throw new Error('Respons pencarian Steam Store tidak memiliki format yang dikenali.');
    }

    const games = payload.items.flatMap((item: unknown) => {
      if (!isRecord(item) || typeof item.id !== 'number' ||
        !Number.isSafeInteger(item.id) || typeof item.name !== 'string') {
        return [];
      }
      const price = isRecord(item.price) ? item.price : null;
      const isFree = price === null;
      return [{
        appId: item.id,
        name: item.name,
        isFree,
        priceIdr: isFree ? null : toIdrPrice(price.final),
        initialPriceIdr: isFree ? null : toIdrPrice(price.initial),
        discountPercent: price && typeof price.discount_percent === 'number'
          ? price.discount_percent
          : 0,
      }];
    }).slice(0, 5);
    this.setCached(this.searchCache, cacheKey, games);
    return games;
  }

  async getAppInfo(appId: number): Promise<SteamAppInfo> {
    if (!Number.isSafeInteger(appId) || appId <= 0) {
      throw new Error('App ID harus berupa bilangan bulat positif, contoh: .steam 730.');
    }

    const cached = this.getCached(this.appCache, appId);
    if (cached) return cached;

    const [playersPayload, storePayload] = await Promise.all([
      this.requestJson(
        `${STEAM_API_URL}/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid=${appId}`,
        'jumlah pemain'
      ),
      this.requestJson(
        `${STEAM_STORE_URL}/appdetails?appids=${appId}&cc=id&l=indonesian`,
        'informasi game'
      ),
    ]);
    const appEnvelope = isRecord(storePayload) ? storePayload[String(appId)] : undefined;
    if (!isRecord(appEnvelope) || appEnvelope.success !== true || !isRecord(appEnvelope.data)) {
      throw new SteamServiceError('not-found', `Game dengan App ID ${appId} tidak ditemukan.`);
    }

    const data = appEnvelope.data;
    const playersResponse = isRecord(playersPayload) && isRecord(playersPayload.response)
      ? playersPayload.response
      : null;
    if (typeof data.name !== 'string' || typeof data.is_free !== 'boolean' ||
      typeof playersResponse?.player_count !== 'number' ||
      !Number.isFinite(playersResponse.player_count)) {
      throw new Error('Respons informasi game Steam tidak lengkap.');
    }

    const priceOverview = isRecord(data.price_overview) ? data.price_overview : null;
    const result: SteamAppInfo = {
      appId,
      name: data.name,
      isFree: data.is_free,
      developers: Array.isArray(data.developers)
        ? data.developers.filter((developer): developer is string => typeof developer === 'string')
        : [],
      genres: Array.isArray(data.genres)
        ? data.genres.flatMap((genre: unknown) =>
          isRecord(genre) && typeof genre.description === 'string' ? [genre.description] : []
        )
        : [],
      initialPriceIdr: data.is_free === true ? null : toIdrPrice(priceOverview?.initial),
      finalPriceIdr: data.is_free === true ? null : toIdrPrice(priceOverview?.final),
      initialPriceFormatted: typeof priceOverview?.initial_formatted === 'string'
        ? priceOverview.initial_formatted
        : null,
      finalPriceFormatted: typeof priceOverview?.final_formatted === 'string'
        ? priceOverview.final_formatted
        : null,
      discountPercent: typeof priceOverview?.discount_percent === 'number'
        ? priceOverview.discount_percent
        : 0,
      currentPlayers: playersResponse.player_count,
    };
    this.setCached(this.appCache, appId, result);
    return result;
  }

  async getFeaturedSpecials(): Promise<SteamFeaturedSpecial[]> {
    const cached = this.getCachedValue(this.specialsCache);
    if (cached) return cached;

    const payload = await this.requestJson(
      `${STEAM_STORE_URL}/featuredcategories?cc=id&l=indonesian`,
      'daftar diskon'
    );
    const specials = isRecord(payload) && isRecord(payload.specials) &&
      Array.isArray(payload.specials.items)
      ? payload.specials.items
      : null;
    if (!specials) {
      throw new Error('Respons diskon Steam Store tidak memiliki format yang dikenali.');
    }

    const result = specials.flatMap((item: unknown) => {
      if (!isRecord(item) || typeof item.id !== 'number' ||
        !Number.isSafeInteger(item.id) || typeof item.name !== 'string' ||
        typeof item.discount_percent !== 'number') {
        return [];
      }
      const originalPriceIdr = toIdrPrice(item.original_price);
      const finalPriceIdr = toIdrPrice(item.final_price);
      if (originalPriceIdr === null || finalPriceIdr === null) return [];
      return [{
        appId: item.id,
        name: item.name,
        discountPercent: item.discount_percent,
        originalPriceIdr,
        finalPriceIdr,
      }];
    }).slice(0, 5);
    this.specialsCache = { value: result, expiresAt: this.now() + CACHE_TTL_MS };
    return result;
  }

  private async requestJson(url: string, resource: string): Promise<unknown> {
    const response = await this.fetcher(url, { signal: AbortSignal.timeout(10_000) });
    if (response.status === 429) {
      throw new SteamServiceError(
        'rate-limit',
        'Steam Store membatasi permintaan. Coba lagi beberapa saat lagi.'
      );
    }
    if (!response.ok) {
      throw new Error(`Steam Store API merespons HTTP ${response.status} saat mengambil ${resource}.`);
    }
    return response.json() as Promise<unknown>;
  }

  private getCached<K, V>(cache: Map<K, CachedValue<V>>, key: K): V | undefined {
    const cached = cache.get(key);
    if (!cached) return undefined;
    if (cached.expiresAt <= this.now()) {
      cache.delete(key);
      return undefined;
    }
    return cached.value;
  }

  private getCachedValue<T>(cached: CachedValue<T> | null): T | undefined {
    if (!cached) return undefined;
    if (cached.expiresAt <= this.now()) {
      this.specialsCache = null;
      return undefined;
    }
    return cached.value;
  }

  private setCached<K, V>(cache: Map<K, CachedValue<V>>, key: K, value: V): void {
    cache.set(key, { value, expiresAt: this.now() + CACHE_TTL_MS });
  }
}

export const steamService = new SteamService();
