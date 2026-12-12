import {
  freeFireService,
  type FreeFireBanStatus,
  type FreeFireCraftlandMap,
  type FreeFireModeStats,
  type FreeFirePlayerInfo,
  type FreeFirePlayerStats,
  type FreeFireRegionInput,
  type FreeFireWishlistItem,
} from '../models/freefire.service.js';

export interface FreeFireServiceContract {
  getPlayerInfo(uid: string, region?: FreeFireRegionInput): Promise<FreeFirePlayerInfo>;
  getPlayerStats(uid: string, region?: FreeFireRegionInput): Promise<FreeFirePlayerStats>;
  checkBanStatus(uid: string): Promise<FreeFireBanStatus>;
  getPlayerWishlist(uid: string, region?: FreeFireRegionInput): Promise<FreeFireWishlistItem[]>;
  getCraftlandMap(code: string, region?: FreeFireRegionInput): Promise<FreeFireCraftlandMap>;
}

const SOURCE = 'Sumber: Free Fire Community API (developers.freefirecommunity.com)';
const VALID_REGIONS = new Set(['sg', 'ind', 'br', 'id']);

function display(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '-';
  return String(value);
}

function formatMode(name: string, stats: FreeFireModeStats): string {
  return [
    `*${name}*`,
    `Match: ${display(stats.gamesPlayed)} | Booyah: ${display(stats.wins)}`,
    `Eliminasi: ${display(stats.kills)} | Headshot: ${display(stats.headshots)}`,
    `Top 3/5/10: ${display(stats.top3)}/${display(stats.top5)}/${display(stats.top10)}`,
    `K/D: ${stats.kdRatio === null ? '-' : stats.kdRatio.toFixed(2)}`,
  ].join('\n');
}

function parseUidAndRegion(args: string[]): { uid: string; region: FreeFireRegionInput } {
  const uid = args[0]?.trim() || '';
  const regionArg = args[1]?.trim().toLowerCase();
  if (args.length > 2 || (regionArg && !VALID_REGIONS.has(regionArg))) {
    throw new Error('Gunakan UID 5–15 digit dan server opsional sg, ind, atau br.');
  }
  return {
    uid,
    region: (regionArg || 'sg') as FreeFireRegionInput,
  };
}

function fieldValue(value: unknown): string {
  if (value === null || value === undefined) return '-';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (Array.isArray(value)) return value.map(fieldValue).join(', ').slice(0, 350) || '-';
  return (JSON.stringify(value) ?? String(value)).slice(0, 350);
}

function fieldLabel(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^./, (letter) => letter.toLocaleUpperCase('id-ID'));
}

function mapTitle(map: FreeFireCraftlandMap): string {
  for (const key of ['name', 'mapName', 'map_name', 'title']) {
    const value = map[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return 'Detail Map Craftland';
}

export class FreeFireViewModel {
  constructor(private readonly service: FreeFireServiceContract = freeFireService) {}

  async handleCommand(rawInput: string): Promise<string> {
    const [first, ...args] = rawInput.trim().replace(/^[.!/]+/, '').split(/\s+/).filter(Boolean);
    const command = (first || '').toLocaleLowerCase('id-ID');
    const commands = new Set(['ff', 'freefire', 'cekff']);
    const inputArgs = commands.has(command) ? args : [first || '', ...args].filter(Boolean);
    const subcommand = inputArgs[0]?.toLocaleLowerCase('id-ID');

    try {
      if (!inputArgs.length || subcommand === 'help') return this.help();
      if (subcommand === 'stats') {
        const { uid, region } = parseUidAndRegion(inputArgs.slice(1));
        return this.withSource(this.formatStats(uid, await this.service.getPlayerStats(uid, region)));
      }
      if (subcommand === 'ban') {
        const uid = inputArgs[1] || '';
        if (inputArgs.length !== 2) throw new Error('Gunakan .ff ban <uid>.');
        return this.withSource(this.formatBan(uid, await this.service.checkBanStatus(uid)));
      }
      if (subcommand === 'wishlist') {
        const { uid, region } = parseUidAndRegion(inputArgs.slice(1));
        return this.withSource(this.formatWishlist(uid, await this.service.getPlayerWishlist(uid, region)));
      }
      if (subcommand === 'craftland') {
        const args = inputArgs.slice(1);
        const { value: code, region } = this.parseMapCodeAndRegion(args);
        return this.withSource(this.formatCraftland(
          code,
          await this.service.getCraftlandMap(code, region)
        ));
      }
      const infoArgs = subcommand === 'info' ? inputArgs.slice(1) : inputArgs;
      const { uid, region } = parseUidAndRegion(infoArgs);
      return this.withSource(this.formatInfo(
        await this.service.getPlayerInfo(uid, region),
        uid,
        region
      ));
    } catch (error) {
      const message = error instanceof Error
        ? error.message
        : 'Terjadi kesalahan saat mengambil informasi Free Fire.';
      return this.withSource(`❌ ${message}`);
    }
  }

  private formatInfo(info: FreeFirePlayerInfo, uid: string, requestedRegion: FreeFireRegionInput): string {
    const basic = info.basicInfo;
    const clan = info.clanBasicInfo;
    const pet = info.petInfo;
    return [
      `🎮 *Profil Free Fire: ${basic.nickname || '-'}*`,
      `UID: ${basic.accountId || uid}`,
      `Server: ${basic.region || (requestedRegion === 'id' ? 'SG' : requestedRegion.toUpperCase())}`,
      `Level: ${display(basic.level)}`,
      `Rank BR: ${display(basic.rank)} (Maks. ${display(basic.maxRank)})`,
      `Rank CS: ${display(basic.csRank)} (Maks. ${display(basic.csMaxRank)})`,
      `Ranking points: ${display(basic.rankingPoints)}`,
      `Likes: ${display(basic.liked)}`,
      `Credit score: ${display(info.creditScoreInfo?.creditScore)}`,
      `Guild/Clan: ${clan?.clanName || '-'}${clan ? ` (Lv. ${display(clan.clanLevel)}, ${display(clan.memberNum)}/${display(clan.capacity)} anggota)` : ''}`,
      `Pet: ${pet?.id || '-'}${pet ? ` (Lv. ${display(pet.level)})` : ''}`,
      `Bio: ${info.socialInfo?.signature || '-'}`,
    ].join('\n');
  }

  private formatStats(uid: string, stats: FreeFirePlayerStats): string {
    return [
      '📊 *Statistik Karier Battle Royale*',
      `UID: ${uid}`,
      formatMode('Solo', stats.brCareer_solo),
      formatMode('Duo', stats.brCareer_duo),
      formatMode('Squad', stats.brCareer_squad),
    ].join('\n\n');
  }

  private formatBan(uid: string, result: FreeFireBanStatus): string {
    return [
      `🛡️ *Pemeriksaan Ban Free Fire*`,
      `UID: ${uid}`,
      result.isBanned
        ? `Status: Terkena Ban${result.period === null ? '' : ` — periode ${result.period}`}`
        : 'Status: Aman',
    ].join('\n');
  }

  private formatWishlist(uid: string, items: FreeFireWishlistItem[]): string {
    if (items.length === 0) {
      return `💝 Wishlist UID ${uid} masih kosong.`;
    }
    return [
      `💝 *Wishlist Free Fire — UID ${uid} (${items.length} item)*`,
      ...items.slice(0, 20).map((item, index) =>
        `${index + 1}. ${item.name}${item.type ? ` — ${item.type}` : ''}${item.id ? ` (ID: ${item.id})` : ''}`
      ),
      ...(items.length > 20 ? [`… dan ${items.length - 20} item lainnya.`] : []),
    ].join('\n');
  }

  private formatCraftland(code: string, map: FreeFireCraftlandMap): string {
    const fields = Object.entries(map)
      .filter(([, value]) => value !== null && value !== undefined)
      .slice(0, 20);
    return [
      `🗺️ *${mapTitle(map)}*`,
      `Kode: ${code}`,
      ...fields.map(([key, value]) => `${fieldLabel(key)}: ${fieldValue(value)}`),
    ].join('\n');
  }

  private parseMapCodeAndRegion(args: string[]): { value: string; region: FreeFireRegionInput } {
    if (args.length === 0) throw new Error('Gunakan .ff craftland <kode_map> [sg|ind|br].');
    const maybeRegion = args.at(-1)?.toLowerCase();
    const hasRegion = Boolean(maybeRegion && VALID_REGIONS.has(maybeRegion));
    const value = (hasRegion ? args.slice(0, -1) : args).join(' ').trim();
    if (!value) throw new Error('Masukkan kode map Craftland.');
    if (!hasRegion && args.length > 1) {
      throw new Error('Server opsional harus sg, ind, atau br.');
    }
    return {
      value,
      region: (hasRegion ? maybeRegion : 'sg') as FreeFireRegionInput,
    };
  }

  private help(): string {
    return this.withSource([
      '🎮 *Panduan Free Fire*',
      '• Profil akun: .ff 10000001 [sg|ind|br]',
      '• Profil lengkap: .ff info 10000001 sg',
      '• Statistik BR: .ff stats 10000001',
      '• Cek status ban: .ff ban 10000001',
      '• Wishlist: .ff wishlist 10000001 sg',
      '• Map Craftland: .ff craftland <kode_map> [sg|ind|br]',
      'Server sg mencakup Indonesia; alias id otomatis memakai sg.',
    ].join('\n'));
  }

  private withSource(message: string): string {
    return `${message}\n${SOURCE}`;
  }
}

export const freeFireViewModel = new FreeFireViewModel();
