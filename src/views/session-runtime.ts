import { createStickerStore } from '../stores/sticker.store.js';
import { createAudioStore } from '../stores/audio.store.js';
import { QuestionRepository } from '../models/question.repository.js';
import { TebakRepository } from '../models/tebak.repository.js';
import { StickerViewModel } from '../viewmodels/sticker.vm.js';
import { AudioViewModel } from '../viewmodels/audio.vm.js';
import { IvanViewModel } from '../viewmodels/ivan.vm.js';
import { TebakViewModel } from '../viewmodels/tebak.vm.js';
import { GameViewModel } from '../viewmodels/game.vm.js';
import { SettingsViewModel } from '../viewmodels/settings.vm.js';
import { GroupViewModel } from '../viewmodels/group.vm.js';
import { settingsRepository } from '../models/settings.repository.js';
import { CommandRouter } from '../viewmodels/router.js';
import { WhatsAppView, type WASocket } from './whatsapp.view.js';
import { logger as defaultLogger } from '../utils/logger.js';
import { config } from '../config/index.js';
import { AmongUsViewModel } from '../viewmodels/among-us.vm.js';

export interface SessionRuntime {
  sessionId: string;
  router: CommandRouter;
  ivanVM: IvanViewModel;
  gameVM: GameViewModel;
  settingsVM: SettingsViewModel;
  whatsAppView: WhatsAppView;
  bindSocket: (sock: WASocket) => void;
  dispose: () => void;
}

/**
 * Factory untuk membuat pipeline MVVM terisolasi per sesi WhatsApp
 * (store, ViewModel, router, dan View sendiri-sendiri), sementara
 * mediaQueue tetap 1 singleton global di src/utils/queue.ts.
 */
export function createSessionRuntime(
  sessionId: string,
  log = defaultLogger.child({ session: sessionId })
): SessionRuntime {
  const stStore = createStickerStore();
  const auStore = createAudioStore();
  const questionRepo = new QuestionRepository();
  const tebakRepo = new TebakRepository();
  const stickerVM = new StickerViewModel(stStore, log);
  const audioVM = new AudioViewModel(auStore, log);
  const ivanVM = new IvanViewModel(questionRepo);
  const tebakVM = new TebakViewModel(tebakRepo, questionRepo, config.tebakAnswerWindowSec * 1000, log);
  const gameVM = new GameViewModel();
  const settingsVM = new SettingsViewModel(settingsRepository, config.botOwnerJids);
  const whatsAppView = new WhatsAppView(stStore, auStore, log);
  const groupVM = new GroupViewModel(whatsAppView);
  const amongUsVM = new AmongUsViewModel(
    Math.random,
    (groupJid, text, mentions) => whatsAppView.sendGroupMessage(groupJid, text, mentions),
    (userJid, text) => whatsAppView.sendDirectMessage(userJid, text)
  );
  const router = new CommandRouter(
    stickerVM,
    audioVM,
    log,
    ivanVM,
    tebakVM,
    gameVM,
    settingsVM,
    groupVM,
    amongUsVM
  );
  questionRepo.setExpirationHandler(({ chatId, kind }) => {
    const text =
      kind === 'trivia'
        ? 'Pertanyaan ini sudah ditutup'
        : 'Tebak gambar ini sudah ditutup';
    void whatsAppView.sendMenu(chatId, text);
  });

  return {
    sessionId,
    router,
    ivanVM,
    gameVM,
    settingsVM,
    whatsAppView,
    bindSocket: (sock: WASocket) => whatsAppView.bindSocket(sock),
    dispose: () => {
      amongUsVM.dispose();
      questionRepo.dispose();
      whatsAppView.dispose();
    },
  };
}
