import {
  TmdbServiceError,
  tmdbService,
  type TmdbMediaSummary,
  type TmdbMovieDetail,
  type TmdbPersonDetail,
  type TmdbProviderGroups,
  type TmdbRecommendationType,
  type TmdbTrendingCategory,
  type TmdbTvDetail,
} from '../models/tmdb.service.js';
import {
  exchangeRateService,
} from '../models/exchange-rate.service.js';

export interface TmdbServiceContract {
  searchMulti(query: string): Promise<TmdbMediaSummary[]>;
  getMovieDetail(movieId: number): Promise<TmdbMovieDetail>;
  getTvDetail(tvId: number): Promise<TmdbTvDetail>;
  getPersonDetail(personId: number): Promise<TmdbPersonDetail>;
  getTrending(category: TmdbTrendingCategory): Promise<TmdbMediaSummary[]>;
  getRecommendations(
    mediaType: TmdbRecommendationType,
    id: number
  ): Promise<TmdbMediaSummary[]>;
}

export interface TmdbExchangeRateContract {
  getRate(currency: string): Promise<{ baseCode: string; idrRate: number; lastUpdateUtc: string }>;
}

export interface TmdbCommandResult {
  text: string;
  imageUrl?: string;
}

const usdFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
});
const idrFormatter = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  maximumFractionDigits: 0,
});

function year(date: string): string {
  return date.slice(0, 4) || '-';
}

function formatProviders(providers: TmdbProviderGroups): string[] {
  const groups = [
    ['Streaming', providers.flatrate],
    ['Sewa', providers.rent],
    ['Beli', providers.buy],
  ] as const;
  return groups
    .filter(([, names]) => names.length > 0)
    .map(([label, names]) => `• ${label}: ${[...new Set(names)].join(', ')}`);
}

function appendProviders(lines: string[], providers: TmdbProviderGroups): void {
  const formatted = formatProviders(providers);
  lines.push('*Platform legal di Indonesia:*');
  lines.push(...(formatted.length > 0 ? formatted : ['• Tidak ada data platform streaming.']));
}

function formatSearchResult(item: TmdbMediaSummary, index: number): string {
  const typeLabel = item.mediaType === 'movie'
    ? 'Film'
    : item.mediaType === 'tv'
      ? 'Serial'
      : 'Orang';
  return `${index + 1}. *${item.title}* (${typeLabel}, \`${item.mediaType}\`) — ID: ${item.id}` +
    `${item.year ? ` | ${item.year}` : ''} | ★ ${item.voteAverage.toFixed(1)}`;
}

function formatRecommendation(
  item: Pick<TmdbMediaSummary, 'id' | 'mediaType' | 'title' | 'year' | 'voteAverage'>,
  index: number
): string {
  return `${index + 1}. *${item.title}* (\`${item.mediaType}\`, ID: ${item.id})` +
    `${item.year ? ` | ${item.year}` : ''} | ★ ${item.voteAverage.toFixed(1)}`;
}

function formatList(
  heading: string,
  items: TmdbMediaSummary[],
  emptyText: string
): string {
  return [
    `🎬 *${heading}*`,
    ...(items.length > 0 ? items.slice(0, 6).map(formatRecommendation) : [emptyText]),
    'Sumber: TMDB (The Movie Database)',
  ].join('\n');
}

export class TmdbViewModel {
  constructor(
    private readonly service: TmdbServiceContract = tmdbService,
    private readonly rates: TmdbExchangeRateContract = exchangeRateService
  ) {}

  async handleCommand(args: readonly string[]): Promise<string> {
    return (await this.handleCommandResult(args)).text;
  }

  async handleCommandResult(args: readonly string[]): Promise<TmdbCommandResult> {
    if (args.length === 0) return { text: this.help() };
    const command = args[0]!.toLowerCase();

    if (command === 'search') {
      const query = args.slice(1).join(' ').trim();
      if (!query) return { text: this.withSource('Gunakan .tmdb search <judul atau nama>.') };
      return this.result(() => this.search(query));
    }

    if (command === 'movie' || command === 'tv' || command === 'person') {
      const id = this.parseId(args[1]);
      if (id === null || args.length !== 2) {
        return {
          text: this.withSource(`Gunakan .tmdb ${command} <id>.`),
        };
      }
      if (command === 'movie') return this.result(() => this.movie(id));
      if (command === 'tv') return this.result(() => this.tv(id));
      return this.result(() => this.person(id));
    }

    if (command === 'trending' || command === 'bioskop' || command === 'upcoming' || command === 'airing') {
      const category: TmdbTrendingCategory = command === 'bioskop'
        ? 'now_playing'
        : command === 'airing'
          ? 'on_the_air'
          : command;
      return this.result(async () => ({
        text: formatList(
          this.trendingLabel(category),
          await this.service.getTrending(category),
          'Belum ada data tontonan.'
        ),
      }));
    }

    if (command === 'rekomen') {
      const mediaType = args[1] as TmdbRecommendationType;
      const id = this.parseId(args[2]);
      if ((mediaType !== 'movie' && mediaType !== 'tv') || id === null || args.length !== 3) {
        return { text: this.withSource('Gunakan .tmdb rekomen <movie|tv> <id>.') };
      }
      return this.result(async () => ({
        text: formatList(
          `Rekomendasi ${mediaType} serupa`,
          await this.service.getRecommendations(mediaType, id),
          'Tidak ada rekomendasi serupa.'
        ),
      }));
    }

    return this.result(() => this.search(args.join(' ').trim()));
  }

  private async search(query: string): Promise<TmdbCommandResult> {
    if (!query) return { text: this.withSource('Masukkan judul film, serial, atau nama orang yang dicari.') };
    const items = await this.service.searchMulti(query);
    return {
      text: [
        `🔎 *Hasil TMDB: ${query}*`,
        ...(items.length > 0
          ? items.slice(0, 6).map(formatSearchResult)
          : ['Tidak ada hasil yang cocok.']),
        'Detail: .tmdb movie <id> / .tmdb tv <id> / .tmdb person <id>',
        'Sumber: TMDB (The Movie Database)',
      ].join('\n'),
    };
  }

  private async movie(id: number): Promise<TmdbCommandResult> {
    const detail = await this.service.getMovieDetail(id);
    let exchangeRate: number | null = null;
    if (detail.budget > 0 || detail.revenue > 0) {
      try {
        exchangeRate = (await this.rates.getRate('USD')).idrRate;
      } catch {
        exchangeRate = null;
      }
    }
    const gross = detail.revenue - detail.budget;
    const lines = [
      `🎬 *${detail.title}*${detail.originalTitle ? ` (${detail.originalTitle})` : ''}`,
      `• Tahun rilis: ${year(detail.releaseDate)}`,
      `• Durasi: ${detail.runtime ? `${detail.runtime} menit` : '-'}`,
      `• Rating: ★ ${detail.voteAverage.toFixed(1)} (${detail.voteCount.toLocaleString('id-ID')} suara)`,
      `• Genre: ${detail.genres.join(', ') || '-'}`,
      ...(detail.tagline ? [`• Tagline: _${detail.tagline}_`] : []),
      `• Sinopsis: ${detail.overview || 'Tidak tersedia.'}`,
    ];
    if (detail.budget > 0) {
      lines.push(`• Budget: ${this.formatMoney(detail.budget, exchangeRate)}`);
    }
    if (detail.revenue > 0) {
      lines.push(`• Pendapatan box office: ${this.formatMoney(detail.revenue, exchangeRate)}`);
    }
    if (detail.budget > 0 || detail.revenue > 0) {
      const sign = gross > 0 ? '+' : gross < 0 ? '−' : '';
      lines.push(`• Selisih kotor (pendapatan − budget): ${sign}${this.formatMoney(Math.abs(gross), exchangeRate)}`);
    }
    lines.push(`• Pemeran: ${detail.cast.join(', ') || '-'}`);
    lines.push(`• Sutradara: ${detail.director || '-'}`);
    if (detail.trailerUrl) lines.push(`• Trailer: ${detail.trailerUrl}`);
    appendProviders(lines, detail.providers);
    lines.push('Sumber: TMDB (The Movie Database)');
    return {
      text: lines.join('\n'),
      ...(detail.posterUrl ? { imageUrl: detail.posterUrl } : {}),
    };
  }

  private async tv(id: number): Promise<TmdbCommandResult> {
    const detail = await this.service.getTvDetail(id);
    const lines = [
      `📺 *${detail.title}*${detail.originalTitle ? ` (${detail.originalTitle})` : ''}`,
      `• Tahun tayang: ${year(detail.firstAirDate)}`,
      `• Status: ${detail.status || '-'}`,
      `• Season: ${detail.seasonCount} | Episode: ${detail.episodeCount}`,
      `• Rating: ★ ${detail.voteAverage.toFixed(1)}`,
      `• Genre: ${detail.genres.join(', ') || '-'}`,
      `• Sinopsis: ${detail.overview || 'Tidak tersedia.'}`,
      `• Pemeran: ${detail.cast.join(', ') || '-'}`,
    ];
    if (detail.trailerUrl) lines.push(`• Trailer: ${detail.trailerUrl}`);
    appendProviders(lines, detail.providers);
    lines.push('Sumber: TMDB (The Movie Database)');
    return {
      text: lines.join('\n'),
      ...(detail.posterUrl ? { imageUrl: detail.posterUrl } : {}),
    };
  }

  private async person(id: number): Promise<TmdbCommandResult> {
    const detail = await this.service.getPersonDetail(id);
    const lines = [
      `👤 *${detail.name}*`,
      `• Profesi: ${detail.knownForDepartment || '-'}`,
      `• Tanggal lahir: ${detail.birthday || '-'}`,
      `• Tempat lahir: ${detail.placeOfBirth || '-'}`,
      `• Biografi: ${detail.biography || 'Tidak tersedia.'}`,
      '*Karya populer:*',
      ...(detail.popularWorks.length > 0
        ? detail.popularWorks.slice(0, 5).map(formatRecommendation)
        : ['• Tidak ada data karya.']),
      'Sumber: TMDB (The Movie Database)',
    ];
    return {
      text: lines.join('\n'),
      ...(detail.profileUrl ? { imageUrl: detail.profileUrl } : {}),
    };
  }

  private formatMoney(amount: number, idrRate: number | null): string {
    const dollars = usdFormatter.format(amount);
    return idrRate === null
      ? dollars
      : `${dollars} (± ${idrFormatter.format(amount * idrRate)})`;
  }

  private parseId(value: string | undefined): number | null {
    if (!value || !/^\d+$/.test(value)) return null;
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  }

  private trendingLabel(category: TmdbTrendingCategory): string {
    const labels: Record<TmdbTrendingCategory, string> = {
      trending: 'Trending TMDB hari ini',
      now_playing: 'Sedang tayang di bioskop',
      upcoming: 'Film segera tayang',
      on_the_air: 'Serial sedang tayang',
    };
    return labels[category];
  }

  private async result(operation: () => Promise<TmdbCommandResult>): Promise<TmdbCommandResult> {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof TmdbServiceError) {
        return { text: this.withSource(`❌ ${error.message}`) };
      }
      throw error;
    }
  }

  private withSource(text: string): string {
    return `${text}\nSumber: TMDB (The Movie Database)`;
  }

  private help(): string {
    return [
      'Panduan TMDB:',
      '• .tmdb <judul> atau .tmdb search <judul> — cari film, serial, atau orang',
      '• .tmdb movie <id> — detail film dan poster',
      '• .tmdb tv <id> — detail serial dan poster',
      '• .tmdb person <id> — profil aktor/sutradara',
      '• .tmdb trending — tontonan populer hari ini',
      '• .tmdb bioskop — film yang sedang tayang di bioskop Indonesia',
      '• .tmdb upcoming — film segera tayang',
      '• .tmdb airing — serial yang sedang tayang',
      '• .tmdb rekomen <movie|tv> <id> — tontonan serupa',
      'Contoh: .tmdb Oppenheimer | .tmdb movie 872585 | .tmdb rekomen tv 1399',
      'Sumber: TMDB (The Movie Database)',
    ].join('\n');
  }
}

export const tmdbViewModel = new TmdbViewModel();
