import type { CommandPlugin } from './plugin.types.js';

const plugin: CommandPlugin = {
  name: 'tcg',
  commands: ['tcg', 'card', 'kartu'],
  async handle(context, services) {
    const result = await services.tcgVM.handleCommandResult(context.args);
    return {
      isMenu: true,
      menuText: result.text,
      ...(result.imageUrl ? { imageUrl: result.imageUrl } : {}),
    };
  },
};

export default plugin;
