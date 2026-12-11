import type { CommandPlugin } from './plugin.types.js';

const plugin: CommandPlugin = {
  name: 'exchange-rate',
  commands: ['kurs', 'valas'],
  async handle(context, services) {
    return {
      isMenu: true,
      menuText: await services.kursVM.getKurs(context.args),
    };
  },
};

export default plugin;
