import type { BotMode, SettingsRepository } from '../models/settings.repository.js';
import { normalizeSettingsJid } from '../models/settings.repository.js';

export interface CommandAccess {
  allowed: boolean;
  reason?: 'banned' | 'private' | 'self';
}

export class SettingsViewModel {
  private readonly ownerJids: Set<string>;

  constructor(
    private readonly repository: SettingsRepository,
    owners: string[]
  ) {
    this.ownerJids = new Set(owners.map(normalizeSettingsJid).filter(Boolean));
  }

  private isOwner(senderJid: string, alternateJid?: string): boolean {
    return [senderJid, alternateJid || '']
      .map(normalizeSettingsJid)
      .some((jid) => this.ownerJids.has(jid));
  }

  isOwnerUser(senderJid: string, alternateJid?: string): boolean {
    return this.isOwner(senderJid, alternateJid);
  }

  private async isModerator(senderJid: string, alternateJid?: string): Promise<boolean> {
    const candidates = [senderJid, alternateJid || ''].map(normalizeSettingsJid).filter(Boolean);
    for (const jid of candidates) {
      if (await this.repository.isModerator(jid)) return true;
    }
    return false;
  }

  private async canManageGlobalSettings(senderJid: string, alternateJid?: string): Promise<boolean> {
    return this.isOwner(senderJid, alternateJid) || this.isModerator(senderJid, alternateJid);
  }

  async canUseCommands(
    senderJid: string,
    alternateJid?: string,
    command?: string
  ): Promise<CommandAccess> {
    const owner = this.isOwner(senderJid, alternateJid);
    const moderator = owner || await this.isModerator(senderJid, alternateJid);
    const candidates = [senderJid, alternateJid || ''].map(normalizeSettingsJid).filter(Boolean);
    const banned = (await Promise.all(candidates.map((jid) => this.repository.isBanned(jid))))
      .some(Boolean);

    if (banned && !moderator) return { allowed: false, reason: 'banned' };

    const mode = await this.repository.getMode();
    const controlCommand = command === 'mode';
    if (controlCommand && moderator) return { allowed: true };
    if (mode === 'private' && !moderator) return { allowed: false, reason: 'private' };
    if (mode === 'self' && !owner) return { allowed: false, reason: 'self' };
    return { allowed: true };
  }

  async banUser(
    actorJid: string,
    targetJid: string,
    ban: boolean,
    alternateActorJid?: string
  ): Promise<string> {
    if (!await this.canManageGlobalSettings(actorJid, alternateActorJid)) {
      return 'Hanya owner atau moderator yang dapat mengatur ban.';
    }
    const target = normalizeSettingsJid(targetJid);
    if (!target) return 'JID pengguna tidak valid. Tag atau balas pesan pengguna.';
    if (this.ownerJids.has(target) || await this.repository.isModerator(target)) {
      return 'Owner dan moderator tidak dapat diban.';
    }
    await this.repository.setBanned(target, ban);
    return ban ? `Pengguna @${target.split('@')[0]} diban.` : `Ban @${target.split('@')[0]} telah dibuka.`;
  }

  async setModerator(
    actorJid: string,
    targetJid: string,
    moderator: boolean,
    alternateActorJid?: string
  ): Promise<string> {
    if (!this.isOwner(actorJid, alternateActorJid)) {
      return 'Hanya owner bot yang dapat menambah atau menghapus moderator.';
    }
    const target = normalizeSettingsJid(targetJid);
    if (!target) return 'JID pengguna tidak valid. Tag atau balas pesan pengguna.';
    if (this.ownerJids.has(target)) return 'Owner tidak dapat diubah sebagai moderator.';
    await this.repository.setModerator(target, moderator);
    return moderator
      ? `@${target.split('@')[0]} sekarang menjadi moderator.`
      : `Hak moderator @${target.split('@')[0]} telah dicabut.`;
  }

  async setMode(actorJid: string, mode: string, alternateActorJid?: string): Promise<string> {
    if (!await this.canManageGlobalSettings(actorJid, alternateActorJid)) {
      return 'Hanya owner atau moderator yang dapat mengubah mode bot.';
    }
    if (mode !== 'public' && mode !== 'private' && mode !== 'self') {
      return 'Mode tidak valid. Gunakan .mode public, .mode private, atau .mode self.';
    }
    await this.repository.setMode(mode as BotMode);
    return `Mode bot diubah menjadi *${mode}*.`;
  }

  async setWelcome(
    actorJid: string,
    groupId: string,
    isGroup: boolean,
    isGroupAdmin: boolean,
    enabled: boolean,
    alternateActorJid?: string
  ): Promise<string> {
    if (!isGroup) return 'Perintah welcome hanya dapat digunakan di grup.';
    if (!isGroupAdmin && !await this.canManageGlobalSettings(actorJid, alternateActorJid)) {
      return 'Hanya admin grup atau moderator bot yang dapat mengatur welcome.';
    }
    await this.repository.setWelcomeEnabled(groupId, enabled);
    return `Pesan welcome/goodbye ${enabled ? 'diaktifkan' : 'dinonaktifkan'} untuk grup ini.`;
  }

  async isWelcomeEnabled(groupId: string): Promise<boolean> {
    return this.repository.isWelcomeEnabled(groupId);
  }
}
