import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { ParsedCommand } from '../utils/message-extractor.js';
import { GitHubProfileViewModel } from '../viewmodels/github-profile.vm.js';
import { MyAnimeListViewModel } from '../viewmodels/myanimelist.vm.js';
import { StickerViewModel } from '../viewmodels/sticker.vm.js';
import { PluginManager } from './plugin-manager.js';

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

test('built-in command plugins register metadata requirements', async (t) => {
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

  const services = {
    stickerVM: new StickerViewModel(),
    githubVM: new GitHubProfileViewModel(),
    myAnimeListVM: new MyAnimeListViewModel('test-client-id'),
  };
  const groupReply = await manager.dispatch('mandi', { ...context, isGroup: true }, services);
  assert.match(groupReply?.menuText || '', /Ivan/);
  assert.equal(
    (await manager.dispatch('mandi', { ...context, isGroup: false }, services))?.menuText,
    'Command .mandi hanya bisa digunakan di grup.'
  );
});
