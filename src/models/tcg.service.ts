import { config } from '../config/index.js';

const API_BASE_URL = 'https://api.apitcg.com/api';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

const TCG_ALIASES: Readonly<Record<string, string>> = {
  op: 'one-piece',
  onepiece: 'one-piece',
  'one-piece': 'one-piece',
  pkmn: 'pokemon',
  pokemon: 'pokemon',
  ygo: 'yugioh',
  yugioh: 'yugioh',
  mtg: 'magic',
  magic: 'magic',
  digimon: 'digimon',
  naruto: 'naruto-card-game',
  'naruto-card-game': 'naruto-card-game',
  dbs: 'dragon-ball-super-fusion-world',
  'dragon-ball-super-fusion-world': 'dragon-ball-super-fusion-world',
  gundam: 'gundam',
  lorcana: 'lorcana',
  vanguard: 'cardfight-vanguard',
  'cardfight-vanguard': 'cardfight-vanguard',
  fab: 'flesh-and-blood',
  'flesh-and-blood': 'flesh-and-blood',
  hololive: 'hololive',
  union: 'union-arena',
  'union-arena': 'union-arena',
};

export type TcgServiceErrorCode = 'missing-api-key' | 'unauthorized' | 'not-found' | 'rate-limit';

export class TcgServiceError extends Error {
  constructor(readonly code: TcgServiceErrorCode, message: string) {
    super(message);
    this.name = 'TcgServiceError';
  }
}

export interface TcgServiceOptions {
  apiKey?: string;
  fetcher?: typeof fetch;
  now?: () => number;
}

export interface TcgSummary {
  name: string;
  slug: string;
}

export interface TcgSet {
  id: string;
  name: string;
  code: string;
  releaseDate: string;
}

export interface TcgPriceVariant {
  printing: string;
  low: number | null;
  mid: number | null;
  high: number | null;
  market: number | null;
}

export interface TcgProduct {
  id: string;
  name: string;
  code: string;
  type: string;
  tcgName: string;
  setName: string;
  prices: TcgPriceVariant[];
  imageUrl: string | null;
  isSilhouette: boolean;
}

export interface TcgProductDetail extends TcgProduct {
  attributes: Record<string, unknown>;
}

export interface TcgPriceHistoryEntry {
  date: string;
  printing: string;
  market: number | null;
  mid: number | null;
}

interface CachedValue<T> {
  value: T;
  expiresAt: number;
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

function unwrapCollection(payload: unknown, keys: readonly string[]): unknown[] {
  if (Array.isArray(payload)) return payload;
  if (!isRecord(payload)) return [];
  for (const key of keys) {
    if (Array.isArray(payload[key])) return payload[key];
  }
  for (const key of ['data', 'result', 'response']) {
    if (payload[key] !== undefined) {
      const nested = unwrapCollection(payload[key], keys);
      if (nested.length > 0) return nested;
    }
  }
  return [];
}

function unwrapRecord(payload: unknown): Record<string, unknown> | null {
  if (!isRecord(payload)) return null;
  for (const key of ['data', 'product', 'result']) {
    if (isRecord(payload[key])) return unwrapRecord(payload[key]) || payload[key] as Record<string, unknown>;
  }
  return payload;
}

function nestedName(value: unknown): string {
  if (typeof value === 'string') return value;
  return isRecord(value) ? asString(value.name) : '';
}

function normalizePriceVariants(value: unknown): TcgPriceVariant[] {
  if (!isRecord(value) && !Array.isArray(value)) return [];
  const entries: Array<[string, unknown]> = Array.isArray(value)
    ? value.map((entry, index) => [String(index), entry])
    : Object.entries(value);
  const variants = entries.flatMap(([label, candidate]) => {
    if (!isRecord(candidate)) return [];
    const hasPrice = ['low', 'mid', 'high', 'market'].some((key) => key in candidate);
    if (!hasPrice) {
      return Object.entries(candidate).flatMap(([printing, prices]) =>
        isRecord(prices) && ['low', 'mid', 'high', 'market'].some((key) => key in prices)
          ? [toPriceVariant(printing, prices)]
          : []
      );
    }
    return [toPriceVariant(
      asString(candidate.printing) || (label === '0' ? 'Normal' : label),
      candidate
    )];
  });
  return variants;
}

function toPriceVariant(printing: string, value: Record<string, unknown>): TcgPriceVariant {
  return {
    printing,
    low: asNumber(value.low),
    mid: asNumber(value.mid),
    high: asNumber(value.high),
    market: asNumber(value.market),
  };
}

function imageFromProduct(product: Record<string, unknown>): { url: string | null; silhouette: boolean } {
  const images = Array.isArray(product.images) ? product.images : [];
  const image = images.find(isRecord);
  const url = image
    ? asString(image.large) || asString(image.medium) || null
    : null;
  return { url, silhouette: Boolean(url?.includes('/api/silhouettes/')) };
}

function parseProduct(payload: unknown): TcgProduct {
  const product = unwrapRecord(payload);
  if (!product) throw new Error('Respons produk API TCG tidak memiliki format yang dikenali.');
  const rawId = product._id ?? product.id;
  if (rawId === undefined || typeof product.name !== 'string') {
    throw new Error('Respons produk API TCG tidak memiliki ID atau nama.');
  }
  const markets = isRecord(product.markets) ? product.markets : {};
  const tcgplayer = isRecord(markets.tcgplayer) ? markets.tcgplayer : {};
  const image = imageFromProduct(product);
  return {
    id: asString(rawId),
    name: product.name,
    code: asString(product.code),
    type: asString(product.type),
    tcgName: nestedName(product.tcg),
    setName: nestedName(product.set),
    prices: normalizePriceVariants(tcgplayer.prices),
    imageUrl: image.url,
    isSilhouette: image.silhouette,
  };
}

export function normalizeTcgSlug(input: string): string | null {
  const normalized = input.trim().toLowerCase().replace(/[\s_]+/g, '-').replace(/-+/g, '-');
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(normalized)) return null;
  return Object.prototype.hasOwnProperty.call(TCG_ALIASES, normalized)
    ? TCG_ALIASES[normalized]!
    : normalized;
}

export function isKnownTcgAlias(input: string): boolean {
  const normalized = input.trim().toLowerCase().replace(/[\s_]+/g, '-').replace(/-+/g, '-');
  return Object.prototype.hasOwnProperty.call(TCG_ALIASES, normalized);
}

export class TcgService {
  private readonly apiKey: string;
  private readonly fetcher: typeof fetch;
  private readonly now: () => number;
  private readonly cache = new Map<string, CachedValue<unknown>>();

  constructor({
    apiKey = config.apitcgApiKey,
    fetcher = fetch,
    now = Date.now,
  }: TcgServiceOptions = {}) {
    this.apiKey = apiKey.trim();
    this.fetcher = fetcher;
    this.now = now;
  }

  async getTcgs(): Promise<TcgSummary[]> {
    return this.cached('tcgs', async () => {
      const payload = await this.requestJson('/tcgs', 'daftar TCG');
      return unwrapCollection(payload, ['tcgs', 'items']).flatMap((entry: unknown) => {
        if (!isRecord(entry) || typeof entry.name !== 'string') return [];
        const slug = asString(entry.slug) || asString(entry._id);
        return slug ? [{ name: entry.name, slug }] : [];
      });
    });
  }

  async getSets(tcgInput: string): Promise<TcgSet[]> {
    const tcgSlug = normalizeTcgSlug(tcgInput);
    if (!tcgSlug) throw new Error('Slug TCG tidak valid.');
    return this.cached(`sets:${tcgSlug}`, async () => {
      const payload = await this.requestJson(`/${encodeURIComponent(tcgSlug)}/sets`, 'daftar set');
      return unwrapCollection(payload, ['sets', 'items']).flatMap((entry: unknown) => {
        if (!isRecord(entry)) return [];
        const id = asString(entry._id ?? entry.id);
        const name = asString(entry.name);
        if (!id || !name) return [];
        return [{
          id,
          name,
          code: asString(entry.code),
          releaseDate: asString(entry.release_date ?? entry.releaseDate),
        }];
      });
    });
  }

  async searchProducts(params: {
    tcg?: string;
    query: string;
    type?: 'card' | 'sealed';
  }): Promise<TcgProduct[]> {
    const query = params.query.trim();
    if (!query) throw new Error('Masukkan nama atau kode kartu yang ingin dicari.');
    const tcgSlug = params.tcg ? normalizeTcgSlug(params.tcg) : undefined;
    if (params.tcg && !tcgSlug) throw new Error('Slug TCG tidak valid.');
    const codeQuery = /^[a-z0-9]+(?:-[a-z0-9]+)+$/i.test(query);
    const cacheKey = `products:${tcgSlug || '*'}:${params.type || '*'}:${codeQuery ? 'code' : 'name'}:${query.toLowerCase()}`;

    return this.cached(cacheKey, async () => {
      const url = new URL(`${API_BASE_URL}/products`);
      url.searchParams.set(codeQuery ? 'code' : 'name', query);
      if (!codeQuery) url.searchParams.set('limit', '5');
      if (tcgSlug) url.searchParams.set('tcg', tcgSlug);
      if (params.type) url.searchParams.set('type', params.type);
      const payload = await this.requestJson(`/products${url.search}`, 'pencarian produk');
      return unwrapCollection(payload, ['products', 'items']).map(parseProduct).slice(0, 5);
    });
  }

  async getProductDetail(productId: string | number): Promise<TcgProductDetail> {
    const id = String(productId).trim();
    if (!id || !/^[a-z0-9_-]+$/i.test(id)) throw new Error('ID produk tidak valid.');
    return this.cached(`detail:${id}`, async () => {
      const payload = await this.requestJson(`/products/${encodeURIComponent(id)}`, 'detail produk');
      const product = parseProduct(payload);
      const record = unwrapRecord(payload);
      const attributes = record && isRecord(record.attributes) ? record.attributes : {};
      const markets = record && isRecord(record.markets) ? record.markets : {};
      const tcgplayer = isRecord(markets.tcgplayer) ? markets.tcgplayer : {};
      const printings = normalizePriceVariants(tcgplayer.printings);
      return {
        ...product,
        prices: printings.length > 0 ? printings : product.prices,
        attributes,
      };
    });
  }

  async getPriceHistory(productId: string | number): Promise<TcgPriceHistoryEntry[]> {
    const id = String(productId).trim();
    if (!id || !/^[a-z0-9_-]+$/i.test(id)) throw new Error('ID produk tidak valid.');
    return this.cached(`history:${id}`, async () => {
      const payload = await this.requestJson(`/history-prices/${encodeURIComponent(id)}`, 'riwayat harga');
      return unwrapCollection(payload, ['history', 'prices', 'items']).flatMap((entry: unknown) => {
        if (!isRecord(entry)) return [];
        const date = asString(entry.date ?? entry.created_at ?? entry.timestamp);
        if (!date) return [];
        return [{
          date,
          printing: asString(entry.printing) || 'Normal',
          market: asNumber(entry.market),
          mid: asNumber(entry.mid),
        }];
      }).slice(-10);
    });
  }

  private async requestJson(path: string, resource: string): Promise<unknown> {
    if (!this.apiKey) {
      throw new TcgServiceError(
        'missing-api-key',
        'APITCG_API_KEY belum diisi. Daftar gratis di https://apitcg.com/register lalu tambahkan key ke .env.'
      );
    }
    const response = await this.fetcher(`${API_BASE_URL}${path}`, {
      headers: {
        Accept: 'application/json',
        'x-api-key': this.apiKey,
      },
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 401) {
      throw new TcgServiceError('unauthorized', 'APITCG_API_KEY tidak valid. Periksa kembali key di .env.');
    }
    if (response.status === 404) {
      throw new TcgServiceError('not-found', `Produk atau set "${resource}" tidak ditemukan.`);
    }
    if (response.status === 429) {
      throw new TcgServiceError(
        'rate-limit',
        'Kuota API TCG (1.000 request/bulan) atau batas request per menit tercapai. Coba lagi nanti.'
      );
    }
    if (!response.ok) {
      throw new Error(`API TCG merespons HTTP ${response.status} saat mengambil ${resource}.`);
    }
    return response.json() as Promise<unknown>;
  }

  private async cached<T>(key: string, load: () => Promise<T>): Promise<T> {
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > this.now()) return cached.value as T;
    if (cached) this.cache.delete(key);
    const value = await load();
    this.cache.set(key, { value, expiresAt: this.now() + CACHE_TTL_MS });
    return value;
  }
}

export const tcgService = new TcgService();
