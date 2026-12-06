import { config } from '../config/index.js';
import { TRIVIA_QUESTIONS, type TriviaQuestion } from '../data/trivia-questions.js';

export interface ActiveQuestion {
  question: TriviaQuestion;
  startedAt: number;
  targetJid?: string;
  wrongCounts: Map<string, number>;
}

export interface PendingGiveUp {
  senderJid: string;
  expiresAt: number;
}

/**
 * Repositori pertanyaan trivia per chatId (disimpan di memori).
 * - Mengacak deck pertanyaan tanpa pengulangan sampai semua pertanyaan keluar.
 * - Menyimpan pertanyaan aktif per chatId beserta batas waktu dan hitungan salah per pengirim.
 * - Menyimpan status konfirmasi menyerah (.jawab) per chatId.
 * - Menerapkan jeda (cooldown) 5 detik per chatId untuk .ivan.
 */
export class QuestionRepository {
  private decks = new Map<string, TriviaQuestion[]>();
  private activeByChat = new Map<string, ActiveQuestion>();
  private pendingGiveUpByChat = new Map<string, PendingGiveUp>();
  private lastAskTimeByChat = new Map<string, number>();

  constructor(
    private readonly questions: TriviaQuestion[] = TRIVIA_QUESTIONS,
    private readonly now: () => number = () => Date.now(),
    private readonly cooldownMs = 5_000,
    private readonly answerWindowMs = config.ivanAnswerWindowSec * 1000,
    private readonly confirmWindowMs = config.ivanConfirmWindowSec * 1000
  ) {}

  private shuffleQuestions(): TriviaQuestion[] {
    const copy = [...this.questions];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = copy[i]!;
      copy[i] = copy[j]!;
      copy[j] = tmp;
    }
    return copy;
  }

  /**
   * Mengambil satu pertanyaan acak untuk chatId tertentu.
   * Mengembalikan null jika sedang dalam masa jeda (cooldown).
   */
  drawQuestion(chatId: string): TriviaQuestion | null {
    if (this.questions.length === 0) return null;

    const currentTime = this.now();
    const lastAsk = this.lastAskTimeByChat.get(chatId);
    if (lastAsk !== undefined && currentTime - lastAsk < this.cooldownMs) {
      return null;
    }

    this.lastAskTimeByChat.set(chatId, currentTime);

    let deck = this.decks.get(chatId);
    if (!deck || deck.length === 0) {
      deck = this.shuffleQuestions();
      this.decks.set(chatId, deck);
    }

    return deck.pop()!;
  }

  /**
   * Membuka pertanyaan aktif baru di chatId (menggantikan yang lama dan menghapus konfirmasi lama)
   */
  startQuestion(
    chatId: string,
    question: TriviaQuestion,
    options?: { targetJid?: string }
  ): void {
    this.clearPendingGiveUp(chatId);
    this.activeByChat.set(chatId, {
      question,
      startedAt: this.now(),
      targetJid: options?.targetJid,
      wrongCounts: new Map(),
    });
  }

  /**
   * Mengambil pertanyaan aktif untuk chatId; mengembalikan null jika belum ada atau kedaluwarsa
   */
  getActive(chatId: string, currentTime = this.now()): ActiveQuestion | null {
    const active = this.activeByChat.get(chatId);
    if (!active) return null;

    if (currentTime - active.startedAt > this.answerWindowMs) {
      this.activeByChat.delete(chatId);
      this.clearPendingGiveUp(chatId);
      return null;
    }
    return active;
  }

  /**
   * Menyimpan konfirmasi menyerah yang menunggu untuk chatId
   */
  setPendingGiveUp(
    chatId: string,
    senderJid: string,
    currentTime = this.now()
  ): void {
    this.pendingGiveUpByChat.set(chatId, {
      senderJid,
      expiresAt: currentTime + this.confirmWindowMs,
    });
  }

  /**
   * Mengambil konfirmasi menyerah yang masih berlaku (null jika belum ada atau kedaluwarsa)
   */
  getPendingGiveUp(
    chatId: string,
    currentTime = this.now()
  ): PendingGiveUp | null {
    const pending = this.pendingGiveUpByChat.get(chatId);
    if (!pending) return null;

    if (currentTime > pending.expiresAt) {
      this.pendingGiveUpByChat.delete(chatId);
      return null;
    }
    return pending;
  }

  /**
   * Menghapus status konfirmasi menyerah untuk chatId
   */
  clearPendingGiveUp(chatId: string): void {
    this.pendingGiveUpByChat.delete(chatId);
  }

  /**
   * Menutup pertanyaan aktif di chatId (sekaligus menghapus konfirmasi yang menunggu)
   */
  close(chatId: string): TriviaQuestion | null {
    const active = this.getActive(chatId);
    this.activeByChat.delete(chatId);
    this.clearPendingGiveUp(chatId);
    return active?.question ?? null;
  }

  /**
   * Mendapatkan jumlah jawaban salah pengirim pada pertanyaan aktif saat ini
   */
  getWrongCount(chatId: string, jid: string): number {
    const active = this.activeByChat.get(chatId);
    return active?.wrongCounts.get(jid) ?? 0;
  }

  /**
   * Mencatat jawaban salah untuk pengirim tertentu dan mengembalikan jumlah terbaru
   */
  recordWrong(chatId: string, jid: string): number {
    const active = this.activeByChat.get(chatId);
    if (!active) return 0;
    const next = (active.wrongCounts.get(jid) ?? 0) + 1;
    active.wrongCounts.set(jid, next);
    return next;
  }
}
