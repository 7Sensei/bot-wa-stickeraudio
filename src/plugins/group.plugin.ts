import type { CommandPlugin } from './plugin.types.js';

const groupCommands = [
  'close', 'gc-close', 'groupclose',
  'open', 'gc-open', 'groupopen',
  'lock', 'gc-lock',
  'unlock', 'gc-unlock',
  'groupinfo', 'gc-info',
  'getlink', 'gc-link', 'grouplink',
  'resetlink', 'gc-reset',
  'setdesc', 'gc-desc',
  'setname', 'gc-rename',
  'add', 'gc-add',
  'kick', 'gc-kick', 'tendang',
  'promote', 'gc-promote',
  'demote', 'gc-demote',
  'delete', 'del',
];

const plugin: CommandPlugin = {
  name: 'group-management',
  commands: [...groupCommands, 'join'],
  requiresGroupMetadata: groupCommands,
  async handle(context, services) {
    if (!services.groupVM) return null;
    const text = await services.groupVM.handle(context);
    return text === null ? null : { isMenu: true, menuText: text };
  },
};

export default plugin;
