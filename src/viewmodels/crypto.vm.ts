import {
  CryptoServiceError,
  cryptoService,
  type CryptoTickerPrice,
} from '../models/crypto.service.js';

export interface CryptoServiceContract {
  getTickerPrice(symbol: string): Promise<CryptoTickerPrice>;
  convertCrypto(amount: number, fromSymbol: string, toSymbol: string): Promise<number>;
}

const rupiahFormatter = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  maximumFractionDigits: 2,
});

function formatUsd(value: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: value < 1 ? 6 : 2,
  }).format(value);
}

function formatQuantity(value: number): string {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 8 }).format(value);
}

function formatValue(value: number, symbol: string): string {
  if (symbol === 'IDR') return rupiahFormatter.format(value);
  if (symbol === 'USD') return formatUsd(value);
  return `${formatQuantity(value)} ${symbol}`;
}

function parseAmount(input: string): number | null {
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(input)) return null;
  const amount = Number(input);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

function isSymbol(input: string): boolean {
  return /^[A-Z0-9]{1,15}$/.test(input);
}

export class CryptoViewModel {
  constructor(private readonly service: CryptoServiceContract = cryptoService) {}

  async execute(args: readonly string[]): Promise<string> {
    if (args.length === 0) return this.getTicker('BTC');

    if (args.length === 1) {
      const symbol = args[0]!.toUpperCase();
      if (!isSymbol(symbol)) return this.invalidCommand();
      return this.getTicker(symbol);
    }

    let amount = 1;
    let fromSymbol: string;
    let toSymbol: string;
    if (args.length === 2) {
      fromSymbol = args[0]!.toUpperCase();
      toSymbol = args[1]!.toUpperCase();
    } else if (args.length === 3) {
      const firstAmount = parseAmount(args[0]!);
      const lastAmount = parseAmount(args[2]!);
      if (firstAmount !== null) {
        amount = firstAmount;
        fromSymbol = args[1]!.toUpperCase();
        toSymbol = args[2]!.toUpperCase();
      } else if (lastAmount !== null) {
        fromSymbol = args[0]!.toUpperCase();
        toSymbol = args[1]!.toUpperCase();
        amount = lastAmount;
      } else {
        return this.invalidCommand();
      }
    } else {
      return this.invalidCommand();
    }

    if (!isSymbol(fromSymbol) || !isSymbol(toSymbol)) return this.invalidCommand();
    try {
      const convertedAmount = await this.service.convertCrypto(amount, fromSymbol, toSymbol);
      return [
        `🔄 *Konversi ${fromSymbol} ke ${toSymbol}*`,
        `• ${formatValue(amount, fromSymbol)} ≈ ${formatValue(convertedAmount, toSymbol)}`,
        'Sumber: CoinPaprika',
      ].join('\n');
    } catch (error) {
      if (error instanceof CryptoServiceError) return `❌ ${error.message}`;
      throw error;
    }
  }

  private async getTicker(symbol: string): Promise<string> {
    try {
      const ticker = await this.service.getTickerPrice(symbol);
      const change = ticker.percentChange24h === null
        ? 'Tidak tersedia'
        : `${ticker.percentChange24h > 0 ? '+' : ''}${new Intl.NumberFormat('id-ID', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }).format(ticker.percentChange24h)}%`;
      return [
        `🪙 *${ticker.name} (${ticker.symbol})*`,
        `• Harga IDR: ${rupiahFormatter.format(ticker.idrPrice)}`,
        `• Harga USD: ${formatUsd(ticker.usdPrice)}`,
        `• Perubahan 24 jam: ${change}`,
        `• Diperbarui: ${ticker.lastUpdated}`,
        'Sumber: CoinPaprika',
      ].join('\n');
    } catch (error) {
      if (error instanceof CryptoServiceError) return `❌ ${error.message}`;
      throw error;
    }
  }

  private invalidCommand(): string {
    return [
      'Format perintah tidak valid.',
      'Gunakan .crypto [KOIN], .crypto <FROM> <TO>, .crypto <JUMLAH> <FROM> <TO>, atau .crypto <FROM> <TO> <JUMLAH>.',
      'Contoh: .crypto ETH, .crypto btc eth, .crypto 0.25 btc idr.',
    ].join('\n');
  }
}

export const cryptoViewModel = new CryptoViewModel();
