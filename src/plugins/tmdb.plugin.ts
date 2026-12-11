import type { CommandPlugin } from './plugin.types.js';

const plugin: CommandPlugin = {
  name: 'tmdb',
  commands: ['tmdb', 'film', 'movie', 'series'],
  async handle(context, services) {
    const result = await services.tmdbVM.handleCommandResult(context.args);
    return {
      isMenu: true,
      menuText: result.text,
      ...(result.imageUrl ? { imageUrl: result.imageUrl } : {}),
    };
  },
};

export default plugin;
