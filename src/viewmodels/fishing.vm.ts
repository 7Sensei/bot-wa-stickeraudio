import {
  FISH_RARITIES,
  FishingStore,
  fishingStore,
  normalizeFishingUserId,
  type FishRarity,
  type FishingPlayerProfile,
} from '../models/fishing.store.js';

interface FishDefinition {
  name: string;
  minKg: number;
  maxKg: number;
  minCoins: number;
  maxCoins: number;
  xp: number;
}

const FISH_CATALOG: Record<FishRarity, readonly FishDefinition[]> = {
  zonk: [
    { name: 'Sepatu Bot Bolong', minKg: 0.1, maxKg: 1.5, minCoins: 0, maxCoins: 5, xp: 2 },
    { name: 'Kaleng Sarden Karatan', minKg: 0.1, maxKg: 0.8, minCoins: 0, maxCoins: 5, xp: 2 },
    { name: 'Kresek Nyangkut', minKg: 0.1, maxKg: 1.2, minCoins: 0, maxCoins: 5, xp: 2 },
    { name: 'Ban Bekas', minKg: 2, maxKg: 8, minCoins: 0, maxCoins: 5, xp: 2 },
  ],
  biasa: [
    { name: 'Ikan Lele', minKg: 0.2, maxKg: 4, minCoins: 20, maxCoins: 45, xp: 10 },
    { name: 'Ikan Mujair', minKg: 0.2, maxKg: 3, minCoins: 20, maxCoins: 45, xp: 10 },
    { name: 'Ikan Nila', minKg: 0.2, maxKg: 3.5, minCoins: 20, maxCoins: 45, xp: 10 },
    { name: 'Ikan Mas', minKg: 0.2, maxKg: 5, minCoins: 20, maxCoins: 45, xp: 10 },
    { name: 'Udang Kali', minKg: 0.05, maxKg: 0.8, minCoins: 20, maxCoins: 45, xp: 10 },
  ],
  langka: [
    { name: 'Ikan Gurame Jumbo', minKg: 2, maxKg: 18, minCoins: 60, maxCoins: 120, xp: 25 },
    { name: 'Ikan Kakap Merah', minKg: 1, maxKg: 15, minCoins: 60, maxCoins: 120, xp: 25 },
    { name: 'Kepiting Bakau', minKg: 0.5, maxKg: 8, minCoins: 60, maxCoins: 120, xp: 25 },
    { name: 'Cumi-Cumi Raksasa', minKg: 1, maxKg: 20, minCoins: 60, maxCoins: 120, xp: 25 },
  ],
  epik: [
    { name: 'Tuna Sirip Biru', minKg: 10, maxKg: 120, minCoins: 180, maxCoins: 350, xp: 60 },
    { name: 'Ikan Marlin', minKg: 15, maxKg: 200, minCoins: 180, maxCoins: 350, xp: 60 },
    { name: 'Pari Manta', minKg: 20, maxKg: 300, minCoins: 180, maxCoins: 350, xp: 60 },
    { name: 'Belut Listrik', minKg: 1, maxKg: 25, minCoins: 180, maxCoins: 350, xp: 60 },
  ],
  legendaris: [
    { name: 'Arwana Emas Super', minKg: 2, maxKg: 20, minCoins: 550, maxCoins: 950, xp: 150 },
    { name: 'Coelacanth Purba', minKg: 30, maxKg: 100, minCoins: 550, maxCoins: 950, xp: 150 },
    { name: 'Hiu Putih Besar', minKg: 500, maxKg: 2000, minCoins: 550, maxCoins: 950, xp: 150 },
  ],
  mitos: [
    { name: 'Hiu Megalodon', minKg: 1000, maxKg: 5000, minCoins: 1500, maxCoins: 3000, xp: 400 },
    { name: 'Leviathan Laut Dalam', minKg: 5000, maxKg: 50000, minCoins: 1500, maxCoins: 3000, xp: 400 },
    { name: 'Naga Air Nusantara', minKg: 100, maxKg: 10000, minCoins: 1500, maxCoins: 3000, xp: 400 },
  ],
};

const RARITY_BADGES: Record<FishRarity, string> = {
  zonk: '🗑️ Zonk',
  biasa: '🐟 Biasa',
  langka: '💎 Langka',
  epik: '✨ Epik',
  legendaris: '👑 Legendaris',
  mitos: '🌊 Mitos',
};

const ROD_NAMES = [
  'Joran Bambu',
  'Joran Fiber',
  'Joran Karbon',
  'Joran Titanium',
  'Joran Trisula Poseidon',
] as const;

const ROD_UPGRADE_COSTS = [250, 800, 2000, 5000] as const;
const COOLDOWN_MS = 60_000;

const ROD_RARITY_WEIGHTS: readonly (readonly number[])[] = [
  [15, 50, 22, 9, 3.5, 0.5],
  [14, 48.5, 23, 9.5, 4, 1],
  [13, 46.5, 24, 10, 5, 1.5],
  [12, 43, 26, 11, 6, 2],
  [10, 39, 28, 13, 7, 3],
];

function jidNumber(userId: string): string {
  return normalizeFishingUserId(userId).split('@')[0] || userId;
}

function displayNameFor(senderJid: string, senderName?: string): string {
  return senderName?.trim() || jidNumber(senderJid);
}

function safeDisplayName(value: string): string {
  return value.replace(/@/g, '').replace(/[\r\n]/g, ' ').trim() || 'Pemancing';
}

function randomUnit(randomFn: () => number): number {
  const value = randomFn();
  if (!Number.isFinite(value)) throw new Error('Sumber angka acak tidak valid.');
  return Math.min(0.9999999999999999, Math.max(0, value));
}

function randomInteger(minimum: number, maximum: number, randomFn: () => number): number {
  return minimum + Math.floor(randomUnit(randomFn) * (maximum - minimum + 1));
}

function pickRarity(rodLevel: number, randomFn: () => number): FishRarity {
  const weights = ROD_RARITY_WEIGHTS[rodLevel - 1]!;
  const roll = randomUnit(randomFn) * 100;
  let cumulative = 0;
  for (const [index, rarity] of FISH_RARITIES.entries()) {
    cumulative += weights[index]!;
    if (roll < cumulative) return rarity;
  }
  return 'mitos';
}

function formatWeight(weightKg: number): string {
  return `${weightKg.toFixed(2)} kg`;
}

export class FishingViewModel {
  private readonly playerQueues = new Map<string, Promise<void>>();

  constructor(
    private readonly store: FishingStore,
    private readonly nowFn: () => number = Date.now,
    private readonly randomFn: () => number = Math.random
  ) {}

  async handleCommand(
    command: string,
    args: readonly string[],
    senderJid: string,
    senderName?: string
  ): Promise<string> {
    const normalizedCommand = command.toLowerCase();
    const subcommand = args[0]?.toLowerCase();
    if (normalizedCommand === 'topmancing' || subcommand === 'top') {
      return this.getLeaderboard();
    }
    if (normalizedCommand === 'tasikan' || subcommand === 'tas' || subcommand === 'profil') {
      return this.getProfile(senderJid, senderName);
    }
    if (subcommand === 'help') return this.getHelp();
    if (subcommand === 'upgrade' || subcommand === 'joran') {
      return this.withPlayerLock(senderJid, () => this.upgradeRod(senderJid, senderName));
    }
    return this.withPlayerLock(senderJid, () => this.fish(senderJid, senderName));
  }

  private async fish(senderJid: string, senderName?: string): Promise<string> {
    const player = await this.getPlayerWithName(senderJid, senderName);
    const now = this.nowFn();
    const elapsed = now - player.lastFishedAt;
    if (player.totalCatches > 0 && elapsed < COOLDOWN_MS) {
      const remainingSeconds = Math.ceil((COOLDOWN_MS - elapsed) / 1000);
      return `⏳ Kailmu masih menunggu! Coba mancing lagi dalam *${remainingSeconds} detik*.`;
    }

    const rarity = pickRarity(player.rodLevel, this.randomFn);
    const fishList = FISH_CATALOG[rarity];
    const fish = fishList[randomInteger(0, fishList.length - 1, this.randomFn)]!;
    const weightKg = Math.round(
      (fish.minKg + randomUnit(this.randomFn) * (fish.maxKg - fish.minKg)) * 100
    ) / 100;
    const baseCoins = randomInteger(fish.minCoins, fish.maxCoins, this.randomFn);
    const valueCoins = Math.floor(baseCoins * (1 + (player.rodLevel - 1) * 0.1));

    player.coins += valueCoins;
    player.xp += fish.xp;
    player.totalCatches += 1;
    player.lastFishedAt = now;
    player.rarityCounts[rarity] += 1;
    const leveledUp: number[] = [];
    while (player.xp >= player.level * 100) {
      player.xp -= player.level * 100;
      player.level += 1;
      leveledUp.push(player.level);
    }

    if (
      rarity !== 'zonk' &&
      (!player.bestCatch || weightKg > player.bestCatch.weightKg)
    ) {
      player.bestCatch = { name: fish.name, rarity, weightKg, valueCoins };
    }

    await this.store.upsertPlayer(player);
    const levelText = leveledUp.length
      ? `\n🎉 *Naik Level!* Sekarang Level ${player.level}.`
      : '';
    return (
      `🎣 *Mancing Mania*\n\n` +
      `Kailmu mendapat: *${fish.name}*\n` +
      `Kelangkaan: ${RARITY_BADGES[rarity]}\n` +
      `Berat: ${formatWeight(weightKg)}\n` +
      `Hasil: *+${valueCoins} koin* dan *+${fish.xp} XP*\n` +
      `Saldo koin: *${player.coins}*\n` +
      levelText
    );
  }

  private async getProfile(senderJid: string, senderName?: string): Promise<string> {
    const player = await this.getPlayerWithName(senderJid, senderName);
    const xpRequired = player.level * 100;
    const progress = Math.min(10, Math.floor((player.xp / xpRequired) * 10));
    const xpBar = `${'▓'.repeat(progress)}${'░'.repeat(10 - progress)}`;
    const bestCatch = player.bestCatch
      ? `${player.bestCatch.name} (${formatWeight(player.bestCatch.weightKg)}, ${RARITY_BADGES[player.bestCatch.rarity]})`
      : 'Belum ada rekor';
    const rarityLines = FISH_RARITIES.map(
      (rarity) => `• ${RARITY_BADGES[rarity]}: ${player.rarityCounts[rarity]}`
    );
    return (
      `🎒 *Tas Pemancing*\n\n` +
      `Nama/Tag: *${player.displayName}*\n` +
      `Level: *${player.level}* — ${player.xp}/${xpRequired} XP\n` +
      `[${xpBar}]\n` +
      `Saldo koin: *${player.coins}*\n` +
      `Joran aktif: *Lv. ${player.rodLevel} ${ROD_NAMES[player.rodLevel - 1]}*\n` +
      `Total tangkapan: *${player.totalCatches}*\n` +
      `Rekor ikan terberat: *${bestCatch}*\n\n` +
      `*Rincian tangkapan:*\n${rarityLines.join('\n')}`
    );
  }

  private async upgradeRod(senderJid: string, senderName?: string): Promise<string> {
    const player = await this.getPlayerWithName(senderJid, senderName);
    if (player.rodLevel >= ROD_NAMES.length) {
      return `🏆 Joranmu sudah maksimal: *Lv. 5 ${ROD_NAMES[4]}*.`;
    }
    const nextLevel = player.rodLevel + 1;
    const cost = ROD_UPGRADE_COSTS[player.rodLevel - 1]!;
    if (player.coins < cost) {
      return (
        `🪝 Upgrade ke *Lv. ${nextLevel} ${ROD_NAMES[nextLevel - 1]}* membutuhkan *${cost} koin*.\n` +
        `Saldo saat ini: *${player.coins} koin*.`
      );
    }

    player.coins -= cost;
    player.rodLevel = nextLevel;
    await this.store.upsertPlayer(player);
    return (
      `✨ Joran berhasil ditingkatkan!\n` +
      `Joran aktif: *Lv. ${player.rodLevel} ${ROD_NAMES[player.rodLevel - 1]}*\n` +
      `Sisa saldo: *${player.coins} koin*.\n` +
      `Peluang ikan langka dan bonus koinmu meningkat.`
    );
  }

  private async getLeaderboard(): Promise<string> {
    const players = await this.store.getLeaderboard(10);
    if (players.length === 0) {
      return '🏆 Belum ada pemancing di papan peringkat. Ketik *.mancing* untuk mulai!';
    }
    const rows = players.map((player, index) => {
      const name = safeDisplayName(player.displayName || jidNumber(player.userId));
      return `${index + 1}. *${name}* — 🪙 ${player.coins} koin | Lv. ${player.level}`;
    });
    return `🏆 *Top Pemancing*\n\n${rows.join('\n')}`;
  }

  private async getPlayerWithName(
    senderJid: string,
    senderName?: string
  ): Promise<FishingPlayerProfile> {
    const player = await this.store.getPlayer(senderJid);
    player.displayName = senderName?.trim() || player.displayName || displayNameFor(senderJid);
    return player;
  }

  private async withPlayerLock<T>(userId: string, operation: () => Promise<T>): Promise<T> {
    const key = normalizeFishingUserId(userId);
    const previous = this.playerQueues.get(key) ?? Promise.resolve();
    let release!: () => void;
    const lock = new Promise<void>((resolve) => {
      release = resolve;
    });
    const queue = previous.then(() => lock);
    this.playerQueues.set(key, queue);
    await previous;
    try {
      return await operation();
    } finally {
      release();
      if (this.playerQueues.get(key) === queue) this.playerQueues.delete(key);
    }
  }

  private getHelp(): string {
    return (
      `🎣 *Mancing Mania — Panduan*\n\n` +
      `• *.mancing* — lempar kail (cooldown 60 detik)\n` +
      `• *.mancing tas* / *.mancing profil* / *.tasikan* — lihat profil dan isi tas\n` +
      `• *.mancing upgrade* / *.mancing joran* — tingkatkan joran\n` +
      `• *.mancing top* / *.topmancing* — lihat Top 10 pemancing\n` +
      `• *.mancing help* — tampilkan panduan ini`
    );
  }
}

export const fishingViewModel = new FishingViewModel(fishingStore);
