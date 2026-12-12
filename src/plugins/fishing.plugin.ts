import type { CommandPlugin } from './plugin.types.js';

const plugin: CommandPlugin = {
  name: 'fishing',
  commands: ['mancing', 'pancing', 'fishing', 'topmancing', 'tasikan'],
  handle(context, services) {
    return services.fishingVM
      .handleCommand(
        context.command,
        context.args,
        context.senderJid ?? context.senderId,
        context.senderName
      )
      .then((text) => ({ isMenu: true, menuText: text }));
  },
};

export default plugin;
