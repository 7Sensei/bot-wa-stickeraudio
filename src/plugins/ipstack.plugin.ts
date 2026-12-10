import type { CommandPlugin } from './plugin.types.js';

const plugin: CommandPlugin = {
  name: 'ipstack-lookup',
  commands: ['ip', 'iplookup'],
  async handle(context, services) {
    return {
      isMenu: true,
      menuText: await services.ipstackVM.lookup(context.args[0] || ''),
    };
  },
};

export default plugin;
