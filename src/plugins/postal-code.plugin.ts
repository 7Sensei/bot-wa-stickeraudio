import type { CommandPlugin } from './plugin.types.js';

const plugin: CommandPlugin = {
  name: 'postal-code',
  commands: ['kodepos', 'pos', 'postal', 'cekkodepos'],
  async handle(context, services) {
    const rawInput = [context.command, ...context.args].join(' ');
    return {
      isMenu: true,
      menuText: await services.postalCodeVM.handleCommand(rawInput),
    };
  },
};

export default plugin;
