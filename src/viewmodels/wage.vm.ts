import {
  wageService,
  type ProvinceUmpDetail,
  type RegencyUmkResult,
  type WageHistoryPoint,
  type WageRecord,
} from '../models/wage.service.js';

export interface WageServiceContract {
  getAllUmp(year?: number): Promise<WageRecord[]>;
  getProvinceUmpDetail(provinceQuery: string, year?: number): Promise<ProvinceUmpDetail>;
  getProvinceUmpHistory(provinceQuery: string, limit?: number): Promise<WageHistoryPoint[]>;
  getRegencyUmk(regencyQuery: string, year?: number): Promise<RegencyUmkResult>;
}

const SOURCE = 'Sumber: Refnusa (Keputusan Gubernur & BPS)';
const RUPIAH_FORMATTER = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  maximumFractionDigits: 0,
});
const PERCENT_FORMATTER = new Intl.NumberFormat('id-ID', {
  maximumFractionDigits: 2,
});

function formatRupiah(amountIdr: number): string {
  return RUPIAH_FORMATTER.format(amountIdr);
}

function formatIncrease(amountIdr: number | null, percent: number | null): string {
  if (amountIdr === null || percent === null) return 'Data tahun sebelumnya belum tersedia.';
  const sign = amountIdr >= 0 ? '+' : '';
  return `${sign}${formatRupiah(amountIdr)} (${sign}${PERCENT_FORMATTER.format(percent)}%)`;
}

function formatYearArgument(args: string[]): { query: string; year?: number } {
  const last = args.at(-1);
  if (!last || !/^\d{4}$/.test(last)) return { query: args.join(' ').trim() };
  return {
    query: args.slice(0, -1).join(' ').trim(),
    year: Number(last),
  };
}

export class WageViewModel {
  constructor(private readonly service: WageServiceContract = wageService) {}

  async handleCommand(rawInput: string): Promise<string> {
    const [first, ...args] = rawInput.trim().replace(/^[.!/]+/, '').split(/\s+/).filter(Boolean);
    const command = (first || '').toLocaleLowerCase('id-ID');
    const supportedCommands = new Set(['ump', 'umk', 'umr', 'upah']);
    const inputArgs = supportedCommands.has(command) ? args : [first || '', ...args].filter(Boolean);
    const normalizedCommand = supportedCommands.has(command) ? command : 'ump';

    try {
      if (normalizedCommand === 'umk') {
        const query = inputArgs[0]?.toLocaleLowerCase('id-ID') === 'umk'
          ? inputArgs.slice(1).join(' ').trim()
          : inputArgs.join(' ').trim();
        if (!query || query.toLocaleLowerCase('id-ID') === 'help') return this.help();
        return await this.showUmk(query);
      }

      const subcommand = inputArgs[0]?.toLocaleLowerCase('id-ID');
      if (subcommand === 'help') return this.help();
      if (!inputArgs.length) return await this.guideWithHighlights();
      if (subcommand === 'umk') {
        const query = inputArgs.slice(1).join(' ').trim();
        return query ? await this.showUmk(query) : this.help();
      }
      if (subcommand === 'semua' || subcommand === 'list') {
        const year = inputArgs[1] ? Number(inputArgs[1]) : undefined;
        return await this.showAllUmp(year);
      }
      if (subcommand === 'riwayat') {
        const province = inputArgs.slice(1).join(' ').trim();
        return province ? await this.showHistory(province) : this.help();
      }
      return await this.showProvinceUmp(inputArgs);
    } catch (error) {
      const message = error instanceof Error
        ? error.message
        : 'Terjadi kesalahan saat mengambil data upah minimum.';
      return this.withSource(`❌ ${message}`);
    }
  }

  private async guideWithHighlights(): Promise<string> {
    const lines = this.helpLines();
    try {
      const records = await this.service.getAllUmp();
      const highest = records[0];
      const lowest = records[records.length - 1];
      if (highest && lowest) {
        lines.push(
          '',
          `Sorotan UMP ${highest.year}: tertinggi ${highest.provinceName} (${formatRupiah(highest.amountIdr)}), terendah ${lowest.provinceName} (${formatRupiah(lowest.amountIdr)}).`
        );
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Data sorotan UMP tidak tersedia.';
      lines.push('', `Sorotan UMP tidak dapat dimuat: ${message}`);
    }
    return this.withSource(lines.join('\n'));
  }

  private async showAllUmp(year?: number): Promise<string> {
    const records = await this.service.getAllUmp(year);
    const displayYear = records[0]?.year ?? year ?? '';
    return this.withSource([
      `💼 *UMP Seluruh Provinsi${displayYear ? ` — ${displayYear}` : ''}*`,
      ...records.map((record, index) =>
        `${index + 1}. ${record.provinceName}: ${formatRupiah(record.amountIdr)}`
      ),
    ].join('\n'));
  }

  private async showProvinceUmp(args: string[]): Promise<string> {
    const { query, year } = formatYearArgument(args);
    if (!query) return this.help();
    const detail = await this.service.getProvinceUmpDetail(query, year);
    return this.withSource([
      `💼 *UMP ${detail.provinceName} — ${detail.year}*`,
      `Nominal: ${formatRupiah(detail.amountIdr)}`,
      `Kenaikan dari ${detail.previousYear ?? 'tahun sebelumnya'}: ${formatIncrease(detail.increaseIdr, detail.increasePercent)}`,
      `Berlaku: ${detail.effectiveDate}`,
      `Dasar hukum/sumber: ${detail.sourceInstrument}`,
      ...(detail.sourceUrl ? [`URL sumber: ${detail.sourceUrl}`] : []),
    ].join('\n'));
  }

  private async showHistory(province: string): Promise<string> {
    const history = await this.service.getProvinceUmpHistory(province, 10);
    if (history.length === 0) {
      return this.withSource(`Riwayat UMP ${province} belum tersedia.`);
    }
    const provinceName = history[0]?.provinceName || province;
    return this.withSource([
      `📈 *Riwayat UMP ${provinceName}*`,
      ...history.map((record) =>
        `${record.year}: ${formatRupiah(record.amountIdr)}${record.increasePercent === null
          ? ''
          : ` (${record.increaseIdr !== null && record.increaseIdr >= 0 ? '+' : ''}${PERCENT_FORMATTER.format(record.increasePercent)}% dari ${record.previousYear})`}`
      ),
    ].join('\n'));
  }

  private async showUmk(query: string): Promise<string> {
    const { query: area, year } = formatYearArgument(query.split(/\s+/));
    const result = await this.service.getRegencyUmk(area || query, year);
    if (result.fallbackUmp) {
      return this.withSource([
        `ℹ️ UMK ${result.regencyName}${year ? ` tahun ${year}` : ''} belum tercantum di dataset Refnusa.`,
        `UMP ${result.provinceName} (${result.fallbackUmp.year}): ${formatRupiah(result.fallbackUmp.amountIdr)}`,
        `Berlaku: ${result.fallbackUmp.effectiveDate}`,
        `Dasar hukum/sumber: ${result.fallbackUmp.sourceInstrument}`,
      ].join('\n'));
    }
    if (!result.umk) {
      return this.withSource(`Data UMK ${result.regencyName} belum tersedia.`);
    }
    return this.withSource([
      `💼 *UMK ${result.umk.regencyName} — ${result.umk.year}*`,
      `Provinsi: ${result.provinceName}`,
      `Nominal: ${formatRupiah(result.umk.amountIdr)}`,
      `Berlaku: ${result.umk.effectiveDate}`,
      `Dasar hukum/sumber: ${result.umk.sourceInstrument}`,
      ...(result.umk.sourceUrl ? [`URL sumber: ${result.umk.sourceUrl}`] : []),
    ].join('\n'));
  }

  private help(): string {
    return this.withSource(this.helpLines().join('\n'));
  }

  private helpLines(): string[] {
    return [
      '💼 *Panduan UMP/UMK Indonesia*',
      '• Sorotan UMP terbaru: .ump',
      '• Daftar UMP: .ump semua atau .ump list 2026',
      '• Detail UMP provinsi: .ump Jawa Tengah atau .ump jateng 2026',
      '• Riwayat UMP: .ump riwayat Jawa Tengah',
      '• Detail UMK kabupaten/kota: .ump umk Kota Bandung atau .umk Kudus',
      '• Alias perintah: .umr dan .upah',
    ];
  }

  private withSource(message: string): string {
    return `${message}\n${SOURCE}`;
  }
}

export const wageViewModel = new WageViewModel();
