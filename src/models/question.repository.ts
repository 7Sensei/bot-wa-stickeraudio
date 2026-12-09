import { config } from '../config/index.js';
import { TRIVIA_ACCEPT } from '../data/trivia-accept.js';
import { TRIVIA_QUESTIONS, type TriviaQuestion } from '../data/trivia-questions.js';
import type { AnswerSpec } from './answer-matcher.js';

export type QuestionKind = 'trivia' | 'tebak';

export interface ActivePrompt {
  kind: QuestionKind;
  id: string | number;
  answer: string;
  spec: AnswerSpec;
  startedAt: number;
  expiresAt: number;
  targetJid?: string;
  wrongCounts: Map<string, number>;
  hintsUsed: 0 | 1 | 2;
}

export interface PendingGiveUp {
  senderJid: string;
  expiresAt: number;
}

export interface PromptExpiration {
  chatId: string;
  kind: QuestionKind;
}

/**
 * Repositori state pertanyaan aktif per chatId (mendukung trivia .ivan dan tebak gambar .tebak).
 * - Mengacak deck pertanyaan trivia tanpa pengulangan per chatId.
 * - Menyimpan satu pertanyaan aktif per chatId beserta batas waktu dan hitungan salah per pengirim.
 * - Menyimpan status konfirmasi menyerah (.jawab) per chatId.
 * - Menerapkan jeda (cooldown) 5 detik per chatId untuk .ivan.
 */
export class QuestionRepository {
  private decks = new Map<string, TriviaQuestion[]>();
  private activeByChat = new Map<string, ActivePrompt>();
  private pendingGiveUpByChat = new Map<string, PendingGiveUp>();
  private lastAskTimeByChat = new Map<string, number>();
  private expirationTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private onPromptExpired?: (event: PromptExpiration) => void;

  constructor(
    private readonly questions: TriviaQuestion[] = TRIVIA_QUESTIONS,
    private readonly now: () => number = () => Date.now(),
    private readonly cooldownMs = 5_000,
    private readonly answerWindowMs = config.ivanAnswerWindowSec * 1000,
    private readonly confirmWindowMs = config.ivanConfirmWindowSec * 1000
  ) {}

  setExpirationHandler(handler: (event: PromptExpiration) => void): void {
    this.onPromptExpired = handler;
    for (const [chatId, active] of this.activeByChat) {
      this.scheduleExpiration(chatId, active);
    }
  }

  dispose(): void {
    for (const timer of this.expirationTimers.values()) {
      clearTimeout(timer);
    }
    this.expirationTimers.clear();
    this.activeByChat.clear();
    this.pendingGiveUpByChat.clear();
    this.onPromptExpired = undefined;
  }

  private clearExpirationTimer(chatId: string): void {
    const timer = this.expirationTimers.get(chatId);
    if (timer) clearTimeout(timer);
    this.expirationTimers.delete(chatId);
  }

  private scheduleExpiration(chatId: string, active: ActivePrompt): void {
    this.clearExpirationTimer(chatId);
    if (!this.onPromptExpired) return;

    const timer = setTimeout(() => {
      this.expirePrompt(chatId, active);
    }, Math.max(0, active.expiresAt - this.now()));
    this.expirationTimers.set(chatId, timer);
  }

  private expirePrompt(chatId: string, expected: ActivePrompt): void {
    if (this.activeByChat.get(chatId) !== expected) return;
    this.activeByChat.delete(chatId);
    this.clearExpirationTimer(chatId);
    this.clearPendingGiveUp(chatId);
    this.onPromptExpired?.({ chatId, kind: expected.kind });
  }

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
   * Mengambil satu pertanyaan trivia acak untuk chatId tertentu.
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
   * Membuka pertanyaan aktif generik (trivia atau tebak gambar) di chatId
   */
  startActive(
    chatId: string,
    params: {
      kind: QuestionKind;
      id: string | number;
      answer: string;
      spec: AnswerSpec;
      windowMs: number;
      targetJid?: string;
    }
  ): void {
    this.clearPendingGiveUp(chatId);
    this.clearExpirationTimer(chatId);
    const startedAt = this.now();
    const active: ActivePrompt = {
      kind: params.kind,
      id: params.id,
      answer: params.answer,
      spec: params.spec,
      startedAt,
      expiresAt: startedAt + params.windowMs,
      targetJid: params.targetJid,
      wrongCounts: new Map(),
      hintsUsed: 0,
    };
    this.activeByChat.set(chatId, active);
    this.scheduleExpiration(chatId, active);
  }

  /**
   * Membuka pertanyaan aktif trivia di chatId (menggantikan yang lama dan menghapus konfirmasi lama)
   */
  startQuestion(
    chatId: string,
    question: TriviaQuestion,
    options?: { targetJid?: string }
  ): void {
    this.startActive(chatId, {
      kind: 'trivia',
      id: question.id,
      answer: question.answer,
      spec: TRIVIA_ACCEPT[question.id] ?? { accept: [question.answer] },
      windowMs: this.answerWindowMs,
      targetJid: options?.targetJid,
    });
  }

  /**
   * Mengambil pertanyaan aktif untuk chatId; mengembalikan null jika belum ada atau kedaluwarsa
   */
  getActive(chatId: string, currentTime = this.now()): ActivePrompt | null {
    const active = this.activeByChat.get(chatId);
    if (!active) return null;

    if (currentTime >= active.expiresAt) {
      this.expirePrompt(chatId, active);
      return null;
    }
    return active;
  }

  /**
   * Menaikkan jumlah petunjuk tebak gambar (1 lalu 2); null jika tidak ada tebak gambar aktif atau sudah habis
   */
  incrementHint(chatId: string): 1 | 2 | null {
    const active = this.getActive(chatId);
    if (!active || active.kind !== 'tebak') return null;
    if (active.hintsUsed >= 2) return null;

    const next = (active.hintsUsed + 1) as 1 | 2;
    active.hintsUsed = next;
    return next;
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
  close(chatId: string): ActivePrompt | null {
    const active = this.getActive(chatId);
    this.activeByChat.delete(chatId);
    this.clearExpirationTimer(chatId);
    this.clearPendingGiveUp(chatId);
    return active;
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
