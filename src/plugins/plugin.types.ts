import type { ParsedCommand } from '../utils/message-extractor.js';
import type { GitHubProfileViewModel } from '../viewmodels/github-profile.vm.js';
import type { GroupViewModel } from '../viewmodels/group.vm.js';
import type { IpstackViewModel } from '../viewmodels/ipstack.vm.js';
import type { MyAnimeListViewModel } from '../viewmodels/myanimelist.vm.js';
import type { StickerViewModel } from '../viewmodels/sticker.vm.js';

export interface PluginServices {
  stickerVM: StickerViewModel;
  groupVM?: GroupViewModel;
  githubVM: GitHubProfileViewModel;
  ipstackVM: IpstackViewModel;
  myAnimeListVM: MyAnimeListViewModel;
}

export interface PluginResponse {
  isMenu?: boolean;
  menuText?: string;
  image?: Buffer;
  mentions?: string[];
}

export interface CommandPlugin {
  name: string;
  commands: readonly string[];
  requiresGroupMetadata?: readonly string[];
  handle(
    context: ParsedCommand,
    services: PluginServices
  ): Promise<PluginResponse | null> | PluginResponse | null;
}
