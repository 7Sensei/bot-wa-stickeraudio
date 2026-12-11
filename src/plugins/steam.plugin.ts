import type { CommandPlugin } from './plugin.types.js';

const plugin: CommandPlugin = {
  name: 'steam',
  commands: ['steam'],
  async handle(context, services) {
    return {
      isMenu: true,
      menuText: await services.steamVM.execute(context.args),
    };
  },
};

export default plugin;
