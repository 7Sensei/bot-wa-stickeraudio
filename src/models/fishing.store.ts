import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const FISH_RARITIES = [
  'zonk',
  'biasa',
  'langka',
  'epik',
  'legendaris',
  'mitos',
] as const;

export type FishRarity = (typeof FISH_RARITIES)[number];

export interface FishingBestCatch {
  name: string;
  rarity: FishRarity;
  weightKg: number;
  valueCoins: number;
}

export interface FishingPlayerProfile {
  userId: string;
  displayName: string;
  coins: number;
  xp: number;
  level: number;
  rodLevel: number;
  totalCatches: number;
  lastFishedAt: number;
  bestCatch?: FishingBestCatch;
  rarityCounts: Record<FishRarity, number>;
}

const EMPTY_RARITY_COUNTS = (): Record<FishRarity, number> => ({
  zonk: 0,
  biasa: 0,
  langka: 0,
  epik: 0,
  legendaris: 0,
  mitos: 0,
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isFishRarity(value: unknown): value is FishRarity {
  return FISH_RARITIES.includes(value as FishRarity);
}

function isBestCatch(value: unknown): value is FishingBestCatch {
  return isRecord(value) &&
    typeof value.name === 'string' &&
    isFishRarity(value.rarity) &&
    isNonNegativeNumber(value.weightKg) &&
    isNonNegativeNumber(value.valueCoins);
}

function isFishingPlayer(value: unknown): value is FishingPlayerProfile {
  if (!isRecord(value) || !isRecord(value.rarityCounts)) return false;
  const rarityCounts = value.rarityCounts;
  return typeof value.userId === 'string' &&
    typeof value.displayName === 'string' &&
    isNonNegativeNumber(value.coins) &&
    isNonNegativeNumber(value.xp) &&
    Number.isInteger(value.level) && Number(value.level) >= 1 &&
    Number.isInteger(value.rodLevel) && Number(value.rodLevel) >= 1 &&
    Number(value.rodLevel) <= 5 &&
    Number.isInteger(value.totalCatches) && Number(value.totalCatches) >= 0 &&
    isNonNegativeNumber(value.lastFishedAt) &&
    (value.bestCatch === undefined || isBestCatch(value.bestCatch)) &&
    FISH_RARITIES.every((rarity) => isNonNegativeNumber(rarityCounts[rarity]));
}

export function normalizeFishingUserId(userId: string): string {
  const normalized = userId.trim().toLowerCase();
  if (!normalized) throw new Error('ID pemancing tidak boleh kosong.');
  const separator = normalized.indexOf('@');
  if (separator === -1) return normalized.replace(/:\d+$/, '');
  const localPart = normalized.slice(0, separator).replace(/:\d+$/, '');
  const server = normalized.slice(separator + 1);
  if (!localPart || !server || server.includes('@')) {
    throw new Error('Format ID pemancing tidak valid.');
  }
  return `${localPart}@${server}`;
}

function clonePlayer(player: FishingPlayerProfile): FishingPlayerProfile {
  return {
    ...player,
    rarityCounts: { ...player.rarityCounts },
    ...(player.bestCatch ? { bestCatch: { ...player.bestCatch } } : {}),
  };
}

function createDefaultPlayer(userId: string): FishingPlayerProfile {
  return {
    userId,
    displayName: userId.split('@')[0] || userId,
    coins: 0,
    xp: 0,
    level: 1,
    rodLevel: 1,
    totalCatches: 0,
    lastFishedAt: 0,
    rarityCounts: EMPTY_RARITY_COUNTS(),
  };
}

export class FishingStore {
  private readonly filePath: string;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(filePath = path.resolve(process.cwd(), 'data', 'fishing.json')) {
    this.filePath = path.resolve(filePath);
  }

  async getPlayer(userId: string): Promise<FishingPlayerProfile> {
    const normalizedId = normalizeFishingUserId(userId);
    const player = (await this.readAll()).find((entry) => entry.userId === normalizedId);
    return player ? clonePlayer(player) : createDefaultPlayer(normalizedId);
  }

  async upsertPlayer(player: FishingPlayerProfile): Promise<FishingPlayerProfile> {
    return this.serialize(async () => {
      const normalizedPlayer: FishingPlayerProfile = {
        ...player,
        userId: normalizeFishingUserId(player.userId),
        displayName: player.displayName.trim() || player.userId,
        rarityCounts: { ...player.rarityCounts },
        ...(player.bestCatch ? { bestCatch: { ...player.bestCatch } } : {}),
      };
      if (!isFishingPlayer(normalizedPlayer)) {
        throw new Error('Data profil pemancing tidak valid.');
      }

      const players = await this.readAll();
      const index = players.findIndex((entry) => entry.userId === normalizedPlayer.userId);
      if (index >= 0) players[index] = normalizedPlayer;
      else players.push(normalizedPlayer);
      await this.writeAll(players);
      return clonePlayer(normalizedPlayer);
    });
  }

  async getLeaderboard(limit = 10): Promise<FishingPlayerProfile[]> {
    if (!Number.isInteger(limit) || limit < 0) {
      throw new Error('Batas papan peringkat harus berupa bilangan bulat non-negatif.');
    }
    return (await this.readAll())
      .sort((left, right) => right.coins - left.coins || right.xp - left.xp)
      .slice(0, limit)
      .map(clonePlayer);
  }

  private async readAll(): Promise<FishingPlayerProfile[]> {
    let content: string;
    try {
      content = await readFile(this.filePath, 'utf8');
    } catch (error) {
      if (isRecord(error) && error.code === 'ENOENT') return [];
      throw error;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(content);
    } catch (error) {
      throw new Error(`File data mancing bukan JSON yang valid: ${this.filePath}`, {
        cause: error,
      });
    }
    if (!Array.isArray(parsed) || !parsed.every(isFishingPlayer)) {
      throw new Error(`Struktur file data mancing tidak valid: ${this.filePath}`);
    }
    return parsed.map((player) => ({
      ...player,
      userId: normalizeFishingUserId(player.userId),
      rarityCounts: { ...player.rarityCounts },
      ...(player.bestCatch ? { bestCatch: { ...player.bestCatch } } : {}),
    }));
  }

  private async writeAll(players: FishingPlayerProfile[]): Promise<void> {
    const temporaryPath = `${this.filePath}.tmp`;
    await mkdir(path.dirname(this.filePath), { recursive: true });
    try {
      await writeFile(temporaryPath, `${JSON.stringify(players, null, 2)}\n`, 'utf8');
      await rename(temporaryPath, this.filePath);
    } catch (error) {
      await rm(temporaryPath, { force: true });
      throw error;
    }
  }

  private async serialize<T>(operation: () => Promise<T>): Promise<T> {
    const previous = this.writeQueue;
    let release!: () => void;
    this.writeQueue = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await operation();
    } finally {
      release();
    }
  }
}

export const fishingStore = new FishingStore();
