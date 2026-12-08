import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { config } from '../config/index.js';
import { logger } from '../utils/logger.js';
import { openVault } from './vault.js';
import { parseManifest, type TebakItem } from './tebak-manifest.js';

const MAX_IMAGE_BYTES = 1.5 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 15_000;

export interface TebakRepositoryDeps {
  vaultFile?: string;
  getPassword?: () => string;
  urlTemplate?: string;
  cacheDir?: string;
  maxCacheBytes?: number;
  cooldownMs?: number;
  now?: () => number;
  readFile?: (filePath: string) => Promise<Buffer>;
  fetchFn?: typeof fetch;
}

/**
 * Menggabungkan daftar angka level berurutan menjadi rentang ringkas, misal "1-3, 5, 7-9".
 */
export function formatLevelRange(levels: number[]): string {
  if (levels.length === 0) return '-';
  const sorted = [...new Set(levels)].sort((a, b) => a - b);
  const ranges: string[] = [];
  let start = sorted[0]!;
  let prev = start;

  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i]!;
    if (cur === prev + 1) {
      prev = cur;
    } else {
      ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
      start = cur;
      prev = cur;
    }
  }
  ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
  return ranges.join(', ');
}

export class TebakRepository {
  private byLevel = new Map<number, TebakItem[]>();
  private levels: number[] = [];
  private totalItems = 0;
  private loaded = false;

  private decks = new Map<string, TebakItem[]>();
  private initializedDecks = new Set<string>();
  private lastAskByChat = new Map<string, number>();

  private readonly vaultFile: string;
  private readonly getPassword: () => string;
  private readonly urlTemplate: string;
  private readonly cacheDir: string;
  private readonly maxCacheBytes: number;
  private readonly cooldownMs: number;
  private readonly now: () => number;
  private readonly readFile: (filePath: string) => Promise<Buffer>;
  private readonly fetchFn: typeof fetch;

  constructor(deps: TebakRepositoryDeps = {}) {
    this.vaultFile = deps.vaultFile ?? config.tebakVaultFile;
    this.getPassword = deps.getPassword ?? (() => config.tebakVaultPassword);
    this.urlTemplate = deps.urlTemplate ?? config.tebakImageUrlTemplate;
    this.cacheDir = deps.cacheDir ?? path.resolve(process.cwd(), 'cache', 'tebak');
    this.maxCacheBytes = deps.maxCacheBytes ?? config.tebakImageCacheMB * 1024 * 1024;
    this.cooldownMs = deps.cooldownMs ?? 5_000;
    this.now = deps.now ?? (() => Date.now());
    this.readFile = deps.readFile ?? ((p) => fs.readFile(p));
    this.fetchFn = deps.fetchFn ?? fetch;
  }

  /**
   * Memeriksa apakah password vault dan URL template valid
   */
  isConfigured(): boolean {
    const pwd = this.getPassword();
    if (!pwd || !this.urlTemplate) return false;
    return this.urlTemplate.startsWith('https://') && this.urlTemplate.includes('{file}');
  }

  isOnCooldown(chatId: string): boolean {
    const last = this.lastAskByChat.get(chatId);
    return last !== undefined && this.now() - last < this.cooldownMs;
  }

  markAsked(chatId: string): void {
    this.lastAskByChat.set(chatId, this.now());
  }

  /**
   * Memuat data soal dari file vault terenkripsi secara lazy (hanya sekali di memori)
   */
  async ensureLoaded(): Promise<void> {
    if (this.loaded) return;

    const password = this.getPassword();
    const blob = await this.readFile(this.vaultFile);
    const plain = openVault(blob, password);
    const parsedJson = JSON.parse(plain.toString('utf8')) as unknown;
    const { items, skipped } = parseManifest(parsedJson);

    logger.info({ items: items.length, skipped }, 'Vault soal tebak gambar dimuat ke memori');

    if (items.length === 0) {
      throw new Error('Tidak ada soal valid di dalam vault.');
    }

    const grouped = new Map<number, TebakItem[]>();
    for (const item of items) {
      const arr = grouped.get(item.level);
      if (arr) {
        arr.push(item);
      } else {
        grouped.set(item.level, [item]);
      }
    }

    this.byLevel = grouped;
    this.levels = Array.from(grouped.keys()).sort((a, b) => a - b);
    this.totalItems = items.length;
    this.loaded = true;
  }

  getLevels(): number[] {
    return this.levels;
  }

  getLevelRangeText(): string {
    return formatLevelRange(this.levels);
  }

  getTotalItems(): number {
    return this.totalItems;
  }

  hasLevel(level: number): boolean {
    return this.byLevel.has(level);
  }

  getLevelCount(level: number): number {
    return this.byLevel.get(level)?.length ?? 0;
  }

  /**
   * Mengambil satu soal acak dari level tertentu tanpa pengulangan per chatId+level
   */
  drawFromLevel(chatId: string, level: number): { item: TebakItem; reshuffled: boolean } | null {
    const pool = this.byLevel.get(level);
    if (!pool || pool.length === 0) return null;

    const key = `${chatId}:${level}`;
    let deck = this.decks.get(key);
    let reshuffled = false;

    if (!deck || deck.length === 0) {
      if (this.initializedDecks.has(key)) {
        reshuffled = true;
      }
      deck = [...pool];
      for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = deck[i]!;
        deck[i] = deck[j]!;
        deck[j] = tmp;
      }
      this.decks.set(key, deck);
      this.initializedDecks.add(key);
    }

    const item = deck.pop()!;
    return { item, reshuffled };
  }

  private buildImageUrl(item: TebakItem): string {
    return this.urlTemplate
      .replaceAll('{level}', String(item.level))
      .replaceAll('{file}', encodeURIComponent(item.file));
  }

  private safeUrlForLog(url: string): string {
    return url.split('?')[0] ?? url;
  }

  /**
   * Mengunduh gambar soal dari GitHub Pages dan menyimpannya ke cache disk LRU
   */
  async getImageBuffer(item: TebakItem): Promise<Buffer> {
    await fs.mkdir(this.cacheDir, { recursive: true });
    const cacheFile = path.join(this.cacheDir, `l${item.level}-${item.file}`);

    if (fsSync.existsSync(cacheFile)) {
      const nowSec = this.now() / 1000;
      await fs.utimes(cacheFile, nowSec, nowSec).catch(() => {});
      return await fs.readFile(cacheFile);
    }

    const url = this.buildImageUrl(item);
    const res = await this.fetchFn(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} saat mengunduh gambar (${this.safeUrlForLog(url)})`);
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!contentType.startsWith('image/')) {
      throw new Error(`Content-Type bukan gambar (${contentType || 'kosong'})`);
    }

    const lenHeader = Number(res.headers.get('content-length') || 0);
    if (lenHeader > MAX_IMAGE_BYTES) {
      throw new Error('Ukuran gambar melebihi batas 1.5 MB');
    }

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0 || buf.length > MAX_IMAGE_BYTES) {
      throw new Error('Ukuran gambar tidak valid atau melebihi 1.5 MB');
    }

    await fs.writeFile(cacheFile, buf);
    await this.enforceCacheLimit();
    return buf;
  }

  private async enforceCacheLimit(): Promise<void> {
    if (this.maxCacheBytes <= 0) return;

    const entries = await fs.readdir(this.cacheDir, { withFileTypes: true });
    const files: { path: string; size: number; atimeMs: number }[] = [];
    let totalSize = 0;

    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const fullPath = path.join(this.cacheDir, entry.name);
      try {
        const st = await fs.stat(fullPath);
        totalSize += st.size;
        files.push({ path: fullPath, size: st.size, atimeMs: st.atimeMs || st.mtimeMs });
      } catch {
        // Abaikan file yang gagal di-stat
      }
    }

    if (totalSize <= this.maxCacheBytes) return;

    files.sort((a, b) => a.atimeMs - b.atimeMs);
    for (const f of files) {
      if (totalSize <= this.maxCacheBytes) break;
      try {
        await fs.unlink(f.path);
        totalSize -= f.size;
      } catch {
        // Abaikan
      }
    }
  }
}
