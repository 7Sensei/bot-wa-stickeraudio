import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  FreeFireBanStatus,
  FreeFireCraftlandMap,
  FreeFirePlayerInfo,
  FreeFirePlayerStats,
  FreeFireWishlistItem,
} from '../models/freefire.service.js';
import { FreeFireViewModel, type FreeFireServiceContract } from './freefire.vm.js';

const info: FreeFirePlayerInfo = {
  basicInfo: {
    accountId: '10000001',
    nickname: 'Player One',
    level: 72,
    rank: 306,
    maxRank: 320,
    csRank: 18,
    csMaxRank: 20,
    rankingPoints: 4500,
    region: 'SG',
    liked: 1234,
    title: 'Champion',
    badgeId: 'badge-1',
    bannerId: 'banner-1',
  },
  clanBasicInfo: {
    clanId: 'guild-1',
    clanName: 'Guild One',
    clanLevel: 5,
    memberNum: 48,
    capacity: 50,
  },
  petInfo: {
    id: 'pet-1',
    skinId: 'skin-1',
    selectedSkillId: 'skill-1',
    level: 5,
    exp: 1400,
    isSelected: true,
  },
  creditScoreInfo: { creditScore: 100 },
  socialInfo: { signature: 'Ready to play' },
};

const modeStats = {
  gamesPlayed: 10,
  wins: 3,
  kills: 24,
  deaths: 8,
  headshots: 12,
  top3: 4,
  top5: 7,
  top10: 9,
  kdRatio: 3,
};

const stats: FreeFirePlayerStats = {
  brCareer_solo: modeStats,
  brCareer_duo: modeStats,
  brCareer_squad: modeStats,
};

const banStatus: FreeFireBanStatus = {
  isBanned: true,
  period: 90,
  status: 'ok',
};

const wishlist: FreeFireWishlistItem[] = [
  { id: 'skin-1', name: 'Dragon AK', type: 'Weapon', imageUrl: null },
];

const craftland: FreeFireCraftlandMap = {
  mapName: 'Training Arena',
  creator: 'Map Maker',
  likes: 42,
};

const unexpected = async (): Promise<never> => {
  throw new Error('Unexpected service call.');
};

function createService(
  overrides: Partial<FreeFireServiceContract> = {}
): FreeFireServiceContract {
  return {
    getPlayerInfo: unexpected,
    getPlayerStats: unexpected,
    checkBanStatus: unexpected,
    getPlayerWishlist: unexpected,
    getCraftlandMap: unexpected,
    ...overrides,
  };
}

const source = 'Sumber: Free Fire Community API (developers.freefirecommunity.com)';

test('shows help for the parent command and help subcommand with region examples', async () => {
  const vm = new FreeFireViewModel();
  for (const command of ['', '.ff', '.ff help']) {
    const text = await vm.handleCommand(command);
    assert.match(text, /Panduan Free Fire/);
    assert.match(text, /\.ff 10000001 \[sg\|ind\|br\]/);
    assert.match(text, /\.ff craftland/);
    assert.ok(text.endsWith(source));
  }
});

test('formats full player profile and supports the direct UID shortcut with default region', async () => {
  const calls: Array<[string, string | undefined]> = [];
  const vm = new FreeFireViewModel(createService({
    getPlayerInfo: async (uid, region) => {
      calls.push([uid, region]);
      return info;
    },
  }));
  const text = await vm.handleCommand('.ff 10000001');

  assert.match(text, /Profil Free Fire: Player One/);
  assert.match(text, /UID: 10000001/);
  assert.match(text, /Server: SG/);
  assert.match(text, /Level: 72/);
  assert.match(text, /Rank BR: 306 \(Maks\. 320\)/);
  assert.match(text, /Rank CS: 18/);
  assert.match(text, /Ranking points: 4500/);
  assert.match(text, /Likes: 1234/);
  assert.match(text, /Credit score: 100/);
  assert.match(text, /Guild One/);
  assert.match(text, /pet-1/);
  assert.match(text, /Bio: Ready to play/);
  assert.ok(text.endsWith(source));
  assert.deepEqual(calls, [['10000001', 'sg']]);
});

test('supports the info subcommand, alias region, and freefire command alias', async () => {
  const calls: Array<[string, string | undefined]> = [];
  const vm = new FreeFireViewModel(createService({
    getPlayerInfo: async (uid, region) => {
      calls.push([uid, region]);
      return info;
    },
  }));
  const text = await vm.handleCommand('freefire info 10000001 id');
  assert.match(text, /Profil Free Fire/);
  assert.deepEqual(calls, [['10000001', 'id']]);
});

test('formats Solo, Duo, and Squad statistics and forwards the selected region', async () => {
  let call: [string, string | undefined] | undefined;
  const vm = new FreeFireViewModel(createService({
    getPlayerStats: async (uid, region) => {
      call = [uid, region];
      return stats;
    },
  }));
  const text = await vm.handleCommand('.ff stats 10000001 br');

  assert.match(text, /Statistik Karier Battle Royale/);
  assert.match(text, /UID: 10000001/);
  assert.match(text, /Solo/);
  assert.match(text, /Duo/);
  assert.match(text, /Squad/);
  assert.match(text, /Match: 10 \| Booyah: 3/);
  assert.match(text, /Eliminasi: 24 \| Headshot: 12/);
  assert.match(text, /K\/D: 3\.00/);
  assert.deepEqual(call, ['10000001', 'br']);
  assert.ok(text.endsWith(source));
});

test('formats ban status, wishlist, and Craftland map replies', async () => {
  let banUid = '';
  let wishlistCall: [string, string | undefined] | undefined;
  let craftlandCall: [string, string | undefined] | undefined;
  const vm = new FreeFireViewModel(createService({
    checkBanStatus: async (uid) => {
      banUid = uid;
      return banStatus;
    },
    getPlayerWishlist: async (uid, region) => {
      wishlistCall = [uid, region];
      return wishlist;
    },
    getCraftlandMap: async (code, region) => {
      craftlandCall = [code, region];
      return craftland;
    },
  }));

  const ban = await vm.handleCommand('.ff ban 10000001');
  assert.match(ban, /Terkena Ban — periode 90/);
  assert.equal(banUid, '10000001');

  const wishlistText = await vm.handleCommand('.cekff wishlist 10000001 id');
  assert.match(wishlistText, /Wishlist Free Fire/);
  assert.match(wishlistText, /Dragon AK/);
  assert.deepEqual(wishlistCall, ['10000001', 'id']);

  const mapText = await vm.handleCommand('.freefire craftland MAP42 br');
  assert.match(mapText, /Training Arena/);
  assert.match(mapText, /Creator: Map Maker/);
  assert.match(mapText, /Likes: 42/);
  assert.deepEqual(craftlandCall, ['MAP42', 'br']);
  assert.ok(ban.endsWith(source));
  assert.ok(wishlistText.endsWith(source));
  assert.ok(mapText.endsWith(source));
});

test('reports empty wishlist and service failures with attribution', async () => {
  const vm = new FreeFireViewModel(createService({
    getPlayerWishlist: async () => [],
    getPlayerInfo: async () => { throw new Error('FREEFIRE_API_KEY belum diisi.'); },
  }));
  const empty = await vm.handleCommand('.ff wishlist 10000001');
  const failure = await vm.handleCommand('.ff info 10000001');

  assert.match(empty, /Wishlist UID 10000001 masih kosong/);
  assert.match(failure, /FREEFIRE_API_KEY belum diisi/);
  assert.ok(empty.endsWith(source));
  assert.ok(failure.endsWith(source));
});
