import assert from 'node:assert/strict';
import test from 'node:test';
import type { BotMode, SettingsRepository } from '../models/settings.repository.js';
import { SettingsViewModel } from './settings.vm.js';

class MemorySettingsRepository implements SettingsRepository {
  private readonly users = new Map<string, { banned?: boolean; moderator?: boolean }>();
  private readonly groups = new Map<string, boolean>();
  private mode: BotMode = 'public';

  async isBanned(jid: string): Promise<boolean> {
    return this.users.get(jid)?.banned === true;
  }
  async setBanned(jid: string, banned: boolean): Promise<void> {
    this.users.set(jid, { ...this.users.get(jid), banned });
  }
  async isModerator(jid: string): Promise<boolean> {
    return this.users.get(jid)?.moderator === true;
  }
  async setModerator(jid: string, moderator: boolean): Promise<void> {
    this.users.set(jid, { ...this.users.get(jid), moderator });
  }
  async getMode(): Promise<BotMode> {
    return this.mode;
  }
  async setMode(mode: BotMode): Promise<void> {
    this.mode = mode;
  }
  async isWelcomeEnabled(groupId: string): Promise<boolean> {
    return this.groups.get(groupId) === true;
  }
  async setWelcomeEnabled(groupId: string, enabled: boolean): Promise<void> {
    this.groups.set(groupId, enabled);
  }
}

const ownerJid = '6281111111111@s.whatsapp.net';
const modJid = '6282222222222@s.whatsapp.net';
const userJid = '6283333333333@s.whatsapp.net';

test('moderation permissions and mode restrictions are enforced', async () => {
  const repository = new MemorySettingsRepository();
  const settings = new SettingsViewModel(repository, [ownerJid]);

  assert.match(await settings.setModerator(ownerJid, modJid, true), /moderator/);
  assert.match(await settings.banUser(modJid, userJid, true), /diban/);
  assert.deepEqual(await settings.canUseCommands(userJid), {
    allowed: false,
    reason: 'banned',
  });

  assert.match(await settings.setMode(ownerJid, 'private'), /private/);
  assert.deepEqual(await settings.canUseCommands(userJid), {
    allowed: false,
    reason: 'banned',
  });
  assert.equal((await settings.canUseCommands(modJid)).allowed, true);
});

test('self mode remains recoverable by a moderator and welcome settings are group-scoped', async () => {
  const repository = new MemorySettingsRepository();
  const settings = new SettingsViewModel(repository, [ownerJid]);
  await settings.setModerator(ownerJid, modJid, true);
  await settings.setMode(ownerJid, 'self');

  assert.deepEqual(await settings.canUseCommands(modJid), {
    allowed: false,
    reason: 'self',
  });
  assert.match(await settings.setMode(modJid, 'public'), /public/);

  assert.match(await settings.setWelcome(modJid, 'group@g.us', true, false, true), /diaktifkan/);
  assert.equal(await settings.isWelcomeEnabled('group@g.us'), true);
  assert.match(await settings.setWelcome(userJid, 'private@s.whatsapp.net', false, false, true), /grup/);
});
