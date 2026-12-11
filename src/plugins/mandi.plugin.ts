import type { CommandPlugin } from './plugin.types.js';

const plugin: CommandPlugin = {
  name: 'mandi',
  commands: ['mandi'],
  handle(context, services) {
    const targetJid = context.mentionedJids?.[0] ?? context.quotedParticipant;
    const reply = services.mandiVM.reply({ chatId: context.chatId, targetJid });
    return reply === null
      ? null
      : { isMenu: true, menuText: reply.text, mentions: reply.mentions };
  },
};

export default plugin;
