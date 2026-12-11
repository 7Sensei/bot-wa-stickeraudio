import { exchangeRateService, type ExchangeRate } from '../models/exchange-rate.service.js';

export interface KursService {
  getRate(currency: string): Promise<ExchangeRate>;
}

const formatRupiah = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  maximumFractionDigits: 2,
});

function formatForeignAmount(amount: number, currency: string): string {
  return `${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(amount)} ${currency}`;
}

export class KursViewModel {
  constructor(private readonly service: KursService = exchangeRateService) {}

  async getKurs(args: readonly string[]): Promise<string> {
    if (args.length > 2) {
      return 'Gunakan .kurs [KODE_MATA_UANG] [NOMINAL], contoh: .kurs USD 100.';
    }

    const currency = (args[0] || 'USD').toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) {
      return 'Kode mata uang tidak valid. Gunakan kode tiga huruf, misalnya .kurs USD.';
    }

    let amount: number | undefined;
    if (args.length === 2) {
      amount = Number(args[1]);
      if (!Number.isFinite(amount) || amount <= 0) {
        return 'Nominal harus berupa angka lebih besar dari nol, contoh: .kurs USD 100.';
      }
    }

    const rate = await this.service.getRate(currency);
    return this.formatRate(rate, amount);
  }

  private formatRate(rate: ExchangeRate, amount?: number): string {
    if (
      !Number.isFinite(rate.idrRate) ||
      rate.idrRate <= 0
    ) {
      throw new Error('Nilai kurs yang diterima dari ExchangeRate-API tidak valid.');
    }

    const lines = [
      `💱 *Kurs Referensi Pasar (${rate.baseCode}/IDR)*`,
      `• 1 ${rate.baseCode} = ${formatRupiah.format(rate.idrRate)}`,
    ];

    if (amount !== undefined) {
      const convertedValue = amount * rate.idrRate;
      if (!Number.isFinite(convertedValue)) {
        return 'Nominal terlalu besar untuk dihitung.';
      }
      lines.push(
        `• ${formatForeignAmount(amount, rate.baseCode)} ≈ ${formatRupiah.format(convertedValue)}`
      );
    }

    lines.push(
      `• Pembaruan: ${rate.lastUpdateUtc}`,
      'Sumber: ExchangeRate-API'
    );
    return lines.join('\n');
  }
}

export const kursViewModel = new KursViewModel();
