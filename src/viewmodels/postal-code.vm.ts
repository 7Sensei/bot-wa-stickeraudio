import {
  postalCodeService,
  type PostalCodeEntry,
} from '../models/postal-code.service.js';

export interface PostalCodeServiceContract {
  lookupByPostalCode(code: string): Promise<PostalCodeEntry[]>;
  searchByArea(rawQuery: string, limit?: number): Promise<PostalCodeEntry[]>;
  listProvinces(): Promise<string[]>;
  listRegencies(provinceQuery?: string): Promise<string[]>;
}

const SOURCE = 'Sumber: Direktori Kode Pos Indonesia (kodepos.api.hizb.or.id)';

function formatEntry(entry: PostalCodeEntry, index?: number): string {
  return [
    `${index === undefined ? '📮' : `${index + 1}.`} *${entry.postalCode}*`,
    `   Desa/Kel.: ${entry.village}`,
    `   Kecamatan: ${entry.district || '-'}`,
    `   Kab./Kota: ${entry.regency || '-'}`,
    `   Provinsi: ${entry.province || '-'}`,
  ].join('\n');
}

export class PostalCodeViewModel {
  constructor(private readonly service: PostalCodeServiceContract = postalCodeService) {}

  async handleCommand(rawInput: string): Promise<string> {
    return this.execute(rawInput);
  }

  async execute(rawInput: string): Promise<string> {
    const [first, ...args] = rawInput.trim().replace(/^[.!/]+/, '').split(/\s+/).filter(Boolean);
    const command = (first || '').toLocaleLowerCase('id-ID');
    const aliases = new Set(['kodepos', 'pos', 'postal', 'cekkodepos']);
    const inputArgs = aliases.has(command) ? args : [first || '', ...args].filter(Boolean);
    const subcommand = inputArgs[0]?.toLocaleLowerCase('id-ID');
    try {
      if (!inputArgs.length || subcommand === 'help') return this.help();
      if (subcommand === 'provinsi') return await this.showProvinces();
      if (subcommand === 'kab') return await this.showRegencies(inputArgs.slice(1).join(' ').trim());
      const query = inputArgs.join(' ').trim();
      if (/^\d{5}$/.test(query)) return await this.lookupPostalCode(query);
      return await this.searchArea(query);
    } catch (error) {
      const message = error instanceof Error
        ? error.message
        : 'Terjadi kesalahan saat mencari kode pos.';
      return this.withSource(`❌ ${message}`);
    }
  }

  private async lookupPostalCode(code: string): Promise<string> {
    const entries = await this.service.lookupByPostalCode(code);
    if (entries.length === 0) return this.withSource(`Kode pos ${code} tidak ditemukan.`);
    return this.withSource([
      `📮 *Detail Kode Pos ${code}*`,
      ...entries.slice(0, 10).map((entry) => formatEntry(entry)),
      ...(entries.length > 10 ? [`… dan ${entries.length - 10} wilayah lainnya.`] : []),
    ].join('\n\n'));
  }

  private async searchArea(query: string): Promise<string> {
    if (!query) return this.help();
    const entries = await this.service.searchByArea(query, 10);
    if (entries.length === 0) {
      return this.withSource(`Tidak ditemukan hasil kode pos untuk "${query}".`);
    }
    return this.withSource([
      `🔎 *Hasil kode pos: ${query}*`,
      ...entries.slice(0, 10).map((entry, index) => formatEntry(entry, index)),
    ].join('\n\n'));
  }

  private async showProvinces(): Promise<string> {
    const provinces = await this.service.listProvinces();
    return this.withSource([
      `🗺️ *Provinsi di Indonesia (${provinces.length})*`,
      ...provinces.map((province, index) => `${index + 1}. ${province}`),
    ].join('\n'));
  }

  private async showRegencies(province: string): Promise<string> {
    if (!province) {
      return this.withSource('Gunakan .kodepos kab <nama provinsi>, contoh: .kodepos kab Jawa Tengah.');
    }
    const regencies = await this.service.listRegencies(province);
    return this.withSource([
      `🗺️ *Kabupaten/Kota — ${province} (${regencies.length})*`,
      ...(regencies.length
        ? regencies.map((regency, index) => `${index + 1}. ${regency}`)
        : ['Tidak ditemukan kabupaten/kota untuk provinsi tersebut.']),
    ].join('\n'));
  }

  private withSource(message: string): string {
    return `${message}\n${SOURCE}`;
  }

  private help(): string {
    return [
      '📮 *Panduan Kode Pos Indonesia*',
      '• Cari kode pos: .kodepos 10110',
      '• Cari nama wilayah: .kodepos Gambir',
      '• Cari desa dan kabupaten: .kodepos Kalirejo, Kudus',
      '• Cari bertingkat: .kodepos Sukolilo, Pati, Jawa Tengah',
      '• Daftar provinsi: .kodepos provinsi',
      '• Daftar kabupaten/kota: .kodepos kab Jawa Tengah',
      SOURCE,
    ].join('\n');
  }
}

export const postalCodeViewModel = new PostalCodeViewModel();
