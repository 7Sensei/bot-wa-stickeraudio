import {
  SteamServiceError,
  steamService,
  type SteamAppInfo,
  type SteamFeaturedSpecial,
  type SteamSearchGame,
} from '../models/steam.service.js';

export interface SteamServiceContract {
  searchGames(query: string): Promise<SteamSearchGame[]>;
  getAppInfo(appId: number): Promise<SteamAppInfo>;
  getFeaturedSpecials(): Promise<SteamFeaturedSpecial[]>;
}

const integerFormatter = new Intl.NumberFormat('id-ID');
const rupiahFormatter = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  maximumFractionDigits: 0,
});

function formatSearchResult(game: SteamSearchGame, index: number): string {
  const price = game.isFree || game.priceIdr === null
    ? 'Gratis'
    : `${rupiahFormatter.format(game.priceIdr)}${game.discountPercent > 0
      ? ` (diskon ${game.discountPercent}%)`
      : ''}`;
  return `${index + 1}. *${game.name}* (AppID: ${game.appId}) — ${price}`;
}

function formatSpecial(special: SteamFeaturedSpecial, index: number): string {
  return [
    `${index + 1}. *${special.name}* (AppID: ${special.appId})`,
    `   ${rupiahFormatter.format(special.originalPriceIdr)} → ${rupiahFormatter.format(special.finalPriceIdr)} (-${special.discountPercent}%)`,
  ].join('\n');
}

function formatApp(app: SteamAppInfo): string {
  let price: string;
  if (app.isFree) {
    price = 'Gratis';
  } else if (app.finalPriceIdr !== null) {
    const finalPrice = rupiahFormatter.format(app.finalPriceIdr);
    price = app.discountPercent > 0 && app.initialPriceIdr !== null
      ? `${rupiahFormatter.format(app.initialPriceIdr)} → ${finalPrice} (diskon ${app.discountPercent}%)`
      : finalPrice;
  } else if (app.finalPriceFormatted) {
    price = app.discountPercent > 0 && app.initialPriceFormatted
      ? `${app.initialPriceFormatted} → ${app.finalPriceFormatted} (diskon ${app.discountPercent}%)`
      : app.finalPriceFormatted;
  } else {
    price = 'Harga tidak tersedia';
  }

  return [
    `🕹️ *${app.name}*`,
    `• AppID: ${app.appId}`,
    `• Harga: ${price}`,
    `• Developer: ${app.developers.length > 0 ? app.developers.join(', ') : 'Tidak diketahui'}`,
    `• Genre: ${app.genres.length > 0 ? app.genres.join(', ') : 'Tidak diketahui'}`,
    `• Pemain aktif sekarang: ${integerFormatter.format(app.currentPlayers)}`,
    'Sumber: Steam Store API dan Steam Web API',
  ].join('\n');
}

export class SteamViewModel {
  constructor(private readonly service: SteamServiceContract = steamService) {}

  async execute(args: readonly string[]): Promise<string> {
    if (args.length === 0) return this.getHelp();

    const command = args[0]!.toLowerCase();
    if (command === 'diskon' || command === 'sale') {
      if (args.length !== 1) return 'Gunakan .steam diskon atau .steam sale.';
      return this.handleServiceError(async () => {
        const specials = await this.service.getFeaturedSpecials();
        if (specials.length === 0) return 'Tidak ada game diskon yang ditemukan di Steam Store Indonesia.';
        return [
          '🏷️ *Game Diskon Steam Indonesia*',
          ...specials.map(formatSpecial),
          'Sumber: Steam Store API',
        ].join('\n');
      });
    }

    if (command === 'app') {
      if (args.length !== 2 || !/^\d+$/.test(args[1]!)) {
        return 'Gunakan .steam app <AppID>, contoh: .steam app 730.';
      }
      return this.getApp(args[1]!);
    }

    if (command === 'search') {
      const query = args.slice(1).join(' ').trim();
      if (!query) return 'Gunakan .steam search <nama game>.';
      return this.search(query);
    }

    if (args.length === 1 && /^\d+$/.test(args[0]!)) {
      return this.getApp(args[0]!);
    }
    return this.search(args.join(' '));
  }

  private async search(query: string): Promise<string> {
    return this.handleServiceError(async () => {
      const games = await this.service.searchGames(query);
      if (games.length === 0) return `Game "${query}" tidak ditemukan di Steam Store.`;
      return [
        `🔎 *Hasil pencarian Steam: ${query}*`,
        ...games.map(formatSearchResult),
        'Gunakan .steam <AppID> untuk melihat detail game.',
        'Sumber: Steam Store API',
      ].join('\n');
    });
  }

  private async getApp(appId: string): Promise<string> {
    const parsedAppId = Number(appId);
    if (!Number.isSafeInteger(parsedAppId) || parsedAppId <= 0) {
      return 'AppID harus berupa bilangan bulat positif.';
    }
    return this.handleServiceError(async () =>
      formatApp(await this.service.getAppInfo(parsedAppId))
    );
  }

  private async handleServiceError(operation: () => Promise<string>): Promise<string> {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof SteamServiceError) return `❌ ${error.message}`;
      throw error;
    }
  }

  private getHelp(): string {
    return [
      'Gunakan perintah Steam Store berikut:',
      '• .steam <nama game> atau .steam search <nama game>',
      '• .steam <AppID> atau .steam app <AppID>',
      '• .steam diskon atau .steam sale',
      'Contoh: .steam Dota 2, .steam 730, .steam diskon',
    ].join('\n');
  }
}

export const steamViewModel = new SteamViewModel();
