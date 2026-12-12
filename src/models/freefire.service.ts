import { config } from '../config/index.js';

const API_BASE_URL = 'https://developers.freefirecommunity.com/api/v1';
const USER_AGENT = 'StickeraudioCompanion/1.0 (+https://github.com/7Sensei)';
const STANDARD_CACHE_TTL_MS = 15 * 60 * 1000;
const CRAFTLAND_CACHE_TTL_MS = 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 10_000;

export type FreeFireRegion = 'sg' | 'ind' | 'br';
export type FreeFireRegionInput = FreeFireRegion | 'id';

export type FreeFireApiErrorCode =
  | 'AUTH_001'
  | 'AUTH_002'
  | 'AUTH_003'
  | 'AUTH_004'
  | 'FW_001'
  | 'FW_002'
  | 'FW_003'
  | 'FW_004'
  | 'RATE_001'
  | 'QUOTA_001'
  | 'PARAM_001'
  | 'RES_001'
  | 'SYS_001'
  | 'SYS_002'
  | 'SYS_003';

export type FreeFireServiceErrorCode =
  | FreeFireApiErrorCode
  | 'invalid-uid'
  | 'invalid-region'
  | 'invalid-code'
  | 'network-error'
  | 'invalid-response'
  | 'api-error'
  | 'http-error';

export interface FreeFireServiceOptions {
  apiKey?: string;
  fetcher?: typeof fetch;
  now?: () => number;
}

export interface FreeFireBasicInfo {
  accountId: string;
  nickname: string;
  level: number | null;
  rank: number | null;
  maxRank: number | null;
  csRank: number | null;
  csMaxRank: number | null;
  rankingPoints: number | null;
  region: string;
  liked: number | null;
  title: string;
  badgeId: string;
  bannerId: string;
}

export interface FreeFireClanBasicInfo {
  clanId: string;
  clanName: string;
  clanLevel: number | null;
  memberNum: number | null;
  capacity: number | null;
}

export interface FreeFirePetInfo {
  id: string;
  skinId: string;
  selectedSkillId: string;
  level: number | null;
  exp: number | null;
  isSelected: boolean | null;
}

export interface FreeFirePlayerInfo {
  basicInfo: FreeFireBasicInfo;
  clanBasicInfo: FreeFireClanBasicInfo | null;
  petInfo: FreeFirePetInfo | null;
  creditScoreInfo: { creditScore: number | null } | null;
  socialInfo: { signature: string } | null;
}

export interface FreeFireModeStats {
  gamesPlayed: number | null;
  wins: number | null;
  kills: number | null;
  deaths: number | null;
  headshots: number | null;
  top3: number | null;
  top5: number | null;
  top10: number | null;
  kdRatio: number | null;
}

export interface FreeFirePlayerStats {
  brCareer_solo: FreeFireModeStats;
  brCareer_duo: FreeFireModeStats;
  brCareer_squad: FreeFireModeStats;
}

export interface FreeFireBanStatus {
  isBanned: boolean;
  period: number | string | null;
  status: string;
}

export interface FreeFireWishlistItem {
  id: string | null;
  name: string;
  type: string;
  imageUrl: string | null;
}

export type FreeFireCraftlandMap = Record<string, unknown>;

interface CacheEntry {
  value: unknown;
  expiresAt: number;
}

const API_ERROR_MESSAGES: Record<FreeFireApiErrorCode, string> = {
  AUTH_001: 'FREEFIRE_API_KEY belum diisi. Tambahkan API key dari https://developers.freefirecommunity.com ke file .env.',
  AUTH_002: 'API key Free Fire tidak valid. Periksa FREEFIRE_API_KEY di file .env.',
  AUTH_003: 'API key Free Fire sedang nonaktif. Periksa status key di developer platform.',
  AUTH_004: 'API key Free Fire sudah kedaluwarsa. Perbarui key di developer platform.',
  FW_001: 'Permintaan ditolak karena User-Agent aplikasi tidak valid menurut dokumentasi API.',
  FW_002: 'Permintaan ditolak oleh firewall API. Pastikan User-Agent aplikasi mengikuti dokumentasi resmi.',
  FW_003: 'Permintaan ditolak oleh firewall API. Periksa kompatibilitas User-Agent aplikasi.',
  FW_004: 'Batas permintaan firewall API tercapai.',
  RATE_001: 'Batas frekuensi permintaan API Free Fire tercapai.',
  QUOTA_001: 'Kuota bulanan API Free Fire sudah habis. Periksa paket dan pemakaian di developer platform.',
  PARAM_001: 'Parameter permintaan Free Fire tidak valid.',
  RES_001: 'Data pemain atau resource Free Fire tidak ditemukan.',
  SYS_001: 'API Free Fire mengalami gangguan internal.',
  SYS_002: 'Penyedia data Free Fire sedang tidak tersedia.',
  SYS_003: 'Penyedia data Free Fire terlalu lama merespons.',
};

const API_ERROR_CODES = new Set<string>(Object.keys(API_ERROR_MESSAGES));

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asRecord(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

function asString(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

function asNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function firstValue(record: Record<string, unknown>, keys: readonly string[]): unknown {
  for (const key of keys) {
    if (record[key] !== undefined && record[key] !== null) return record[key];
  }
  const entries = Object.entries(record);
  for (const key of keys) {
    const match = entries.find(([entryKey]) => entryKey.toLowerCase() === key.toLowerCase());
    if (match && match[1] !== undefined && match[1] !== null) return match[1];
  }
  return undefined;
}

function asNullableString(value: unknown): string | null {
  const parsed = asString(value);
  return parsed || null;
}

function asBoolean(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value;
  if (value === 1 || value === '1' || value === 'true') return true;
  if (value === 0 || value === '0' || value === 'false') return false;
  return null;
}

function unwrapData(payload: unknown): Record<string, unknown> {
  const root = asRecord(payload);
  return isRecord(root.data) ? root.data : root;
}

function normalizePlayerInfo(
  payload: unknown,
  uid: string,
  region: FreeFireRegion
): FreeFirePlayerInfo {
  const root = unwrapData(payload);
  if (!isRecord(root.basicInfo)) {
    throw new FreeFireServiceError('invalid-response', 'Respons profil tidak menyertakan basicInfo.');
  }
  const basic = root.basicInfo;
  const clan = isRecord(root.clanBasicInfo) ? root.clanBasicInfo : null;
  const pet = isRecord(root.petInfo) ? root.petInfo : null;
  const credit = isRecord(root.creditScoreInfo) ? root.creditScoreInfo : null;
  const social = isRecord(root.socialInfo) ? root.socialInfo : null;

  return {
    basicInfo: {
      accountId: asString(basic.accountId) || uid,
      nickname: asString(basic.nickname),
      level: asNumber(basic.level),
      rank: asNumber(basic.rank),
      maxRank: asNumber(basic.maxRank),
      csRank: asNumber(basic.csRank),
      csMaxRank: asNumber(basic.csMaxRank),
      rankingPoints: asNumber(basic.rankingPoints),
      region: asString(basic.region) || region.toUpperCase(),
      liked: asNumber(basic.liked),
      title: asString(basic.title),
      badgeId: asString(basic.badgeId),
      bannerId: asString(basic.bannerId),
    },
    clanBasicInfo: clan
      ? {
        clanId: asString(firstValue(clan, ['clanId', 'id'])),
        clanName: asString(firstValue(clan, ['clanName', 'name'])),
        clanLevel: asNumber(clan.clanLevel),
        memberNum: asNumber(clan.memberNum),
        capacity: asNumber(clan.capacity),
      }
      : null,
    petInfo: pet
      ? {
        id: asString(firstValue(pet, ['id', 'petId'])),
        skinId: asString(pet.skinId),
        selectedSkillId: asString(pet.selectedSkillId),
        level: asNumber(pet.level),
        exp: asNumber(pet.exp),
        isSelected: asBoolean(pet.isSelected),
      }
      : null,
    creditScoreInfo: credit
      ? { creditScore: asNumber(credit.creditScore) }
      : null,
    socialInfo: social
      ? { signature: asString(social.signature) }
      : null,
  };
}

const STAT_FIELDS = {
  gamesPlayed: ['gamesPlayed', 'games', 'matches', 'totalMatches', 'matchCount'],
  wins: ['wins', 'booyahs', 'booyah', 'winCount'],
  kills: ['kills', 'eliminations', 'totalKills', 'kill'],
  deaths: ['deaths', 'totalDeaths', 'deathCount'],
  headshots: ['headshots', 'headshotKills', 'headShotKills', 'headshotCount', 'headshotsCount'],
  top3: ['top3', 'top_3', 'top3Placements', 'top_3_count'],
  top5: ['top5', 'top_5', 'top5Placements', 'top_5_count'],
  top10: ['top10', 'top_10', 'top10Placements', 'top_10_count'],
} as const;

function normalizeModeStats(value: unknown): FreeFireModeStats {
  const source = asRecord(value);
  const gamesPlayed = asNumber(firstValue(source, STAT_FIELDS.gamesPlayed));
  const wins = asNumber(firstValue(source, STAT_FIELDS.wins));
  const kills = asNumber(firstValue(source, STAT_FIELDS.kills));
  const deaths = asNumber(firstValue(source, STAT_FIELDS.deaths));
  return {
    gamesPlayed,
    wins,
    kills,
    deaths,
    headshots: asNumber(firstValue(source, STAT_FIELDS.headshots)),
    top3: asNumber(firstValue(source, STAT_FIELDS.top3)),
    top5: asNumber(firstValue(source, STAT_FIELDS.top5)),
    top10: asNumber(firstValue(source, STAT_FIELDS.top10)),
    kdRatio: deaths !== null && deaths > 0 && kills !== null ? kills / deaths : null,
  };
}

function normalizeBanStatus(payload: unknown): FreeFireBanStatus {
  const root = asRecord(payload);
  const data = isRecord(root.data) ? root.data : root;
  const rawBanned = firstValue(data, ['is_banned']) ?? firstValue(root, ['is_banned']);
  const isBanned = asBoolean(rawBanned);
  if (isBanned === null) {
    throw new FreeFireServiceError('invalid-response', 'Respons ban check tidak menyertakan is_banned yang valid.');
  }
  const rawPeriod = firstValue(data, ['period']) ?? firstValue(root, ['period']);
  const period = typeof rawPeriod === 'string' || typeof rawPeriod === 'number'
    ? rawPeriod
    : null;
  return {
    isBanned,
    period,
    status: asString(root.status),
  };
}

function normalizeWishlist(payload: unknown): FreeFireWishlistItem[] {
  const root = asRecord(payload);
  const data = isRecord(root.data) ? root.data : root;
  const rawItems = Array.isArray(data.wishlist_items)
    ? data.wishlist_items
    : Array.isArray(root.wishlist_items)
      ? root.wishlist_items
      : Array.isArray(data.items)
        ? data.items
        : Array.isArray(root.data)
          ? root.data
          : null;
  if (!rawItems) {
    throw new FreeFireServiceError('invalid-response', 'Respons wishlist tidak menyertakan daftar item.');
  }
  return rawItems.map((entry, index) => {
    if (typeof entry === 'string' || typeof entry === 'number') {
      const value = String(entry);
      return { id: value, name: value, type: '', imageUrl: null };
    }
    const item = asRecord(entry);
    const id = asNullableString(firstValue(item, [
      'id', 'itemId', 'itemID', 'item_id', 'wishItemId',
    ]));
    const name = asString(firstValue(item, [
      'name', 'itemName', 'item_name', 'title', 'item',
    ])) || id || `Item ${index + 1}`;
    const rawImage = firstValue(item, ['imageUrl', 'image_url', 'icon', 'thumbnail', 'image']);
    const image = typeof rawImage === 'string'
      ? rawImage
      : isRecord(rawImage)
        ? asString(firstValue(rawImage, ['url', 'large', 'medium']))
        : '';
    return {
      id,
      name,
      type: asString(firstValue(item, ['type', 'itemType', 'item_type', 'rarity'])),
      imageUrl: image || null,
    };
  });
}

function normalizeCraftlandMap(payload: unknown): FreeFireCraftlandMap {
  const root = asRecord(payload);
  const data = isRecord(root.data) ? root.data : root;
  if (isRecord(data.map_info)) return data.map_info;
  if (isRecord(root.map_info)) return root.map_info;
  if (isRecord(data.mapInfo)) return data.mapInfo;
  if (!isRecord(root.data) || Object.keys(data).length === 0) {
    throw new FreeFireServiceError('invalid-response', 'Respons Craftland tidak menyertakan detail map.');
  }
  return data;
}

export class FreeFireServiceError extends Error {
  constructor(
    readonly code: FreeFireServiceErrorCode,
    message: string,
    readonly requestId?: string
  ) {
    super(message);
    this.name = 'FreeFireServiceError';
  }
}

export class FreeFireService {
  private readonly apiKey: string;
  private readonly fetcher: typeof fetch;
  private readonly now: () => number;
  private readonly cache = new Map<string, CacheEntry>();
  private readonly pending = new Map<string, Promise<unknown>>();

  constructor({
    apiKey = config.freefireApiKey,
    fetcher = fetch,
    now = Date.now,
  }: FreeFireServiceOptions = {}) {
    this.apiKey = apiKey.trim();
    this.fetcher = fetcher;
    this.now = now;
  }

  async getPlayerInfo(
    uid: string,
    region: FreeFireRegionInput = 'sg'
  ): Promise<FreeFirePlayerInfo> {
    const playerId = this.validateUid(uid);
    const normalizedRegion = this.normalizeRegion(region);
    const payload = await this.requestJson(
      '/info',
      { region: normalizedRegion, uid: playerId },
      STANDARD_CACHE_TTL_MS
    );
    return normalizePlayerInfo(payload, playerId, normalizedRegion);
  }

  async getPlayerStats(
    uid: string,
    region: FreeFireRegionInput = 'sg'
  ): Promise<FreeFirePlayerStats> {
    const playerId = this.validateUid(uid);
    const normalizedRegion = this.normalizeRegion(region);
    const payload = await this.requestJson(
      '/stats',
      { region: normalizedRegion, uid: playerId },
      STANDARD_CACHE_TTL_MS
    );
    const root = unwrapData(payload);
    return {
      brCareer_solo: normalizeModeStats(root.brCareer_solo),
      brCareer_duo: normalizeModeStats(root.brCareer_duo),
      brCareer_squad: normalizeModeStats(root.brCareer_squad),
    };
  }

  async checkBanStatus(uid: string): Promise<FreeFireBanStatus> {
    const playerId = this.validateUid(uid);
    const payload = await this.requestJson(
      '/bancheck',
      { uid: playerId, lang: 'en' },
      STANDARD_CACHE_TTL_MS
    );
    return normalizeBanStatus(payload);
  }

  async getPlayerWishlist(
    uid: string,
    region: FreeFireRegionInput = 'sg'
  ): Promise<FreeFireWishlistItem[]> {
    const playerId = this.validateUid(uid);
    const normalizedRegion = this.normalizeRegion(region);
    const payload = await this.requestJson(
      '/wishlist',
      { region: normalizedRegion, uid: playerId },
      STANDARD_CACHE_TTL_MS
    );
    return normalizeWishlist(payload);
  }

  async getCraftlandMap(
    code: string,
    region: FreeFireRegionInput = 'sg'
  ): Promise<FreeFireCraftlandMap> {
    const mapCode = code.trim();
    if (!mapCode) {
      throw new FreeFireServiceError('invalid-code', 'Masukkan kode map Craftland.');
    }
    const normalizedRegion = this.normalizeRegion(region);
    const payload = await this.requestJson(
      '/craftland',
      { region: normalizedRegion, code: mapCode },
      CRAFTLAND_CACHE_TTL_MS
    );
    return normalizeCraftlandMap(payload);
  }

  private validateUid(uid: string): string {
    const playerId = uid.trim();
    if (!/^\d{5,15}$/.test(playerId)) {
      throw new FreeFireServiceError('invalid-uid', 'UID harus berupa 5 sampai 15 digit angka.');
    }
    return playerId;
  }

  private normalizeRegion(region: FreeFireRegionInput | string): FreeFireRegion {
    const normalized = region.trim().toLowerCase();
    if (normalized === 'id') return 'sg';
    if (normalized === 'sg' || normalized === 'ind' || normalized === 'br') return normalized;
    throw new FreeFireServiceError('invalid-region', 'Server harus sg, ind, atau br (id otomatis memakai sg).');
  }

  private async requestJson(
    endpoint: string,
    params: Record<string, string>,
    ttlMs: number
  ): Promise<unknown> {
    if (!this.apiKey) {
      throw new FreeFireServiceError(
        'AUTH_001',
        API_ERROR_MESSAGES.AUTH_001
      );
    }
    const url = new URL(`${API_BASE_URL}${endpoint}`);
    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(key, value);
    }
    const requestUrl = url.toString();
    return this.cached(requestUrl, ttlMs, async () => {
      let response: Response;
      try {
        response = await this.fetcher(requestUrl, {
          headers: {
            Accept: 'application/json',
            'x-api-key': this.apiKey,
            'User-Agent': USER_AGENT,
          },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
      } catch (error) {
        throw new FreeFireServiceError(
          'network-error',
          'Tidak dapat menghubungi Free Fire Community API. Periksa koneksi lalu coba lagi.'
        );
      }

      let payload: unknown = null;
      try {
        payload = await response.json() as unknown;
      } catch (error) {
        if (response.ok) {
          throw new FreeFireServiceError(
            'invalid-response',
            'Respons Free Fire Community API bukan JSON yang valid.'
          );
        }
      }

      const apiCode = this.readApiErrorCode(payload);
      if (apiCode) {
        throw this.apiError(apiCode, response, payload);
      }
      if (!response.ok) {
        throw this.httpError(response, payload);
      }
      if (!isRecord(payload) && !Array.isArray(payload)) {
        throw new FreeFireServiceError(
          'invalid-response',
          'Format respons Free Fire Community API tidak dikenali.'
        );
      }
      const root = asRecord(payload);
      if (root.success === false) {
        const message = asString(root.message) || asString(root.error) ||
          'Free Fire Community API menolak permintaan tanpa kode error.';
        throw new FreeFireServiceError('api-error', message);
      }
      return payload;
    });
  }

  private readApiErrorCode(payload: unknown): FreeFireApiErrorCode | null {
    const root = asRecord(payload);
    const nestedError = asRecord(root.error);
    const data = asRecord(root.data);
    const nestedDataError = asRecord(data.error);
    const code = asString(
      root.code ?? nestedError.code ?? nestedDataError.code ?? data.code ?? root.error_code ??
        (typeof root.error === 'string' ? root.error : '')
    ).toUpperCase();
    return API_ERROR_CODES.has(code) ? code as FreeFireApiErrorCode : null;
  }

  private apiError(
    code: FreeFireApiErrorCode,
    response: Response,
    payload: unknown
  ): FreeFireServiceError {
    const root = asRecord(payload);
    const data = asRecord(root.data);
    const retryAfter = response.headers.get('retry-after') ||
      asString(root.retryAfter ?? data.retryAfter);
    const retry = retryAfter
      ? ` Coba lagi setelah ${retryAfter} detik.`
      : '';
    const requestId = asString(root.requestId ?? data.requestId) || undefined;
    const message = `${API_ERROR_MESSAGES[code]}${
      code === 'RATE_001' || code === 'FW_004' ? retry : ''
    }${requestId && code.startsWith('SYS_') ? ` ID permintaan: ${requestId}.` : ''}`;
    return new FreeFireServiceError(code, message, requestId);
  }

  private httpError(response: Response, payload: unknown): FreeFireServiceError {
    const root = asRecord(payload);
    const requestId = asString(root.requestId) || undefined;
    if (response.status === 401) {
      return new FreeFireServiceError('AUTH_002', API_ERROR_MESSAGES.AUTH_002);
    }
    if (response.status === 403) {
      return new FreeFireServiceError(
        'http-error',
        'Akses API ditolak (HTTP 403). Periksa User-Agent resmi aplikasi dan status API key.'
      );
    }
    if (response.status === 429) {
      return this.apiError('RATE_001', response, payload);
    }
    if (response.status === 400) {
      return new FreeFireServiceError('PARAM_001', API_ERROR_MESSAGES.PARAM_001);
    }
    if (response.status === 404) {
      return new FreeFireServiceError('RES_001', API_ERROR_MESSAGES.RES_001);
    }
    if (response.status === 502) {
      return this.apiError('SYS_002', response, payload);
    }
    if (response.status === 504) {
      return this.apiError('SYS_003', response, payload);
    }
    if (response.status >= 500) {
      return this.apiError('SYS_001', response, payload);
    }
    return new FreeFireServiceError(
      'http-error',
      `Free Fire Community API merespons HTTP ${response.status}.${requestId ? ` ID permintaan: ${requestId}.` : ''}`,
      requestId
    );
  }

  private async cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
    const entry = this.cache.get(key);
    if (entry && entry.expiresAt > this.now()) return entry.value as T;
    if (entry) this.cache.delete(key);
    const pending = this.pending.get(key);
    if (pending) return pending as Promise<T>;

    const promise = load()
      .then((value) => {
        this.cache.set(key, { value, expiresAt: this.now() + ttlMs });
        return value;
      })
      .finally(() => this.pending.delete(key));
    this.pending.set(key, promise);
    return promise;
  }
}

export const freeFireService = new FreeFireService();
