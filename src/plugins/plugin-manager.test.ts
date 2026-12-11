import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { ParsedCommand } from '../utils/message-extractor.js';
import { GitHubProfileViewModel } from '../viewmodels/github-profile.vm.js';
import { MyAnimeListViewModel } from '../viewmodels/myanimelist.vm.js';
import { MandiViewModel } from '../viewmodels/mandi.vm.js';
import { KursViewModel } from '../viewmodels/kurs.vm.js';
import { CryptoViewModel } from '../viewmodels/crypto.vm.js';
import { SteamViewModel } from '../viewmodels/steam.vm.js';
import { TcgViewModel } from '../viewmodels/tcg.vm.js';
import { StickerViewModel } from '../viewmodels/sticker.vm.js';
import { PluginManager } from './plugin-manager.js';

function createKursViewModel(): KursViewModel {
  return new KursViewModel({
    getRate: async (currency) => ({
      baseCode: currency,
      idrRate: 15_000,
      lastUpdateUtc: 'Fri, 11 Dec 2026 00:00:00 +0000',
    }),
  });
}

function createCryptoViewModel(): CryptoViewModel {
  return new CryptoViewModel({
    getTickerPrice: async (symbol) => ({
      name: symbol === 'BTC' ? 'Bitcoin' : 'Ethereum',
      symbol,
      usdPrice: 90_000,
      idrPrice: 1_350_000_000,
      percentChange24h: 2.5,
      lastUpdated: '2026-12-11T12:00:00Z',
    }),
    convertCrypto: async () => 0.5,
  });
}

function createSteamViewModel(): SteamViewModel {
  return new SteamViewModel({
    searchGames: async (query) => [{
      appId: 570,
      name: query,
      isFree: true,
      priceIdr: null,
      initialPriceIdr: null,
      discountPercent: 0,
    }],
    getAppInfo: async (appId) => ({
      appId,
      name: 'Counter-Strike 2',
      isFree: true,
      developers: ['Valve'],
      genres: ['Action'],
      initialPriceIdr: null,
      finalPriceIdr: null,
      initialPriceFormatted: null,
      finalPriceFormatted: null,
      discountPercent: 0,
      currentPlayers: 123_456,
    }),
    getFeaturedSpecials: async () => [{
      appId: 570,
      name: 'Discounted Game',
      discountPercent: 50,
      originalPriceIdr: 100_000,
      finalPriceIdr: 50_000,
    }],
  });
}

function createTcgViewModel(): TcgViewModel {
  const product = {
    id: '253325',
    name: 'Monkey D. Luffy',
    code: 'OP03-070',
    type: 'Character',
    tcgName: 'One Piece Card Game',
    setName: 'Pillars of Strength',
    prices: [{ printing: 'Normal', low: 1, mid: 2, high: 3, market: 2 }],
    imageUrl: 'https://cards.example/luffy.jpg',
    isSilhouette: false,
  };
  return new TcgViewModel({
    getTcgs: async () => [{ name: 'One Piece Card Game', slug: 'one-piece' }],
    getSets: async () => [{
      id: 'op03',
      name: 'Pillars of Strength',
      code: 'OP03',
      releaseDate: '2023-06-30',
    }],
    searchProducts: async () => [product],
    getProductDetail: async () => ({ ...product, attributes: { Artist: 'Eiichiro Oda' } }),
    getPriceHistory: async () => [{
      date: '2026-12-11',
      printing: 'Normal',
      market: 2,
      mid: 2.1,
    }],
  });
}

const delay = (milliseconds: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

const context: ParsedCommand = {
  chatId: 'private@s.whatsapp.net',
  senderId: '6281234567890@s.whatsapp.net',
  messageId: 'message-id',
  command: 'testcmd',
  args: [],
  rawText: '.testcmd',
};

test('plugin manager loads commands and hot-reloads updated plugin modules', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'bot-plugins-'));
  const pluginPath = path.join(directory, 'test.plugin.ts');
  const manager = new PluginManager(directory);
  const services = {
    stickerVM: new StickerViewModel(),
    githubVM: new GitHubProfileViewModel(),
    myAnimeListVM: new MyAnimeListViewModel('test-client-id'),
    mandiVM: new MandiViewModel(),
    kursVM: createKursViewModel(),
    cryptoVM: createCryptoViewModel(),
    steamVM: createSteamViewModel(),
    tcgVM: createTcgViewModel(),
  };

  t.after(async () => {
    await manager.stop();
    await rm(directory, { recursive: true, force: true });
  });

  const writePlugin = (text: string) => writeFile(
    pluginPath,
    `export default {
      name: "test-plugin",
      commands: ["testcmd"],
      requiresGroupMetadata: ["testcmd"],
      handle: async () => ({ isMenu: true, menuText: "${text}" })
    };`
  );
  await writePlugin('version-one');
  await manager.start();
  assert.equal((await manager.dispatch('testcmd', context, services))?.menuText, 'version-one');
  assert.equal(manager.requiresGroupMetadata('testcmd'), true);
  assert.deepEqual(await manager.getCommands(), ['testcmd']);

  await writePlugin('version-two');
  const deadline = Date.now() + 5000;
  let latest: string | undefined;
  while (Date.now() < deadline && latest !== 'version-two') {
    latest = (await manager.dispatch('testcmd', context, services))?.menuText;
    if (latest !== 'version-two') await delay(50);
  }
  assert.equal(latest, 'version-two');
});

test('built-in command plugins register metadata requirements and mandi works in private chats', async (t) => {
  const manager = new PluginManager(path.resolve(process.cwd(), 'src', 'plugins'));
  t.after(() => manager.stop());

  await manager.start();
  assert.equal(manager.requiresGroupMetadata('gc-close'), true);
  assert.equal(manager.requiresGroupMetadata('join'), false);
  assert.equal(manager.requiresGroupMetadata('ghstalk'), false);
  assert.equal(manager.requiresGroupMetadata('anime'), false);
  assert.equal(manager.requiresGroupMetadata('animeinfo'), false);
  assert.equal(manager.requiresGroupMetadata('topanime'), false);
  assert.equal(manager.requiresGroupMetadata('seasonal'), false);
  assert.equal(manager.requiresGroupMetadata('manga'), false);
  assert.equal(manager.requiresGroupMetadata('mangainfo'), false);
  assert.equal(manager.requiresGroupMetadata('topmanga'), false);
  const commands = await manager.getCommands();
  assert.equal(commands.some((command) =>
    ['ip', 'iplookup', 'ipbot', 'botip'].includes(command)
  ), false);
  assert.equal(commands.includes('mandi'), true);
  assert.equal(commands.includes('kurs'), true);
  assert.equal(commands.includes('valas'), true);
  assert.equal(commands.includes('crypto'), true);
  assert.equal(commands.includes('koin'), true);
  assert.equal(commands.includes('coin'), true);
  assert.equal(commands.includes('steam'), true);
  assert.equal(commands.includes('tcg'), true);
  assert.equal(commands.includes('card'), true);
  assert.equal(commands.includes('kartu'), true);

  const services = {
    stickerVM: new StickerViewModel(),
    githubVM: new GitHubProfileViewModel(),
    myAnimeListVM: new MyAnimeListViewModel('test-client-id'),
    mandiVM: new MandiViewModel(),
    kursVM: createKursViewModel(),
    cryptoVM: createCryptoViewModel(),
    steamVM: createSteamViewModel(),
    tcgVM: createTcgViewModel(),
  };
  const kursReply = await manager.dispatch('kurs', {
    ...context,
    command: 'kurs',
    args: ['USD', '100'],
  }, services);
  assert.match(kursReply?.menuText || '', /USD\/IDR/);
  assert.match(kursReply?.menuText || '', /1\.500\.000/);
  const valasReply = await manager.dispatch('valas', {
    ...context,
    command: 'valas',
    args: ['SGD'],
  }, services);
  assert.match(valasReply?.menuText || '', /SGD\/IDR/);
  const cryptoReply = await manager.dispatch('crypto', {
    ...context,
    command: 'crypto',
    args: [],
  }, services);
  assert.match(cryptoReply?.menuText || '', /Bitcoin \(BTC\)/);
  const koinReply = await manager.dispatch('koin', {
    ...context,
    command: 'koin',
    args: ['ETH'],
  }, services);
  assert.match(koinReply?.menuText || '', /Ethereum \(ETH\)/);
  const steamReply = await manager.dispatch('steam', {
    ...context,
    command: 'steam',
    args: ['Dota', '2'],
  }, services);
  assert.match(steamReply?.menuText || '', /Dota 2/);
  const steamAppReply = await manager.dispatch('steam', {
    ...context,
    command: 'steam',
    args: ['730'],
  }, services);
  assert.match(steamAppReply?.menuText || '', /Counter-Strike 2/);
  const steamSaleReply = await manager.dispatch('steam', {
    ...context,
    command: 'steam',
    args: ['diskon'],
  }, services);
  assert.match(steamSaleReply?.menuText || '', /Discounted Game/);
  const tcgReply = await manager.dispatch('tcg', {
    ...context,
    command: 'tcg',
    args: ['one-piece', 'luffy'],
  }, services);
  assert.match(tcgReply?.menuText || '', /Monkey D\. Luffy/);
  const cardReply = await manager.dispatch('card', {
    ...context,
    command: 'card',
    args: ['detail', '253325'],
  }, services);
  assert.match(cardReply?.menuText || '', /Eiichiro Oda/);
  assert.equal(cardReply?.imageUrl, 'https://cards.example/luffy.jpg');
  const kartuReply = await manager.dispatch('kartu', {
    ...context,
    command: 'kartu',
    args: ['list'],
  }, services);
  assert.match(kartuReply?.menuText || '', /One Piece Card Game/);

  const privateReply = await manager.dispatch('mandi', { ...context, isGroup: false }, services);
  assert.ok(privateReply?.menuText);
  assert.deepEqual(privateReply?.mentions, []);

  const mentionedJid = '6281234567890@s.whatsapp.net';
  const mentionedReply = await manager.dispatch('mandi', {
    ...context,
    chatId: 'group@g.us',
    mentionedJids: [mentionedJid],
    quotedParticipant: '6289876543210@s.whatsapp.net',
  }, services);
  assert.match(mentionedReply?.menuText || '', /^@6281234567890 /);
  assert.deepEqual(mentionedReply?.mentions, [mentionedJid]);

  const quotedReply = await manager.dispatch('mandi', {
    ...context,
    chatId: 'another-chat@s.whatsapp.net',
    quotedParticipant: mentionedJid,
  }, services);
  assert.match(quotedReply?.menuText || '', /^@6281234567890 /);
  assert.deepEqual(quotedReply?.mentions, [mentionedJid]);
});
