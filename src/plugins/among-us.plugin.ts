import type { CommandPlugin } from './plugin.types.js';

const plugin: CommandPlugin = {
  name: 'among-us',
  commands: ['amongus', 'au', 'impostor', 'vote', 'tuduh'],
  handle(context, services) {
    return services.amongUsVM
      .handleCommand({
        chatId: context.chatId,
        command: context.command,
        args: context.args,
        senderId: context.senderId,
        senderJid: context.senderJid,
        participantJid: context.participantJid,
        dmJid: context.dmJid,
        senderName: context.senderName,
        mentionedJids: context.mentionedJids,
        isGroup: context.isGroup,
      })
      .then((result) => ({
        isMenu: true,
        menuText: result.text,
        mentions: result.mentions,
      }));
  },
};

export default plugin;
