import type { CommandPlugin } from './plugin.types.js';

const plugin: CommandPlugin = {
  name: 'freefire',
  commands: ['ff', 'freefire', 'cekff'],
  async handle(context, services) {
    const rawInput = [context.command, ...context.args].join(' ');
    return {
      isMenu: true,
      menuText: await services.freefireVM.handleCommand(rawInput),
    };
  },
};

export default plugin;
