import { config } from '../config/index.js';

interface Anime {
  id: number;
  title: string;
  start_date?: string | null;
  end_date?: string | null;
  mean?: number | null;
  rank?: number | null;
  popularity?: number | null;
  num_list_users?: number | null;
  num_scoring_users?: number | null;
  num_episodes?: number | null;
  status?: string | null;
  media_type?: string | null;
  rating?: string | null;
  average_episode_duration?: number;
  start_season?: { year: number; season: string } | null;
  genres?: Array<{ id: number; name: string }>;
  studios?: Array<{ id: number; name: string }>;
}

interface Manga {
  id: number;
  title: string;
  start_date?: string | null;
  end_date?: string | null;
  mean?: number | null;
  rank?: number | null;
  popularity?: number | null;
  num_list_users?: number | null;
  num_scoring_users?: number | null;
  num_volumes?: number | null;
  num_chapters?: number | null;
  status?: string | null;
  media_type?: string | null;
  authors?: Array<{ first_name: string; last_name: string }>;
  serialization?: Array<{ name: string }>;
}

interface MALListItem<T> {
  node: T;
  ranking?: { rank: number };
}

const ANIME_FIELDS = [
  'start_date',
  'mean',
  'rank',
  'num_episodes',
  'status',
  'media_type',
  'genres',
].join(',');
const MANGA_FIELDS = [
  'start_date',
  'mean',
  'rank',
  'num_volumes',
  'num_chapters',
  'status',
  'media_type',
].join(',');
const ANIME_DETAIL_FIELDS = [
  'start_date',
  'end_date',
  'mean',
  'rank',
  'popularity',
  'num_list_users',
  'num_scoring_users',
  'num_episodes',
  'status',
  'media_type',
  'rating',
  'average_episode_duration',
  'start_season',
  'genres',
  'studios',
].join(',');
const MANGA_DETAIL_FIELDS = [
  'start_date',
  'end_date',
  'mean',
  'rank',
  'popularity',
  'num_list_users',
  'num_scoring_users',
  'num_volumes',
  'num_chapters',
  'status',
  'media_type',
  'authors{first_name,last_name}',
  'serialization{name}',
].join(',');
const ANIME_RANKING_TYPES = [
  'all',
  'airing',
  'upcoming',
  'tv',
  'ova',
  'movie',
  'special',
  'bypopularity',
  'favorite',
] as const;
const MANGA_RANKING_TYPES = [
  'all',
  'manga',
  'novels',
  'oneshots',
  'doujin',
  'manhwa',
  'manhua',
  'bypopularity',
  'favorite',
] as const;
const SEASONS = ['winter', 'spring', 'summer', 'fall'] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isOptionalString(value: unknown): boolean {
  return value === undefined || typeof value === 'string' || value === null;
}

function isOptionalNumber(value: unknown): boolean {
  return value === undefined || typeof value === 'number' || value === null;
}

function isAnime(value: unknown): value is Anime {
  if (!isRecord(value)) return false;
  return Number.isInteger(value.id) &&
    typeof value.title === 'string' &&
    isOptionalString(value.start_date) &&
    isOptionalString(value.end_date) &&
    isOptionalNumber(value.mean) &&
    isOptionalNumber(value.rank) &&
    isOptionalNumber(value.popularity) &&
    isOptionalNumber(value.num_list_users) &&
    isOptionalNumber(value.num_scoring_users) &&
    isOptionalNumber(value.num_episodes) &&
    isOptionalString(value.status) &&
    isOptionalString(value.media_type) &&
    isOptionalString(value.rating) &&
    (value.average_episode_duration === undefined || typeof value.average_episode_duration === 'number') &&
    (value.start_season === undefined ||
      value.start_season === null ||
      (isRecord(value.start_season) &&
        Number.isInteger(value.start_season.year) &&
        typeof value.start_season.season === 'string')) &&
    (value.genres === undefined ||
      (Array.isArray(value.genres) &&
        value.genres.every((genre) =>
          isRecord(genre) && Number.isInteger(genre.id) && typeof genre.name === 'string'
        ))) &&
    (value.studios === undefined ||
      (Array.isArray(value.studios) &&
        value.studios.every((studio) =>
          isRecord(studio) && Number.isInteger(studio.id) && typeof studio.name === 'string'
        )));
}

function isManga(value: unknown): value is Manga {
  if (!isRecord(value)) return false;
  return Number.isInteger(value.id) &&
    typeof value.title === 'string' &&
    isOptionalString(value.start_date) &&
    isOptionalString(value.end_date) &&
    isOptionalNumber(value.mean) &&
    isOptionalNumber(value.rank) &&
    isOptionalNumber(value.popularity) &&
    isOptionalNumber(value.num_list_users) &&
    isOptionalNumber(value.num_scoring_users) &&
    isOptionalNumber(value.num_volumes) &&
    isOptionalNumber(value.num_chapters) &&
    isOptionalString(value.status) &&
    isOptionalString(value.media_type) &&
    (value.authors === undefined ||
      (Array.isArray(value.authors) &&
        value.authors.every((author) =>
          isRecord(author) &&
          typeof author.first_name === 'string' &&
          typeof author.last_name === 'string'
        ))) &&
    (value.serialization === undefined ||
      (Array.isArray(value.serialization) &&
        value.serialization.every((item) =>
          isRecord(item) && typeof item.name === 'string'
        )));
}

function isMALListItem<T>(
  value: unknown,
  isNode: (node: unknown) => node is T
): value is MALListItem<T> {
  if (!isRecord(value) || !isNode(value.node)) return false;
  return value.ranking === undefined ||
    (isRecord(value.ranking) && Number.isInteger(value.ranking.rank));
}

function isMALListResponse<T>(
  value: unknown,
  isNode: (node: unknown) => node is T
): value is { data: MALListItem<T>[] } {
  return isRecord(value) &&
    Array.isArray(value.data) &&
    value.data.every((item) => isMALListItem(item, isNode));
}

function cleanText(value: string): string {
  return value.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
}

function statusLabel(status?: string | null): string {
  const labels: Record<string, string> = {
    currently_airing: 'Sedang tayang',
    finished_airing: 'Tamat',
    not_yet_aired: 'Belum tayang',
    currently_publishing: 'Sedang terbit',
    finished: 'Tamat',
    on_hiatus: 'Hiatus',
    discontinued: 'Dihentikan',
  };
  return status ? labels[status] || status.replace(/_/g, ' ') : '-';
}

function mediaTypeLabel(mediaType?: string | null): string {
  const labels: Record<string, string> = {
    tv: 'TV',
    movie: 'Film',
    ova: 'OVA',
    ona: 'ONA',
    special: 'Special',
    music: 'Musik',
    manga: 'Manga',
    novel: 'Novel',
    one_shot: 'One-shot',
    doujinshi: 'Doujinshi',
    manhwa: 'Manhwa',
    manhua: 'Manhua',
  };
  return mediaType ? labels[mediaType] || mediaType.toUpperCase() : '-';
}

function currentSeason(): { season: typeof SEASONS[number]; year: number } {
  const now = new Date();
  const season = SEASONS[Math.floor(now.getMonth() / 3)]!;
  return { season, year: now.getFullYear() };
}

function parseSeasonInput(input: string): { season: string; year: number } | null {
  const parts = input.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (parts.length > 2) return null;

  let season: string | undefined;
  let year: number | undefined;
  for (const part of parts) {
    if ((SEASONS as readonly string[]).includes(part)) {
      if (season) return null;
      season = part;
    } else if (/^\d{4}$/.test(part)) {
      if (year !== undefined) return null;
      year = Number(part);
    } else {
      return null;
    }
  }

  const current = currentSeason();
  if (season === undefined) season = current.season;
  if (year === undefined) year = current.year;
  if (year < 1917 || year > new Date().getFullYear() + 5) return null;
  return { season, year };
}

export class MyAnimeListViewModel {
  constructor(
    private readonly clientId: string,
    private readonly fetcher: typeof fetch = fetch
  ) {}

  async searchAnime(input: string): Promise<string> {
    const query = input.trim();
    if (!query) return 'Gunakan .anime <judul anime> untuk mencari anime.';
    if (query.length > 100) return 'Judul pencarian terlalu panjang (maksimal 100 karakter).';

    const url = this.createUrl('/anime', {
      q: query,
      limit: '5',
      fields: ANIME_FIELDS,
    });
    const items = await this.requestList(url, isAnime, 'Anime');
    if (typeof items === 'string') return items;
    return this.formatAnimeList(items, `Hasil pencarian MyAnimeList: ${cleanText(query)}`);
  }

  async getAnimeDetails(input: string): Promise<string> {
    const id = this.parseId(input);
    if (!id) return 'Gunakan .animeinfo <ID MAL>, contoh: .animeinfo 5114.';

    const url = this.createUrl(`/anime/${id}`, { fields: ANIME_DETAIL_FIELDS });
    const anime = await this.requestItem(url, isAnime, 'Anime', id);
    if (typeof anime === 'string') return anime;
    return this.formatAnimeDetails(anime);
  }

  async getAnimeRanking(input: string): Promise<string> {
    const type = input.trim().toLowerCase() || 'all';
    if (!(ANIME_RANKING_TYPES as readonly string[]).includes(type)) {
      return `Tipe ranking anime tidak valid.\nPilihan: ${ANIME_RANKING_TYPES.join(', ')}`;
    }

    const url = this.createUrl('/anime/ranking', {
      ranking_type: type,
      limit: '5',
      fields: ANIME_FIELDS,
    });
    const items = await this.requestList(url, isAnime, 'Ranking anime');
    if (typeof items === 'string') return items;
    return this.formatAnimeList(items, `Ranking anime: ${type}`);
  }

  async getSeasonalAnime(input: string): Promise<string> {
    const parsed = parseSeasonInput(input);
    if (!parsed) {
      return 'Gunakan .seasonal [winter|spring|summer|fall] [tahun], contoh: .seasonal summer 2026.';
    }

    const url = this.createUrl(`/anime/season/${parsed.year}/${parsed.season}`, {
      sort: 'anime_score',
      limit: '5',
      fields: ANIME_FIELDS,
    });
    const items = await this.requestList(
      url,
      isAnime,
      `Anime musim ${parsed.season} ${parsed.year}`
    );
    if (typeof items === 'string') return items;
    return this.formatAnimeList(items, `Anime musim ${parsed.season} ${parsed.year}`);
  }

  async searchManga(input: string): Promise<string> {
    const query = input.trim();
    if (!query) return 'Gunakan .manga <judul manga> untuk mencari manga.';
    if (query.length > 100) return 'Judul pencarian terlalu panjang (maksimal 100 karakter).';

    const url = this.createUrl('/manga', {
      q: query,
      limit: '5',
      fields: MANGA_FIELDS,
    });
    const items = await this.requestList(url, isManga, 'Manga');
    if (typeof items === 'string') return items;
    return this.formatMangaList(items, `Hasil pencarian manga: ${cleanText(query)}`);
  }

  async getMangaDetails(input: string): Promise<string> {
    const id = this.parseId(input);
    if (!id) return 'Gunakan .mangainfo <ID MAL>, contoh: .mangainfo 2.';

    const url = this.createUrl(`/manga/${id}`, { fields: MANGA_DETAIL_FIELDS });
    const manga = await this.requestItem(url, isManga, 'Manga', id);
    if (typeof manga === 'string') return manga;
    return this.formatMangaDetails(manga);
  }

  async getMangaRanking(input: string): Promise<string> {
    const type = input.trim().toLowerCase() || 'all';
    if (!(MANGA_RANKING_TYPES as readonly string[]).includes(type)) {
      return `Tipe ranking manga tidak valid.\nPilihan: ${MANGA_RANKING_TYPES.join(', ')}`;
    }

    const url = this.createUrl('/manga/ranking', {
      ranking_type: type,
      limit: '5',
      fields: MANGA_FIELDS,
    });
    const items = await this.requestList(url, isManga, 'Ranking manga');
    if (typeof items === 'string') return items;
    return this.formatMangaList(items, `Ranking manga: ${type}`);
  }

  private createUrl(path: string, params: Record<string, string>): URL {
    const url = new URL(`https://api.myanimelist.net/v2${path}`);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    return url;
  }

  private parseId(input: string): string | null {
    const id = input.trim();
    return /^\d+$/.test(id) && Number.isSafeInteger(Number(id)) && Number(id) > 0
      ? String(Number(id))
      : null;
  }

  private async requestItem<T>(
    url: URL,
    isItem: (item: unknown) => item is T,
    label: string,
    id: string
  ): Promise<T | string> {
    if (!this.clientId.trim()) {
      return 'Fitur MyAnimeList belum dikonfigurasi. Isi MAL_CLIENT_ID di file .env.';
    }

    const response = await this.fetcher(url, {
      headers: {
        'X-MAL-CLIENT-ID': this.clientId,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(10_000),
    });

    if (response.status === 401) {
      return 'Client ID MyAnimeList tidak valid. Periksa MAL_CLIENT_ID di file .env.';
    }
    if (response.status === 403 || response.status === 429) {
      return 'MyAnimeList sementara membatasi permintaan. Coba lagi beberapa saat.';
    }
    if (response.status === 404) return `${label} dengan ID ${id} tidak ditemukan.`;
    if (!response.ok) {
      return `MyAnimeList tidak dapat memproses permintaan (HTTP ${response.status}).`;
    }

    const payload: unknown = await response.json();
    if (!isItem(payload)) {
      throw new Error(`Respons detail ${label} MyAnimeList tidak memiliki format yang dikenali.`);
    }
    return payload;
  }

  private async requestList<T>(
    url: URL,
    isNode: (node: unknown) => node is T,
    label: string
  ): Promise<MALListItem<T>[] | string> {
    if (!this.clientId.trim()) {
      return 'Fitur MyAnimeList belum dikonfigurasi. Isi MAL_CLIENT_ID di file .env.';
    }

    const response = await this.fetcher(url, {
      headers: {
        'X-MAL-CLIENT-ID': this.clientId,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(10_000),
    });

    if (response.status === 401) {
      return 'Client ID MyAnimeList tidak valid. Periksa MAL_CLIENT_ID di file .env.';
    }
    if (response.status === 403 || response.status === 429) {
      return 'MyAnimeList sementara membatasi permintaan. Coba lagi beberapa saat.';
    }
    if (!response.ok) {
      return `MyAnimeList tidak dapat memproses permintaan (HTTP ${response.status}).`;
    }

    const payload: unknown = await response.json();
    if (!isMALListResponse(payload, isNode)) {
      throw new Error('Respons MyAnimeList tidak memiliki format daftar yang dikenali.');
    }
    if (payload.data.length === 0) {
      return `${label} tidak ditemukan atau belum tersedia.`;
    }
    return payload.data;
  }

  private formatAnimeList(items: MALListItem<Anime>[], heading: string): string {
    return [
      `🎌 *${heading}*`,
      ...items.map(({ node, ranking }, index) => {
        const year = node.start_date?.slice(0, 4) || '-';
        const score = node.mean === undefined || node.mean === null ? '-' : node.mean.toFixed(2);
        const rank = ranking?.rank ?? node.rank;
        const episodes = node.num_episodes ? String(node.num_episodes) : '-';
        const genres = node.genres?.map((genre) => cleanText(genre.name)).join(', ') || '-';
        return [
          `\n${index + 1}. *${cleanText(node.title)}*`,
          `   • Tahun: ${year} | Tipe: ${mediaTypeLabel(node.media_type)}`,
          `   • Skor: ${score} | Peringkat: ${rank ? `#${rank}` : '-'}`,
          `   • Episode: ${episodes} | Status: ${statusLabel(node.status)}`,
          `   • Genre: ${genres}`,
          `   🔗 https://myanimelist.net/anime/${node.id}`,
        ].join('\n');
      }),
    ].join('\n');
  }

  private formatAnimeDetails(anime: Anime): string {
    const score = anime.mean === undefined || anime.mean === null ? '-' : anime.mean.toFixed(2);
    const rank = anime.rank ? `#${anime.rank}` : '-';
    const dates = [anime.start_date, anime.end_date].filter(Boolean).join(' — ') || '-';
    const season = anime.start_season
      ? `${anime.start_season.season} ${anime.start_season.year}`
      : '-';
    const duration = anime.average_episode_duration
      ? `${Math.round(anime.average_episode_duration / 60)} menit/episode`
      : '-';
    const genres = anime.genres?.map((genre) => cleanText(genre.name)).join(', ') || '-';
    const studios = anime.studios?.map((studio) => cleanText(studio.name)).join(', ') || '-';
    return [
      `🎌 *${cleanText(anime.title)}*`,
      `• Tipe: ${mediaTypeLabel(anime.media_type)} | Status: ${statusLabel(anime.status)}`,
      `• Tanggal tayang: ${dates} | Musim: ${season}`,
      `• Episode: ${anime.num_episodes || '-'} | Durasi: ${duration}`,
      `• Skor: ${score} | Peringkat: ${rank}`,
      `• Genre: ${genres}`,
      `• Studio: ${studios}`,
      `• Rating: ${anime.rating || '-'}`,
      `• Pengguna MAL: ${anime.num_list_users?.toLocaleString('id-ID') || '-'}`,
      `🔗 https://myanimelist.net/anime/${anime.id}`,
    ].join('\n');
  }

  private formatMangaList(items: MALListItem<Manga>[], heading: string): string {
    return [
      `📚 *${heading}*`,
      ...items.map(({ node, ranking }, index) => {
        const year = node.start_date?.slice(0, 4) || '-';
        const score = node.mean === undefined || node.mean === null ? '-' : node.mean.toFixed(2);
        const rank = ranking?.rank ?? node.rank;
        const volumes = node.num_volumes ? String(node.num_volumes) : '-';
        const chapters = node.num_chapters ? String(node.num_chapters) : '-';
        return [
          `\n${index + 1}. *${cleanText(node.title)}*`,
          `   • Tahun: ${year} | Tipe: ${mediaTypeLabel(node.media_type)}`,
          `   • Skor: ${score} | Peringkat: ${rank ? `#${rank}` : '-'}`,
          `   • Volume: ${volumes} | Chapter: ${chapters}`,
          `   • Status: ${statusLabel(node.status)}`,
          `   🔗 https://myanimelist.net/manga/${node.id}`,
        ].join('\n');
      }),
    ].join('\n');
  }

  private formatMangaDetails(manga: Manga): string {
    const score = manga.mean === undefined || manga.mean === null ? '-' : manga.mean.toFixed(2);
    const rank = manga.rank ? `#${manga.rank}` : '-';
    const dates = [manga.start_date, manga.end_date].filter(Boolean).join(' — ') || '-';
    const authors = manga.authors
      ?.map((author) => cleanText(`${author.first_name} ${author.last_name}`))
      .filter(Boolean)
      .join(', ') || '-';
    const serialization = manga.serialization
      ?.map((item) => cleanText(item.name))
      .join(', ') || '-';
    return [
      `📚 *${cleanText(manga.title)}*`,
      `• Tipe: ${mediaTypeLabel(manga.media_type)} | Status: ${statusLabel(manga.status)}`,
      `• Tanggal terbit: ${dates}`,
      `• Volume: ${manga.num_volumes || '-'} | Chapter: ${manga.num_chapters || '-'}`,
      `• Skor: ${score} | Peringkat: ${rank}`,
      `• Penulis: ${authors}`,
      `• Serialisasi: ${serialization}`,
      `• Pengguna MAL: ${manga.num_list_users?.toLocaleString('id-ID') || '-'}`,
      `🔗 https://myanimelist.net/manga/${manga.id}`,
    ].join('\n');
  }
}

export const myAnimeListViewModel = new MyAnimeListViewModel(config.malClientId);
