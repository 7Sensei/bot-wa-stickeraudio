import type { CommandPlugin } from './plugin.types.js';

const plugin: CommandPlugin = {
  name: 'cek-gila',
  commands: ['cekgila', 'gila'],
  handle(context, services) {
    const result = services.cekGilaVM.handleCommandResult({
      rawInput: context.args.join(' '),
      mentionedJids: context.mentionedJids,
      quotedSenderJid: context.quotedSenderJid ?? context.quotedParticipant,
      senderJid: context.senderJid ?? context.senderId,
      senderName: context.senderName,
    });
    return { isMenu: true, menuText: result.text, mentions: result.mentions };
  },
};

export default plugin;
