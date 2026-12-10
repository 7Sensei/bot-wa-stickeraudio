import { logger } from './utils/logger.js';
import { ensureTempDir, cleanupTempDir } from './utils/temp-file.js';
import { ensureFfmpegInstallation } from './utils/ffmpeg-check.js';
import { sessionStore } from './stores/session.store.js';
import { sessionManagerVM } from './viewmodels/session-manager.vm.js';
import { CliMenuView } from './views/cli-menu.view.js';
import { config } from './config/index.js';
import { normalizeSettingsJid, settingsRepository } from './models/settings.repository.js';
import { commandPluginManager } from './plugins/plugin-manager.js';

interface CliArgs {
  sessionId?: string;
  all: boolean;
}

function parseCliArgs(argv: string[]): CliArgs {
  let sessionId: string | undefined;
  let all = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--all') {
      all = true;
    } else if (arg === '--session') {
      sessionId = argv[i + 1];
      i++;
    } else if (arg.startsWith('--session=')) {
      sessionId = arg.slice('--session='.length);
    }
  }

  return { sessionId, all };
}

async function bootstrap(): Promise<void> {
  logger.info('Memulai Bot WhatsApp Multi-Sesi...');

  // 1. Cek FFmpeg dan bersihkan folder temp/ HANYA SEKALI saat startup
  await ensureFfmpegInstallation();
  await ensureTempDir();
  await cleanupTempDir();

  if (!config.botOwnerJids.some((jid) => normalizeSettingsJid(jid))) {
    throw new Error('BOT_OWNER_JIDS wajib diisi dengan minimal satu JID owner sebelum bot dijalankan.');
  }
  await settingsRepository.connect(config.settingsDatabasePath);
  logger.info({ database: config.settingsDatabasePath }, 'Database Sequelize SQLite terhubung');
  await commandPluginManager.start();

  // 2. Migrasi sesi lama (jika ada) dan muat seluruh sesi tersimpan
  try {
    await sessionManagerVM.init();
  } catch (err) {
    logger.error({ err }, 'Gagal menginisialisasi penyimpanan sesi');
    await commandPluginManager.stop();
    await settingsRepository.close();
    console.error(`❌ ${(err as Error).message}`);
    process.exit(1);
  }

  let menuView: CliMenuView | null = null;
  let isShuttingDown = false;

  const shutdown = async () => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    logger.info('Menutup semua sesi WhatsApp dengan rapi...');
    menuView?.close();
    await sessionManagerVM.stopAll();
    await commandPluginManager.stop();
    try {
      await settingsRepository.close();
    } catch (err) {
      logger.error({ err }, 'Gagal menutup database Sequelize SQLite dengan bersih');
    }
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown();
  });
  process.on('SIGTERM', () => {
    void shutdown();
  });

  const args = parseCliArgs(process.argv.slice(2));
  const savedSessions = Object.values(sessionStore.getState().sessions);

  // 3. Mode non-interaktif: --session <id>
  if (args.sessionId) {
    const target = sessionStore.getState().sessions[args.sessionId];
    if (!target) {
      console.error(`❌ Sesi "${args.sessionId}" tidak ditemukan di folder auth/.`);
      process.exit(1);
    }
    if (target.status === 'logged-out') {
      console.error(
        `❌ Sesi "${args.sessionId}" berstatus logged-out. Jalankan mode interaktif untuk menghapus dan menautkan ulang.`
      );
      process.exit(1);
    }
    logger.info({ session: args.sessionId }, 'Menjalankan sesi tunggal dalam mode non-interaktif');
    await sessionManagerVM.start(args.sessionId);
    return;
  }

  // 4. Mode non-interaktif: --all atau stdin bukan TTY
  if (args.all || !process.stdin.isTTY) {
    const runnable = savedSessions.filter((s) => s.status !== 'logged-out');
    if (runnable.length === 0) {
      console.error(
        '❌ Tidak ada sesi tersimpan yang siap dijalankan. Jalankan `npm start` di terminal interaktif untuk menautkan perangkat terlebih dahulu.'
      );
      process.exit(1);
    }
    logger.info({ count: runnable.length }, 'Menjalankan semua sesi tersimpan dalam mode non-interaktif');
    await sessionManagerVM.startAllSaved();
    return;
  }

  // 5. Mode interaktif (Menu bernomor ramah Termux)
  menuView = new CliMenuView(shutdown);
  await menuView.start();
}

// Tangani uncaught errors agar satu error tidak membuat seluruh proses mati mendadak
process.on('uncaughtException', (err) => {
  logger.error({ err }, 'Uncaught Exception terdeteksi');
});

process.on('unhandledRejection', (reason) => {
  logger.error({ reason }, 'Unhandled Rejection terdeteksi');
});

bootstrap().catch((err) => {
  logger.error({ err }, 'Fatal error saat menjalankan bot');
  process.exit(1);
});
