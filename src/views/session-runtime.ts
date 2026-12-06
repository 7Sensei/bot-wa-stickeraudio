import { createStickerStore } from '../stores/sticker.store.js';
import { createAudioStore } from '../stores/audio.store.js';
import { QuestionRepository } from '../models/question.repository.js';
import { StickerViewModel } from '../viewmodels/sticker.vm.js';
import { AudioViewModel } from '../viewmodels/audio.vm.js';
import { IvanViewModel } from '../viewmodels/ivan.vm.js';
import { CommandRouter } from '../viewmodels/router.js';
import { WhatsAppView, type WASocket } from './whatsapp.view.js';
import { logger as defaultLogger } from '../utils/logger.js';

export interface SessionRuntime {
  sessionId: string;
  router: CommandRouter;
  ivanVM: IvanViewModel;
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
  const stickerVM = new StickerViewModel(stStore, log);
  const audioVM = new AudioViewModel(auStore, log);
  const ivanVM = new IvanViewModel(questionRepo);
  const router = new CommandRouter(stickerVM, audioVM, log, ivanVM);
  const whatsAppView = new WhatsAppView(stStore, auStore, log);

  return {
    sessionId,
    router,
    ivanVM,
    whatsAppView,
    bindSocket: (sock: WASocket) => whatsAppView.bindSocket(sock),
    dispose: () => whatsAppView.dispose(),
  };
}
