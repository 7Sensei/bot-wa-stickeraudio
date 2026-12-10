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
import { ipstackViewModel, IpstackViewModel } from './ipstack.vm.js';
import { myAnimeListViewModel, MyAnimeListViewModel } from './myanimelist.vm.js';
import { commandPluginManager, PluginManager } from '../plugins/plugin-manager.js';

export interface RouteResult {
  handled: boolean;
  isMenu?: boolean;
  menuText?: string;
  image?: Buffer;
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
    private readonly githubVM: GitHubProfileViewModel = new GitHubProfileViewModel(),
    private readonly pluginManager: PluginManager = commandPluginManager,
    private readonly ipstackVM: IpstackViewModel = ipstackViewModel,
    private readonly myAnimeListVM: MyAnimeListViewModel = myAnimeListViewModel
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
   * Menghasilkan teks bantuan menu perintah dalam bahasa Indonesia
   */
  getMenuText(): string {
    const p = config.prefix;
    return (
      `🤖 *BOT WHATSAPP STIKER & AUDIO* 🤖\n` +
      `_Dioptimalkan khusus untuk Termux (Android)_\n\n` +
      `📌 *Daftar Perintah:*\n` +
      `  • *${p}s* atau *${p}stiker*\n` +
      `    Ubah gambar/video/GIF/WebM jadi stiker.\n` +
      `    _Bisa tambah waktu mulai & pack/author:_\n` +
      `    \`${p}s 0:05 Nama Pack | Nama Pembuat\`\n\n` +
      `  • *${p}scrop*\n` +
      `    Sama seperti ${p}s, tapi crop penuh 1:1 tanpa ruang kosong.\n\n` +
      `  • *${p}toimg*\n` +
      `    Ubah stiker statis kembali menjadi gambar PNG.\n\n` +
      `  • *${p}exif*\n` +
      `    Lihat pack dan pembuat stiker (balas stiker dengan perintah ini).\n\n` +
      `  • *${p}som* atau *${p}ss*\n` +
      `    Ubah video jadi stiker bersuara (sound sticker).\n` +
      `    _Bisa tambah waktu mulai & pack/author:_\n` +
      `    \`${p}som 0:05 Nama Pack | Nama Pembuat\`\n\n` +
      `  • *${p}audio* / *${p}potong*\n` +
      `    Ekstrak audio MP3 (bisa tambah waktu mulai, durasi, & efek).\n` +
      `    Contoh: \`${p}potong 0:10 15\` atau \`${p}audio bass\`\n\n` +
      `  • *${p}vn*\n` +
      `    Ubah audio/video jadi Voice Note (efek: \`bass\`, \`chipmunk\`, \`lambat\`, \`robot\`).\n\n` +
      `  • *${p}status* / *${p}ping*\n` +
      `    Cek kondisi bot Termux (RAM, uptime, antrean, sesi aktif).\n\n` +
      `  • *${p}menu*\n` +
      `    Menampilkan pesan menu bantuan ini.\n\n` +
      `  • *${p}id*\n` +
      `    Menampilkan ID chat ini (berguna untuk mengisi ALLOWED_CHATS di .env).\n\n` +
      `  • *${p}ivan*\n` +
      `    Kirim pertanyaan trivia acak; jawab langsung di chat (reply untuk menandai orang).\n\n` +
      `  • *${p}jawab*\n` +
      `    Menyerah dan tampilkan jawaban pertanyaan ${p}ivan atau ${p}tebak yang aktif.\n\n` +
      `  • *${p}tebak* [level | list]\n` +
      `    Main tebak gambar berlevel (ketik \`${p}tebak list\` untuk daftar level).\n\n` +
      `  • *${p}petunjuk*\n` +
      `    Minta petunjuk huruf untuk soal ${p}tebak yang sedang aktif.\n\n` +
      `  • *${p}ttt* / *${p}tictactoe*\n` +
      `    Tic-Tac-Toe untuk dua pemain. Balas angka 1-9 untuk bermain.\n\n` +
      `  • *${p}hangman*\n` +
      `    Tebak kata huruf per huruf langsung di chat.\n\n` +
      `  • *${p}bomb* / *${p}bom*\n` +
      `    Pilih kotak 1-9 dan hindari bom.\n\n` +
      `  • *${p}trivia* / *${p}answer*\n` +
      `    Mulai atau jawab trivia menggunakan bank pertanyaan lokal.\n\n` +
      `  • *${p}ban* / *${p}unban*\n` +
      `    Ban atau buka ban pengguna (owner/mod; tag atau balas pengguna).\n\n` +
      `  • *${p}mod add|remove*\n` +
      `    Atur moderator bot (khusus owner).\n\n` +
      `  • *${p}mode public|private|self*\n` +
      `    Atur siapa yang dapat menggunakan perintah bot.\n\n` +
      `  • *${p}welcome on|off*\n` +
      `    Aktifkan/nonaktifkan pesan welcome dan goodbye untuk grup ini.\n\n` +
      `  • *${p}gc-info / ${p}gc-link / ${p}gc-close / ${p}gc-open*\n` +
      `    Info, tautan, dan pengaturan grup (perintah pengelolaan grup memerlukan admin).\n\n` +
      `  • *${p}gc-add / ${p}gc-kick / ${p}gc-promote / ${p}gc-demote*\n` +
      `    Kelola anggota grup dengan tag, reply, atau nomor.\n\n` +
      `  • *${p}gc-desc / ${p}gc-rename / ${p}del*\n` +
      `    Ubah info grup atau hapus pesan yang dibalas.\n\n` +
      `  • *${p}join <tautan grup>*\n` +
      `    Gabungkan bot ke grup dari chat pribadi (khusus owner).\n\n` +
      `  • *${p}ghstalk <username>*\n` +
      `    Lihat informasi profil publik GitHub.\n\n` +
      `  • *${p}ip <alamat IP>*\n` +
      `    Lihat perkiraan lokasi IP; bisa reply pesan berisi IP lalu ketik ${p}ip.\n\n` +
      `  • *${p}ipbot*\n` +
      `    Lihat IP publik dan perkiraan lokasi koneksi server bot.\n\n` +
      `  • *${p}anime <judul>* / *${p}mal <judul>*\n` +
      `    Cari informasi anime dari MyAnimeList.\n\n` +
      `  • *${p}animeinfo <ID>* / *${p}mangainfo <ID>*\n` +
      `    Lihat detail anime atau manga berdasarkan ID MyAnimeList.\n\n` +
      `  • *${p}topanime* [tipe]\n` +
      `    Lihat ranking anime MAL (contoh: ${p}topanime airing).\n\n` +
      `  • *${p}seasonal* [musim] [tahun]\n` +
      `    Lihat anime per musim (contoh: ${p}seasonal summer 2026).\n\n` +
      `  • *${p}manga* <judul> / *${p}topmanga* [tipe]\n` +
      `    Cari manga atau lihat ranking manga MyAnimeList.\n\n` +
      `⚙️ *Batasan Media:*\n` +
      `  • Gambar: Maksimal ${config.maxImageSizeMB}MB\n` +
      `  • Video: Maksimal ${config.maxVideoSizeMB}MB\n` +
      `  • Durasi stiker animasi: Maksimal ${config.maxStickerVideoDurationSec} detik\n` +
      `  • Stiker bersuara: Maksimal 500 KB (WebP) & 256 KB (Audio Opus)\n` +
      `  • Antrean: 1 media pada satu waktu agar HP tetap hemat RAM & adem.`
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
      return { handled: false };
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
        case 'bantuan':
          return {
            handled: true,
            isMenu: true,
            menuText: this.getMenuText(),
          };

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
            ipstackVM: this.ipstackVM,
            myAnimeListVM: this.myAnimeListVM,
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
