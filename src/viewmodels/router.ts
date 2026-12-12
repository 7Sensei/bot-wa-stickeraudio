import { config } from '../config/index.js';
import { sessionStore } from '../stores/session.store.js';
import { mediaQueue } from '../utils/queue.js';
import { stickerViewModel, StickerViewModel } from './sticker.vm.js';
import { audioViewModel, AudioViewModel } from './audio.vm.js';
import { IvanViewModel } from './ivan.vm.js';
import { TebakViewModel } from './tebak.vm.js';
import { logger as defaultLogger } from '../utils/logger.js';
import type { ParsedCommand } from '../utils/message-extractor.js';
import { GameViewModel } from './game.vm.js';
import { SettingsViewModel } from './settings.vm.js';
import { GroupViewModel } from './group.vm.js';
import { GitHubProfileViewModel } from './github-profile.vm.js';
import { myAnimeListViewModel, MyAnimeListViewModel } from './myanimelist.vm.js';
import { MandiViewModel } from './mandi.vm.js';
import { kursViewModel, KursViewModel } from './kurs.vm.js';
import { cryptoViewModel, CryptoViewModel } from './crypto.vm.js';
import { steamViewModel, SteamViewModel } from './steam.vm.js';
import { tcgViewModel, TcgViewModel } from './tcg.vm.js';
import { tmdbViewModel, TmdbViewModel } from './tmdb.vm.js';
import { islamViewModel, IslamViewModel } from './islam.vm.js';
import { autoSholatViewModel, AutoSholatViewModel } from './auto-sholat.vm.js';
import { holidayViewModel, HolidayViewModel } from './holiday.vm.js';
import { bmkgViewModel, BmkgViewModel } from './bmkg.vm.js';
import { postalCodeViewModel, PostalCodeViewModel } from './postal-code.vm.js';
import { wageViewModel, WageViewModel } from './wage.vm.js';
import { freeFireViewModel, FreeFireViewModel } from './freefire.vm.js';
import { cekGilaViewModel, CekGilaViewModel } from './cek-gila.vm.js';
import { fishingViewModel, FishingViewModel } from './fishing.vm.js';
import { amongUsViewModel, AmongUsViewModel } from './among-us.vm.js';
import { commandPluginManager, PluginManager } from '../plugins/plugin-manager.js';
import { buildMenuMessages } from './menu.catalog.js';

export interface RouteResult {
  handled: boolean;
  isMenu?: boolean;
  menuText?: string;
  menuMessages?: string[];
  image?: Buffer;
  imageUrl?: string;
  mentions?: string[];
}

export class CommandRouter {
  constructor(
    private readonly stickerVM: StickerViewModel = stickerViewModel,
    private readonly audioVM: AudioViewModel = audioViewModel,
    private readonly log = defaultLogger,
    private readonly ivanVM: IvanViewModel = new IvanViewModel(),
    private readonly tebakVM: TebakViewModel = new TebakViewModel(),
    private readonly gameVM: GameViewModel = new GameViewModel(),
    private readonly settingsVM?: SettingsViewModel,
    private readonly groupVM?: GroupViewModel,
    private readonly amongUsVM: AmongUsViewModel = amongUsViewModel,
    private readonly githubVM: GitHubProfileViewModel = new GitHubProfileViewModel(),
    private readonly pluginManager: PluginManager = commandPluginManager,
    private readonly myAnimeListVM: MyAnimeListViewModel = myAnimeListViewModel,
    private readonly mandiVM: MandiViewModel = new MandiViewModel(),
    private readonly kursVM: KursViewModel = kursViewModel,
    private readonly cryptoVM: CryptoViewModel = cryptoViewModel,
    private readonly steamVM: SteamViewModel = steamViewModel,
    private readonly tcgVM: TcgViewModel = tcgViewModel,
    private readonly tmdbVM: TmdbViewModel = tmdbViewModel,
    private readonly islamVM: IslamViewModel = islamViewModel,
    private readonly autoSholatVM: AutoSholatViewModel = autoSholatViewModel,
    private readonly holidayVM: HolidayViewModel = holidayViewModel,
    private readonly bmkgVM: BmkgViewModel = bmkgViewModel,
    private readonly postalCodeVM: PostalCodeViewModel = postalCodeViewModel,
    private readonly wageVM: WageViewModel = wageViewModel,
    private readonly freefireVM: FreeFireViewModel = freeFireViewModel,
    private readonly cekGilaVM: CekGilaViewModel = cekGilaViewModel,
    private readonly fishingVM: FishingViewModel = fishingViewModel
  ) {}
  /**
   * Menghasilkan teks informasi kesehatan bot Termux (uptime, RAM, antrean, sesi aktif)
   */
  getStatusText(): string {
    const uptimeSec = Math.floor(process.uptime());
    const hrs = Math.floor(uptimeSec / 3600);
    const mins = Math.floor((uptimeSec % 3600) / 60);
    const secs = uptimeSec % 60;

    const mem = process.memoryUsage();
    const rssMB = (mem.rss / 1024 / 1024).toFixed(1);
    const heapMB = (mem.heapUsed / 1024 / 1024).toFixed(1);

    const sessions = Object.values(sessionStore.getState().sessions);
    const connectedCount = sessions.filter((s) => s.status === 'connected').length;

    return (
      `📊 *STATUS BOT TERMUX*\n\n` +
      `• *Uptime:* ${hrs}j ${mins}m ${secs}d\n` +
      `• *RAM (RSS / Heap):* ${rssMB} MB / ${heapMB} MB\n` +
      `• *Antrean FFmpeg:* ${mediaQueue.running ? 'sedang memproses' : 'kosong'} (${mediaQueue.pendingCount} menunggu)\n` +
      `• *Sesi aktif:* ${connectedCount} / ${sessions.length} tersimpan`
    );
  }

  /**
   * Mem-parsing teks pesan dan meneruskan perintah ke ViewModel terkait
   */
  async route(context: ParsedCommand): Promise<RouteResult> {
    const { rawText } = context;
    const prefix = config.prefix;

    // Jika pesan tidak diawali dengan prefix, abaikan
    if (!rawText.startsWith(prefix)) {
      if (!context.isGroup || !this.amongUsVM.hasOpenLobby(context.chatId)) {
        return { handled: false };
      }
      const joinResult = await this.amongUsVM.handleNonPrefixJoin({
        chatId: context.chatId,
        command: rawText.trim(),
        args: [],
        senderId: context.senderId,
        senderJid: context.senderJid,
        participantJid: context.participantJid,
        dmJid: context.dmJid,
        senderName: context.senderName,
        isGroup: context.isGroup,
      });
      return joinResult
        ? {
            handled: true,
            isMenu: true,
            menuText: joinResult.text,
            mentions: joinResult.mentions,
          }
        : { handled: false };
    }

    // Ambil string perintah tanpa prefix
    const parts = rawText.slice(prefix.length).trim().split(/\s+/);
    const command = parts[0]?.toLowerCase();
    const args = parts.slice(1);

    context.command = command;
    context.args = args;

    this.log.info({ command, chatId: context.chatId }, 'Perintah diterima');

    try {
      switch (command) {
        case 's':
        case 'stiker':
        case 'sticker':
          await this.stickerVM.handleSticker(context, false);
          return { handled: true };

        case 'scrop':
        case 'stikercrop':
          await this.stickerVM.handleSticker(context, true);
          return { handled: true };

        case 'toimg':
        case 'img':
          await this.stickerVM.handleStickerToImage(context);
          return { handled: true };

        case 'som':
        case 'ss':
        case 'soundsticker':
          await this.stickerVM.handleSoundSticker(context);
          return { handled: true };

        case 'audio':
        case 'mp3':
        case 'potong':
        case 'trim':
          await this.audioVM.handleAudio(context, false);
          return { handled: true };

        case 'vn':
        case 'voicenote':
        case 'ptt':
          await this.audioVM.handleAudio(context, true);
          return { handled: true };

        case 'menu':
        case 'help':
        case 'bantuan': {
          if (context.args.length > 1) {
            return {
              handled: true,
              isMenu: true,
              menuText: `Gunakan ${prefix}menu, ${prefix}menu all, atau ${prefix}menu alldetail.`,
            };
          }
          const menuMessages = buildMenuMessages(
            context.args[0]?.toLowerCase(),
            prefix,
            await this.pluginManager.getCommands()
          );
          if (!menuMessages) {
            return {
              handled: true,
              isMenu: true,
              menuText: `Gunakan ${prefix}menu, ${prefix}menu all, atau ${prefix}menu alldetail.`,
            };
          }
          return {
            handled: true,
            isMenu: true,
            ...(menuMessages.messages.length === 1
              ? { menuText: menuMessages.messages[0] }
              : { menuMessages: menuMessages.messages }),
          };
        }

        case 'id':
          return {
            handled: true,
            isMenu: true,
            menuText: `🆔 *ID chat ini:*\n\`${context.chatId}\`\n\n_Salin ID di atas lalu tambahkan ke variabel ALLOWED_CHATS di file .env._`,
          };

        case 'ivan': {
          const res = this.ivanVM.ask({
            chatId: context.chatId,
            quotedParticipant: context.quotedParticipant,
          });
          if (!res) {
            return { handled: true };
          }
          return {
            handled: true,
            isMenu: true,
            menuText: res.text,
            mentions: res.mentions.length > 0 ? res.mentions : undefined,
          };
        }

        case 'jawab': {
          const res = this.ivanVM.requestGiveUp({
            chatId: context.chatId,
            senderJid: context.senderId,
          });
          return {
            handled: true,
            isMenu: true,
            menuText: res.text,
          };
        }

        case 'status':
        case 'ping':
          return {
            handled: true,
            isMenu: true,
            menuText: this.getStatusText(),
          };

        case 'tebak': {
          const levelArg = context.args.length > 0 ? context.args.join(' ').trim() : undefined;
          const res = await this.tebakVM.ask({
            chatId: context.chatId,
            levelArg,
          });
          if (!res) {
            return { handled: true };
          }
          if ('image' in res) {
            return {
              handled: true,
              image: res.image,
              menuText: res.caption,
            };
          }
          return {
            handled: true,
            isMenu: true,
            menuText: res.text,
          };
        }

        case 'petunjuk': {
          const res = this.tebakVM.hint({ chatId: context.chatId });
          return {
            handled: true,
            isMenu: true,
            menuText: res.text,
          };
        }

        case 'ttt':
        case 'tictactoe':
          return {
            handled: true,
            isMenu: true,
            menuText: this.gameVM.tictactoe({
              chatId: context.chatId,
              senderJid: context.senderId,
            }).text,
          };

        case 'hangman':
          return {
            handled: true,
            isMenu: true,
            menuText: this.gameVM.hangman({ chatId: context.chatId }).text,
          };

        case 'guess':
        case 'tebak-huruf': {
          const letter = context.args[0] || '';
          const res = this.gameVM.guessHangman({
            chatId: context.chatId,
            letter,
          });
          return {
            handled: true,
            isMenu: true,
            menuText: res?.text || 'Belum ada game Hangman aktif. Ketik .hangman untuk memulai.',
          };
        }

        case 'bomb':
        case 'bom':
          return {
            handled: true,
            isMenu: true,
            menuText: this.gameVM.bomb({
              chatId: context.chatId,
              senderJid: context.senderId,
            }).text,
          };

        case 'trivia': {
          const res = this.ivanVM.ask({
            chatId: context.chatId,
            quotedParticipant: context.quotedParticipant,
          });
          return {
            handled: true,
            isMenu: true,
            menuText: res?.text || 'Trivia masih dalam masa jeda. Coba beberapa saat lagi.',
            mentions: res?.mentions.length ? res.mentions : undefined,
          };
        }

        case 'answer':
        case 'jawaban': {
          const text = context.args.join(' ').trim();
          if (!text) {
            return {
              handled: true,
              isMenu: true,
              menuText: 'Gunakan .answer <jawaban>.',
            };
          }
          const res = this.ivanVM.judge({
            chatId: context.chatId,
            senderJid: context.senderId,
            text,
          });
          return {
            handled: true,
            isMenu: true,
            menuText: res?.text || 'Jawaban tidak aktif atau format tidak dikenali.',
            mentions: res?.mentions,
          };
        }

        case 'ban':
        case 'unban': {
          if (!this.settingsVM) throw new Error('Settings persisten belum diinisialisasi.');
          const target = context.quotedParticipant || context.mentionedJids?.[0] || context.args[0] || '';
          const text = await this.settingsVM.banUser(
            context.senderId,
            target,
            command === 'ban',
            context.alternateSenderId
          );
          return {
            handled: true,
            isMenu: true,
            menuText: text,
            mentions: target.includes('@') ? [target] : undefined,
          };
        }

        case 'mod': {
          if (!this.settingsVM) throw new Error('Settings persisten belum diinisialisasi.');
          const action = context.args[0]?.toLowerCase();
          const target = context.quotedParticipant || context.mentionedJids?.[0] || context.args[1] || '';
          if (action !== 'add' && action !== 'remove') {
            return {
              handled: true,
              isMenu: true,
              menuText: 'Gunakan .mod add @pengguna atau .mod remove @pengguna.',
            };
          }
          const text = await this.settingsVM.setModerator(
            context.senderId,
            target,
            action === 'add',
            context.alternateSenderId
          );
          return {
            handled: true,
            isMenu: true,
            menuText: text,
            mentions: target.includes('@') ? [target] : undefined,
          };
        }

        case 'mode': {
          if (!this.settingsVM) throw new Error('Settings persisten belum diinisialisasi.');
          return {
            handled: true,
            isMenu: true,
            menuText: await this.settingsVM.setMode(
              context.senderId,
              context.args[0] || '',
              context.alternateSenderId
            ),
          };
        }

        case 'welcome': {
          if (!this.settingsVM) throw new Error('Settings persisten belum diinisialisasi.');
          const action = context.args[0]?.toLowerCase();
          if (action !== 'on' && action !== 'off') {
            return {
              handled: true,
              isMenu: true,
              menuText: 'Gunakan .welcome on atau .welcome off.',
            };
          }
          return {
            handled: true,
            isMenu: true,
            menuText: await this.settingsVM.setWelcome(
              context.senderId,
              context.chatId,
              context.isGroup === true,
              context.isGroupAdmin === true,
              action === 'on',
              context.alternateSenderId
            ),
          };
        }

        default:
          if (!command) return { handled: false };
          const pluginResponse = await this.pluginManager.dispatch(command, context, {
            stickerVM: this.stickerVM,
            groupVM: this.groupVM,
            githubVM: this.githubVM,
            myAnimeListVM: this.myAnimeListVM,
            mandiVM: this.mandiVM,
            kursVM: this.kursVM,
            cryptoVM: this.cryptoVM,
            steamVM: this.steamVM,
            tcgVM: this.tcgVM,
            tmdbVM: this.tmdbVM,
            islamVM: this.islamVM,
            autoSholatVM: this.autoSholatVM,
            holidayVM: this.holidayVM,
            bmkgVM: this.bmkgVM,
            postalCodeVM: this.postalCodeVM,
            wageVM: this.wageVM,
            freefireVM: this.freefireVM,
            cekGilaVM: this.cekGilaVM,
            fishingVM: this.fishingVM,
            amongUsVM: this.amongUsVM,
          });
          return pluginResponse
            ? { handled: true, ...pluginResponse }
            : { handled: false };
      }
    } catch (error) {
      this.log.error({ err: error, command }, 'Error saat mengeksekusi routing perintah');
      return {
        handled: true,
        isMenu: true,
        menuText: '❌ Perintah gagal diproses. Periksa log bot, lalu coba lagi.',
      };
    }
  }
}

export const commandRouter = new CommandRouter();
