import type { CommandPlugin } from './plugin.types.js';

const plugin: CommandPlugin = {
  name: 'bmkg',
  commands: [
    'bmkg',
    'gempa',
    'infogempa',
    'cuaca',
    'prakiraancuaca',
    'nowcast',
    'peringatancuaca',
  ],
  async handle(context, services) {
    const rawInput = [context.command, ...context.args].join(' ');
    const result = await services.bmkgVM.handleCommandResult(rawInput);
    return {
      isMenu: true,
      menuText: result.text,
      ...(result.imageUrl ? { imageUrl: result.imageUrl } : {}),
    };
  },
};

export default plugin;
