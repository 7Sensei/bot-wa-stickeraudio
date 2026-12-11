import { config } from '../config/index.js';

const API_BASE_URL = 'https://api.themoviedb.org/3';
const IMAGE_BASE_URL = 'https://image.tmdb.org/t/p/w342';
const CACHE_TTL_MS = 3 * 60 * 60 * 1000;
const DETAIL_APPEND_TO_RESPONSE = 'credits,videos,watch/providers';

export type TmdbMediaType = 'movie' | 'tv' | 'person';
export type TmdbTrendingCategory = 'trending' | 'now_playing' | 'upcoming' | 'on_the_air';
export type TmdbRecommendationType = 'movie' | 'tv';

export interface TmdbServiceOptions {
  apiKey?: string;
  fetcher?: typeof fetch;
  now?: () => number;
}

export interface TmdbMediaSummary {
  id: number;
  mediaType: TmdbMediaType;
  title: string;
  year: string;
  overview: string;
  voteAverage: number;
  popularity: number;
  imageUrl: string | null;
}

export interface TmdbProviderGroups {
  flatrate: string[];
  rent: string[];
  buy: string[];
}

export interface TmdbMovieDetail {
  id: number;
  title: string;
  originalTitle: string;
  releaseDate: string;
  runtime: number | null;
  voteAverage: number;
  voteCount: number;
  genres: string[];
  tagline: string;
  overview: string;
  budget: number;
  revenue: number;
  cast: string[];
  director: string | null;
  trailerUrl: string | null;
  providers: TmdbProviderGroups;
  posterUrl: string | null;
}

export interface TmdbTvDetail {
  id: number;
  title: string;
  originalTitle: string;
  firstAirDate: string;
  status: string;
  seasonCount: number;
  episodeCount: number;
  voteAverage: number;
  genres: string[];
  overview: string;
  cast: string[];
  trailerUrl: string | null;
  providers: TmdbProviderGroups;
  posterUrl: string | null;
}

export interface TmdbPersonWork {
  id: number;
  mediaType: 'movie' | 'tv';
  title: string;
  year: string;
  voteAverage: number;
  popularity: number;
}

export interface TmdbPersonDetail {
  id: number;
  name: string;
  knownForDepartment: string;
  birthday: string | null;
  placeOfBirth: string | null;
  biography: string;
  profileUrl: string | null;
  popularWorks: TmdbPersonWork[];
}

interface CachedPayload {
  value: unknown;
  expiresAt: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

function asNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function asPositiveId(value: unknown): number | null {
  const id = typeof value === 'number' ? value : Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function imageUrl(path: unknown): string | null {
  if (typeof path !== 'string' || !path.startsWith('/')) return null;
  return `${IMAGE_BASE_URL}${path}`;
}

function getMediaType(value: unknown): TmdbMediaType | null {
  return value === 'movie' || value === 'tv' || value === 'person' ? value : null;
}

function getTitle(value: Record<string, unknown>, mediaType: TmdbMediaType): string {
  if (mediaType === 'movie') return asString(value.title);
  return asString(value.name);
}

function getYear(value: Record<string, unknown>, mediaType: TmdbMediaType): string {
  const date = asString(mediaType === 'movie' ? value.release_date : value.first_air_date);
  return date.slice(0, 4);
}

function parseSummary(value: Record<string, unknown>, fallbackType?: TmdbMediaType): TmdbMediaSummary | null {
  const mediaType = getMediaType(value.media_type) || fallbackType;
  const id = asPositiveId(value.id);
  if (!mediaType || !id) return null;
  const title = getTitle(value, mediaType);
  if (!title) return null;
  return {
    id,
    mediaType,
    title,
    year: getYear(value, mediaType),
    overview: asString(value.overview),
    voteAverage: asNumber(value.vote_average),
    popularity: asNumber(value.popularity),
    imageUrl: imageUrl(mediaType === 'person' ? value.profile_path : value.poster_path),
  };
}

function parseProviders(value: unknown): TmdbProviderGroups {
  const root = isRecord(value) ? value : {};
  const results = isRecord(root.results) ? root.results : {};
  const indonesia = isRecord(results.ID) ? results.ID : {};
  const names = (key: 'flatrate' | 'rent' | 'buy') =>
    records(indonesia[key])
      .map((provider) => asString(provider.provider_name))
      .filter(Boolean);
  return {
    flatrate: names('flatrate'),
    rent: names('rent'),
    buy: names('buy'),
  };
}

function parseCast(value: unknown): string[] {
  return records(value)
    .slice(0, 5)
    .map((member) => asString(member.name))
    .filter(Boolean);
}

function parseTrailer(value: unknown): string | null {
  const videos = isRecord(value) ? records(value.results) : [];
  const trailer = videos
    .filter((video) => video.site === 'YouTube' && video.type === 'Trailer' && asString(video.key))
    .sort((left, right) => Number(right.official === true) - Number(left.official === true))[0];
  return trailer ? `https://www.youtube.com/watch?v=${encodeURIComponent(asString(trailer.key))}` : null;
}

function parseSummaryCollection(payload: unknown, limit: number, fallbackType?: TmdbMediaType): TmdbMediaSummary[] {
  const items = isRecord(payload) ? records(payload.results) : [];
  return items
    .map((item) => parseSummary(item, fallbackType))
    .filter((item): item is TmdbMediaSummary => item !== null)
    .slice(0, limit);
}

function parsePersonWorks(payload: unknown): TmdbPersonWork[] {
  const combined = isRecord(payload) && isRecord(payload.combined_credits)
    ? payload.combined_credits
    : {};
  const credits = [
    ...records(combined.cast),
    ...records(combined.crew),
  ].flatMap((credit): TmdbPersonWork[] => {
    const mediaType = getMediaType(credit.media_type);
    const id = asPositiveId(credit.id);
    if ((mediaType !== 'movie' && mediaType !== 'tv') || !id) return [];
    const title = getTitle(credit, mediaType);
    if (!title) return [];
    return [{
      id,
      mediaType,
      title,
      year: getYear(credit, mediaType),
      voteAverage: asNumber(credit.vote_average),
      popularity: asNumber(credit.popularity),
    }];
  });
  const unique = new Map<string, TmdbPersonWork>();
  for (const work of credits) {
    const key = `${work.mediaType}:${work.id}`;
    const current = unique.get(key);
    if (!current || work.popularity > current.popularity) unique.set(key, work);
  }
  return [...unique.values()]
    .sort((left, right) =>
      right.popularity - left.popularity || right.voteAverage - left.voteAverage
    )
    .slice(0, 5);
}

function requireRecord(payload: unknown, resource: string): Record<string, unknown> {
  if (!isRecord(payload)) throw new Error(`Respons detail ${resource} TMDB tidak dikenali.`);
  return payload;
}

function requirePositiveId(id: number, resource: string): void {
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new TmdbServiceError('not-found', `ID ${resource} TMDB tidak valid.`);
  }
}

export type TmdbServiceErrorCode = 'missing-api-key' | 'unauthorized' | 'not-found' | 'rate-limit';

export class TmdbServiceError extends Error {
  constructor(readonly code: TmdbServiceErrorCode, message: string) {
    super(message);
    this.name = 'TmdbServiceError';
  }
}

export class TmdbService {
  private readonly apiKey: string;
  private readonly fetcher: typeof fetch;
  private readonly now: () => number;
  private readonly cache = new Map<string, CachedPayload>();

  constructor({
    apiKey = config.tmdbApiKey,
    fetcher = fetch,
    now = Date.now,
  }: TmdbServiceOptions = {}) {
    this.apiKey = apiKey.trim();
    this.fetcher = fetcher;
    this.now = now;
  }

  async searchMulti(query: string): Promise<TmdbMediaSummary[]> {
    const normalizedQuery = query.trim();
    if (!normalizedQuery) throw new Error('Masukkan judul film, serial, atau nama orang yang dicari.');
    const payload = await this.requestJson('/search/multi', {
      query: normalizedQuery,
      language: 'id-ID',
      include_adult: 'false',
    });
    return parseSummaryCollection(payload, 6);
  }

  async getMovieDetail(movieId: number): Promise<TmdbMovieDetail> {
    requirePositiveId(movieId, 'film');
    let payload = await this.requestJson(`/movie/${movieId}`, {
      language: 'id-ID',
      append_to_response: DETAIL_APPEND_TO_RESPONSE,
    });
    let detail = requireRecord(payload, 'film');
    if (!asString(detail.overview).trim()) {
      const englishPayload = await this.requestJson(`/movie/${movieId}`, {
        language: 'en-US',
        append_to_response: DETAIL_APPEND_TO_RESPONSE,
      });
      const englishDetail = requireRecord(englishPayload, 'film');
      if (asString(englishDetail.overview).trim()) {
        detail = { ...detail, overview: englishDetail.overview };
      }
    }

    const credits = isRecord(detail.credits) ? detail.credits : {};
    const crew = records(credits.crew);
    const director = crew.find((member) => member.job === 'Director');
    return {
      id: movieId,
      title: asString(detail.title),
      originalTitle: asString(detail.original_title),
      releaseDate: asString(detail.release_date),
      runtime: typeof detail.runtime === 'number' && detail.runtime > 0 ? detail.runtime : null,
      voteAverage: asNumber(detail.vote_average),
      voteCount: asNumber(detail.vote_count),
      genres: records(detail.genres).map((genre) => asString(genre.name)).filter(Boolean),
      tagline: asString(detail.tagline),
      overview: asString(detail.overview),
      budget: asNumber(detail.budget),
      revenue: asNumber(detail.revenue),
      cast: parseCast(credits.cast),
      director: director ? asString(director.name) || null : null,
      trailerUrl: parseTrailer(detail.videos),
      providers: parseProviders(detail['watch/providers']),
      posterUrl: imageUrl(detail.poster_path),
    };
  }

  async getTvDetail(tvId: number): Promise<TmdbTvDetail> {
    requirePositiveId(tvId, 'serial');
    let payload = await this.requestJson(`/tv/${tvId}`, {
      language: 'id-ID',
      append_to_response: DETAIL_APPEND_TO_RESPONSE,
    });
    let detail = requireRecord(payload, 'serial');
    if (!asString(detail.overview).trim()) {
      const englishPayload = await this.requestJson(`/tv/${tvId}`, {
        language: 'en-US',
        append_to_response: DETAIL_APPEND_TO_RESPONSE,
      });
      const englishDetail = requireRecord(englishPayload, 'serial');
      if (asString(englishDetail.overview).trim()) {
        detail = { ...detail, overview: englishDetail.overview };
      }
    }

    const credits = isRecord(detail.credits) ? detail.credits : {};
    return {
      id: tvId,
      title: asString(detail.name),
      originalTitle: asString(detail.original_name),
      firstAirDate: asString(detail.first_air_date),
      status: asString(detail.status),
      seasonCount: asNumber(detail.number_of_seasons),
      episodeCount: asNumber(detail.number_of_episodes),
      voteAverage: asNumber(detail.vote_average),
      genres: records(detail.genres).map((genre) => asString(genre.name)).filter(Boolean),
      overview: asString(detail.overview),
      cast: parseCast(credits.cast),
      trailerUrl: parseTrailer(detail.videos),
      providers: parseProviders(detail['watch/providers']),
      posterUrl: imageUrl(detail.poster_path),
    };
  }

  async getPersonDetail(personId: number): Promise<TmdbPersonDetail> {
    requirePositiveId(personId, 'profil');
    const payload = await this.requestJson(`/person/${personId}`, {
      language: 'id-ID',
      append_to_response: 'combined_credits',
    });
    const detail = requireRecord(payload, 'profil');
    return {
      id: personId,
      name: asString(detail.name),
      knownForDepartment: asString(detail.known_for_department),
      birthday: asString(detail.birthday) || null,
      placeOfBirth: asString(detail.place_of_birth) || null,
      biography: asString(detail.biography),
      profileUrl: imageUrl(detail.profile_path),
      popularWorks: parsePersonWorks(detail),
    };
  }

  async getTrending(category: TmdbTrendingCategory): Promise<TmdbMediaSummary[]> {
    const endpoints: Record<TmdbTrendingCategory, {
      path: string;
      params: Record<string, string>;
      mediaType?: 'movie' | 'tv';
    }> = {
      trending: {
        path: '/trending/all/day',
        params: { language: 'id-ID' },
      },
      now_playing: {
        path: '/movie/now_playing',
        params: { language: 'id-ID', region: 'ID' },
        mediaType: 'movie',
      },
      upcoming: {
        path: '/movie/upcoming',
        params: { language: 'id-ID', region: 'ID' },
        mediaType: 'movie',
      },
      on_the_air: {
        path: '/tv/on_the_air',
        params: { language: 'id-ID' },
        mediaType: 'tv',
      },
    };
    const endpoint = endpoints[category];
    if (!endpoint) throw new Error('Kategori trending TMDB tidak dikenal.');
    const payload = await this.requestJson(endpoint.path, endpoint.params);
    return parseSummaryCollection(payload, 6, endpoint.mediaType);
  }

  async getRecommendations(
    mediaType: TmdbRecommendationType,
    id: number
  ): Promise<TmdbMediaSummary[]> {
    if (mediaType !== 'movie' && mediaType !== 'tv') {
      throw new Error('Tipe rekomendasi harus movie atau tv.');
    }
    requirePositiveId(id, 'rekomendasi');
    const payload = await this.requestJson(`/${mediaType}/${id}/recommendations`, {
      language: 'id-ID',
    });
    return parseSummaryCollection(payload, 5, mediaType);
  }

  private async requestJson(path: string, params: Record<string, string>): Promise<unknown> {
    if (!this.apiKey) {
      throw new TmdbServiceError(
        'missing-api-key',
        'TMDB_API_KEY belum diisi. Buat API key gratis di https://www.themoviedb.org/settings/api lalu tambahkan ke .env.'
      );
    }

    const cacheKey = `${path}?${new URLSearchParams(params).toString()}`;
    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > this.now()) return cached.value;
    if (cached) this.cache.delete(cacheKey);

    const url = new URL(`${API_BASE_URL}${path}`);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (this.apiKey.startsWith('eyJ')) {
      headers.Authorization = `Bearer ${this.apiKey}`;
    } else {
      url.searchParams.set('api_key', this.apiKey);
    }

    const response = await this.fetcher(url.toString(), {
      headers,
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 401) {
      throw new TmdbServiceError('unauthorized', 'TMDB_API_KEY atau token TMDB tidak valid.');
    }
    if (response.status === 404) {
      throw new TmdbServiceError('not-found', 'Data TMDB tidak ditemukan. Periksa kembali ID yang dimasukkan.');
    }
    if (response.status === 429) {
      throw new TmdbServiceError('rate-limit', 'TMDB membatasi jumlah permintaan. Coba lagi nanti.');
    }
    if (!response.ok) throw new Error(`TMDB merespons HTTP ${response.status}.`);

    const value: unknown = await response.json();
    this.cache.set(cacheKey, {
      value,
      expiresAt: this.now() + CACHE_TTL_MS,
    });
    return value;
  }
}

export const tmdbService = new TmdbService();
