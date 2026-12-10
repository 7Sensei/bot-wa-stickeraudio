import type { CommandPlugin } from './plugin.types.js';

const plugin: CommandPlugin = {
  name: 'ipstack-lookup',
  commands: ['ip', 'iplookup', 'ipbot', 'botip'],
  async handle(context, services) {
    if (context.command === 'ipbot' || context.command === 'botip') {
      return {
        isMenu: true,
        menuText: await services.ipstackVM.lookupRequester(),
      };
    }

    return {
      isMenu: true,
      menuText: await services.ipstackVM.lookup(context.args.join(' '), context.quotedText),
    };
  },
};

export default plugin;
