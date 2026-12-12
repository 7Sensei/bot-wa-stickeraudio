import type { CommandPlugin } from './plugin.types.js';

const plugin: CommandPlugin = {
  name: 'holiday',
  commands: ['libur', 'harilibur', 'tanggalmerah', 'cuti'],
  async handle(context, services) {
    return {
      isMenu: true,
      menuText: await services.holidayVM.execute(context.args),
    };
  },
};

export default plugin;
