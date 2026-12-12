import type { CommandPlugin } from './plugin.types.js';

const plugin: CommandPlugin = {
  name: 'wage',
  commands: ['ump', 'umk', 'umr', 'upah'],
  async handle(context, services) {
    const rawInput = [context.command, ...context.args].join(' ');
    return {
      isMenu: true,
      menuText: await services.wageVM.handleCommand(rawInput),
    };
  },
};

export default plugin;
