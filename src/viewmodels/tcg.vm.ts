import {
  isKnownTcgAlias,
  normalizeTcgSlug,
  tcgService,
  TcgServiceError,
  type TcgPriceHistoryEntry,
  type TcgProduct,
  type TcgProductDetail,
  type TcgSet,
  type TcgSummary,
} from '../models/tcg.service.js';

export interface TcgServiceContract {
  getTcgs(): Promise<TcgSummary[]>;
  getSets(tcgSlug: string): Promise<TcgSet[]>;
  searchProducts(params: {
    tcg?: string;
    query: string;
    type?: 'card' | 'sealed';
  }): Promise<TcgProduct[]>;
  getProductDetail(productId: string | number): Promise<TcgProductDetail>;
  getPriceHistory(productId: string | number): Promise<TcgPriceHistoryEntry[]>;
}

export interface TcgCommandResult {
  text: string;
  imageUrl?: string;
}

const usdFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
});

function usd(value: number | null): string {
  return value === null ? 'N/A' : usdFormatter.format(value);
}

function cleanHtml(value: string): string {
  return value
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_match, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_match, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function formatVariant(variant: TcgProduct['prices'][number]): string {
  return [
    variant.printing,
    `Market ${usd(variant.market)}`,
    `Mid ${usd(variant.mid)}`,
    `Low ${usd(variant.low)}`,
    `High ${usd(variant.high)}`,
  ].join(' | ');
}

function formatProduct(product: TcgProduct, index: number): string {
  const primaryPrice = product.prices[0];
  const price = primaryPrice
    ? `Market ${usd(primaryPrice.market)} | Low–High ${usd(primaryPrice.low)}–${usd(primaryPrice.high)}`
    : 'Harga TCGplayer tidak tersedia';
  return [
    `${index + 1}. *${product.name}* (ID: ${product.id})`,
    `• Kode: ${product.code || '-'}`,
    `• Set: ${product.setName || '-'}`,
    `• Game: ${product.tcgName || '-'}`,
    `• ${price}`,
  ].join('\n');
}

function attributeLabel(key: string): string {
  if (/^(description|oracle.?text|effect|card.?text)$/i.test(key)) return 'Teks';
  if (/^artist$/i.test(key)) return 'Ilustrator';
  return key;
}

function attributeValue(value: unknown): string {
  if (typeof value === 'string') return cleanHtml(value);
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map(attributeValue).filter(Boolean).join(', ');
  if (value && typeof value === 'object') return cleanHtml(JSON.stringify(value));
  return '';
}

function formatDetail(product: TcgProductDetail): string {
  const lines = [
    `🃏 *${product.name}*`,
    `• ID: ${product.id}`,
    `• Kode: ${product.code || '-'}`,
    `• TCG: ${product.tcgName || '-'}`,
    `• Set: ${product.setName || '-'}`,
    `• Tipe: ${product.type || '-'}`,
    '*Varian dan harga TCGplayer:*',
    ...(product.prices.length > 0
      ? product.prices.map((variant) => `• ${formatVariant(variant)}`)
      : ['• Harga varian tidak tersedia.']),
  ];
  for (const [key, value] of Object.entries(product.attributes)) {
    const text = attributeValue(value);
    if (text) lines.push(`• ${attributeLabel(key)}: ${text}`);
  }
  if (product.imageUrl && !product.isSilhouette) {
    lines.push(`Gambar: ${product.imageUrl}`);
  } else {
    lines.push('Gambar kartu tidak tersedia (gambar placeholder).');
  }
  lines.push('Sumber: API TCG (TCGplayer)');
  return lines.join('\n');
}

function formatHistory(entries: TcgPriceHistoryEntry[]): string {
  if (entries.length === 0) {
    return 'Riwayat harga harian tidak tersedia.\nSumber: API TCG (TCGplayer)';
  }
  return [
    '📈 *Riwayat Harga TCGplayer*',
    ...entries.map((entry) =>
      `• ${entry.date} | ${entry.printing} | Market ${usd(entry.market)} | Mid ${usd(entry.mid)}`
    ),
    'Sumber: API TCG (TCGplayer)',
  ].join('\n');
}

export class TcgViewModel {
  constructor(private readonly service: TcgServiceContract = tcgService) {}

  async execute(args: readonly string[]): Promise<string> {
    return (await this.handleCommandResult(args)).text;
  }

  async handleCommand(args: readonly string[]): Promise<string> {
    return this.execute(args);
  }

  async handleCommandResult(args: readonly string[]): Promise<TcgCommandResult> {
    if (args.length === 0) return { text: this.help() };
    const command = args[0]!.toLowerCase();

    if (command === 'list' || command === 'games') {
      return {
        text: await this.handleError(async () =>
          this.formatTcgs(await this.service.getTcgs())
        ),
      };
    }
    if (command === 'sets') {
      if (args.length !== 2) return { text: 'Gunakan .tcg sets <tcg>, contoh: .tcg sets pokemon.' };
      return {
        text: await this.handleError(async () => this.formatSets(
          args[1]!,
          await this.service.getSets(args[1]!)
        )),
      };
    }
    if (command === 'detail' || command === 'id') {
      if (args.length !== 2) {
        return { text: 'Gunakan .tcg detail <id>, contoh: .tcg detail 253325.' };
      }
      try {
        const product = await this.service.getProductDetail(args[1]!);
        const result: TcgCommandResult = { text: formatDetail(product) };
        if (product.imageUrl && !product.isSilhouette) result.imageUrl = product.imageUrl;
        return result;
      } catch (error) {
        if (error instanceof TcgServiceError) return { text: `❌ ${error.message}` };
        throw error;
      }
    }
    if (command === 'history' || command === 'harga') {
      if (args.length !== 2) {
        return { text: 'Gunakan .tcg history <id>, contoh: .tcg history 253325.' };
      }
      return {
        text: await this.handleError(async () =>
          formatHistory(await this.service.getPriceHistory(args[1]!))
        ),
      };
    }
    if (command === 'search') {
      const query = args.slice(1).join(' ').trim();
      if (!query) return { text: 'Gunakan .tcg search <nama_atau_kode>.' };
      return { text: await this.search({ query }) };
    }

    if (args.length > 1) {
      return {
        text: await this.handleError(async () => {
          const slug = await this.findTcgSlug(args[0]!);
          return slug
            ? this.search({ tcg: slug, query: args.slice(1).join(' ') })
            : this.search({ query: args.join(' ') });
        }),
      };
    }
    return { text: await this.search({ query: args.join(' ') }) };
  }

  private async findTcgSlug(input: string): Promise<string | null> {
    const normalized = normalizeTcgSlug(input);
    if (!normalized) return null;
    if (isKnownTcgAlias(input)) return normalized;
    const tcgs = await this.service.getTcgs();
    const match = tcgs.find((tcg) =>
      normalizeTcgSlug(tcg.slug) === normalized ||
      tcg.name.toLowerCase().replace(/[\s_]+/g, '-') === input.toLowerCase()
    );
    return match ? normalizeTcgSlug(match.slug) : null;
  }

  private async search(params: { tcg?: string; query: string }): Promise<string> {
    return this.handleError(async () => {
      const products = await this.service.searchProducts(params);
      if (products.length === 0) {
        return `Tidak ada kartu/produk yang cocok dengan "${params.query}".\nSumber: API TCG (TCGplayer)`;
      }
      return [
        `🔎 *Hasil TCG${params.tcg ? ` (${params.tcg})` : ''}: ${params.query}*`,
        ...products.slice(0, 5).map(formatProduct),
        'Lihat detail: .tcg detail <id>',
        'Sumber: API TCG (TCGplayer)',
      ].join('\n');
    });
  }

  private formatTcgs(tcgs: TcgSummary[]): string {
    if (tcgs.length === 0) return 'Daftar TCG tidak tersedia.\nSumber: API TCG (TCGplayer)';
    return [
      '🃏 *Game TCG yang tersedia*',
      ...tcgs.map((tcg) => `• ${tcg.name} — \`${tcg.slug}\``),
      'Sumber: API TCG (TCGplayer)',
    ].join('\n');
  }

  private formatSets(slug: string, sets: TcgSet[]): string {
    if (sets.length === 0) {
      return `Set untuk TCG "${slug}" tidak ditemukan.\nSumber: API TCG (TCGplayer)`;
    }
    return [
      `📚 *Set ${normalizeTcgSlug(slug) || slug}*`,
      ...sets.map((set) =>
        `• ${set.name}${set.code ? ` (${set.code})` : ''}${set.releaseDate ? ` — ${set.releaseDate}` : ''}`
      ),
      'Sumber: API TCG (TCGplayer)',
    ].join('\n');
  }

  private async handleError(operation: () => Promise<string>): Promise<string> {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof TcgServiceError) return `❌ ${error.message}`;
      throw error;
    }
  }

  private help(): string {
    return [
      'Gunakan perintah TCG berikut:',
      '• .tcg list — daftar game TCG',
      '• .tcg sets <tcg> — daftar set/ekspansi',
      '• .tcg <tcg> <nama_atau_kode> — cari dalam satu game',
      '• .tcg search <nama_atau_kode> — cari lintas game',
      '• .tcg detail <id> — detail kartu dan varian harga',
      '• .tcg history <id> — riwayat harga harian',
      'Contoh slug: one-piece (op), pokemon (pkmn), yugioh (ygo), magic (mtg).',
    ].join('\n');
  }
}

export const tcgViewModel = new TcgViewModel();
