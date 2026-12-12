import type { CommandPlugin } from './plugin.types.js';

const plugin: CommandPlugin = {
  name: 'auto-sholat',
  commands: ['autosholat', 'autoadzan'],
  requiresGroupMetadata: ['autosholat', 'autoadzan'],
  async handle(context, services) {
    const text = await services.autoSholatVM.handleCommand(context);
    return { isMenu: true, menuText: text };
  },
};

export default plugin;
