import { normalizeSettingsJid } from '../models/settings.repository.js';
import type { ParsedCommand } from '../utils/message-extractor.js';

export interface GroupParticipant {
  id: string;
  admin?: string | null;
}

export interface GroupMetadata {
  subject: string;
  desc?: string | null;
  creation?: number;
  participants: GroupParticipant[];
}

export type GroupSetting = 'announcement' | 'not_announcement' | 'locked' | 'unlocked';
export type ParticipantAction = 'add' | 'remove' | 'promote' | 'demote';

export interface GroupActions {
  getGroupMetadata(groupId: string): Promise<GroupMetadata>;
  updateGroupSetting(groupId: string, setting: GroupSetting): Promise<void>;
  updateGroupSubject(groupId: string, subject: string): Promise<void>;
  updateGroupDescription(groupId: string, description: string): Promise<void>;
  getGroupInviteCode(groupId: string): Promise<string | undefined>;
  revokeGroupInvite(groupId: string): Promise<string | undefined>;
  acceptGroupInvite(code: string): Promise<string | undefined>;
  updateGroupParticipants(
    groupId: string,
    participants: string[],
    action: ParticipantAction
  ): Promise<Array<{ status: string; jid: string | undefined }>>;
  deleteGroupMessage(groupId: string, messageId: string, participant?: string): Promise<void>;
  isBotJid(jid: string): boolean;
}

const GROUP_COMMANDS = new Set([
  'close', 'gc-close', 'groupclose',
  'open', 'gc-open', 'groupopen',
  'lock', 'gc-lock',
  'unlock', 'gc-unlock',
  'groupinfo', 'gc-info',
  'getlink', 'gc-link', 'grouplink',
  'resetlink', 'gc-reset',
  'setdesc', 'gc-desc',
  'setname', 'gc-rename',
  'add', 'gc-add',
  'kick', 'gc-kick', 'tendang',
  'promote', 'gc-promote',
  'demote', 'gc-demote',
  'delete', 'del',
  'welcome',
]);

function getTargetJids(context: ParsedCommand): string[] {
  const candidates = context.mentionedJids?.length
    ? context.mentionedJids
    : context.quotedParticipant
      ? [context.quotedParticipant]
      : context.args.join(' ').split(/[,\n]+/);
  return [...new Set(candidates
    .map((candidate) => {
      const target = candidate.replace(/^@/, '').trim();
      if (target.includes('@')) return normalizeSettingsJid(target);
      const digits = target.replace(/\D/g, '');
      return digits.length >= 8 && digits.length <= 15
        ? `${digits}@s.whatsapp.net`
        : '';
    })
    .filter(Boolean))];
}

function getInviteCode(input: string): string | undefined {
  const value = input.trim();
  let code = value;
  if (/^(?:https?:\/\/)?chat\.whatsapp\.com\//i.test(value)) {
    try {
      const url = new URL(value.startsWith('http') ? value : `https://${value}`);
      if (url.hostname.toLowerCase() !== 'chat.whatsapp.com') return undefined;
      code = url.pathname.split('/').filter(Boolean)[0] || '';
    } catch {
      return undefined;
    }
  } else if (value.includes('://') || value.includes('/')) {
    return undefined;
  }
  return /^[a-z0-9_-]{10,64}$/i.test(code) ? code : undefined;
}

export class GroupViewModel {
  constructor(private readonly actions: GroupActions) {}

  async handle(context: ParsedCommand): Promise<string | null> {
    const command = context.command.toLowerCase();
    if (command === 'join') {
      if (context.isGroup) return 'Perintah .join hanya dapat digunakan di chat pribadi.';
      if (!context.isOwner) return 'Hanya owner bot yang dapat membuat bot bergabung ke grup.';
      const code = getInviteCode(context.args.join(' '));
      if (!code) return 'Gunakan .join <tautan undangan grup WhatsApp> di chat pribadi.';
      const groupId = await this.actions.acceptGroupInvite(code);
      return groupId
        ? 'Bot berhasil bergabung ke grup.'
        : 'WhatsApp tidak mengonfirmasi bahwa bot berhasil bergabung.';
    }

    if (!GROUP_COMMANDS.has(command)) return null;
    if (!context.isGroup) return 'Perintah ini hanya dapat digunakan di grup.';
    if (command === 'groupinfo' || command === 'gc-info') {
      return this.getInfo(context.chatId);
    }
    if (command === 'welcome') return null;
    if (!context.isGroupAdmin) return 'Hanya admin grup yang dapat menggunakan perintah ini.';
    if (!context.isBotAdmin) return 'Bot harus menjadi admin grup untuk menjalankan perintah ini.';

    switch (command) {
      case 'close':
      case 'gc-close':
      case 'groupclose':
        await this.actions.updateGroupSetting(context.chatId, 'announcement');
        return '🔒 Grup ditutup. Hanya admin yang dapat mengirim pesan.';
      case 'open':
      case 'gc-open':
      case 'groupopen':
        await this.actions.updateGroupSetting(context.chatId, 'not_announcement');
        return '🔓 Grup dibuka. Semua anggota dapat mengirim pesan.';
      case 'lock':
      case 'gc-lock':
        await this.actions.updateGroupSetting(context.chatId, 'locked');
        return '🔐 Pengaturan grup dikunci. Hanya admin yang dapat mengubah info grup.';
      case 'unlock':
      case 'gc-unlock':
        await this.actions.updateGroupSetting(context.chatId, 'unlocked');
        return '🔓 Pengaturan grup dibuka. Admin dan anggota dapat mengubah info grup.';
      case 'getlink':
      case 'gc-link':
      case 'grouplink':
        return this.getInviteLink(context.chatId);
      case 'resetlink':
      case 'gc-reset':
        return this.resetInviteLink(context.chatId);
      case 'setdesc':
      case 'gc-desc':
        return this.setDescription(context);
      case 'setname':
      case 'gc-rename':
        return this.setSubject(context);
      case 'add':
      case 'gc-add':
        return this.updateParticipants(context, 'add');
      case 'kick':
      case 'gc-kick':
      case 'tendang':
        return this.updateParticipants(context, 'remove');
      case 'promote':
      case 'gc-promote':
        return this.updateParticipants(context, 'promote');
      case 'demote':
      case 'gc-demote':
        return this.updateParticipants(context, 'demote');
      case 'delete':
      case 'del':
        return this.deleteQuotedMessage(context);
      default:
        return null;
    }
  }

  private async getInfo(groupId: string): Promise<string> {
    const metadata = await this.actions.getGroupMetadata(groupId);
    const admins = metadata.participants.filter(
      (participant) => participant.admin === 'admin' || participant.admin === 'superadmin'
    ).length;
    const description = metadata.desc?.trim();
    return [
      `👥 *${metadata.subject}*`,
      `• Anggota: ${metadata.participants.length}`,
      `• Admin: ${admins}`,
      `• Dibuat: ${metadata.creation ? new Date(metadata.creation * 1000).toLocaleDateString('id-ID') : '-'}`,
      `• Deskripsi: ${description || '-'}`,
    ].join('\n');
  }

  private async getInviteLink(groupId: string): Promise<string> {
    const code = await this.actions.getGroupInviteCode(groupId);
    return code
      ? `🔗 https://chat.whatsapp.com/${code}`
      : 'WhatsApp tidak memberikan tautan undangan grup.';
  }

  private async resetInviteLink(groupId: string): Promise<string> {
    const code = await this.actions.revokeGroupInvite(groupId);
    return code
      ? `✅ Tautan undangan lama dicabut.\n🔗 https://chat.whatsapp.com/${code}`
      : 'WhatsApp tidak memberikan tautan undangan baru.';
  }

  private async setDescription(context: ParsedCommand): Promise<string> {
    const description = context.args.join(' ').trim();
    if (!description) return 'Gunakan .gc-desc <deskripsi baru>.';
    if (description.length > 2048) return 'Deskripsi grup maksimal 2048 karakter.';
    await this.actions.updateGroupDescription(context.chatId, description);
    return '✅ Deskripsi grup berhasil diperbarui.';
  }

  private async setSubject(context: ParsedCommand): Promise<string> {
    const subject = context.args.join(' ').trim();
    if (!subject) return 'Gunakan .gc-rename <nama grup baru>.';
    if (subject.length > 100) return 'Nama grup maksimal 100 karakter.';
    await this.actions.updateGroupSubject(context.chatId, subject);
    return '✅ Nama grup berhasil diperbarui.';
  }

  private async updateParticipants(
    context: ParsedCommand,
    action: ParticipantAction
  ): Promise<string> {
    const targets = getTargetJids(context);
    if (!targets.length) {
      return `Tag, balas pesan, atau tulis nomor pengguna untuk perintah ${action}.`;
    }
    if (targets.length > 10) return 'Maksimal 10 pengguna per perintah.';
    if (targets.some((jid) => this.actions.isBotJid(jid))) {
      return 'Perintah ini tidak dapat menargetkan akun bot.';
    }

    const results = await this.actions.updateGroupParticipants(context.chatId, targets, action);
    const succeeded = results.filter((result) => result.status === '200').length;
    const failed = results.length - succeeded;
    if (succeeded === targets.length) {
      return `✅ Berhasil menjalankan aksi *${action}* untuk ${succeeded} pengguna.`;
    }
    return `Aksi *${action}*: ${succeeded} berhasil, ${failed || targets.length - succeeded} gagal.`;
  }

  private async deleteQuotedMessage(context: ParsedCommand): Promise<string> {
    if (!context.quotedMessageId) return 'Balas pesan yang ingin dihapus dengan *.del*.';
    await this.actions.deleteGroupMessage(
      context.chatId,
      context.quotedMessageId,
      context.quotedParticipant
    );
    return '✅ Pesan yang dibalas telah dihapus.';
  }
}
