import type { CommandPlugin } from './plugin.types.js';

const plugin: CommandPlugin = {
  name: 'crypto',
  commands: ['crypto', 'koin', 'coin'],
  async handle(context, services) {
    return {
      isMenu: true,
      menuText: await services.cryptoVM.execute(context.args),
    };
  },
};

export default plugin;
