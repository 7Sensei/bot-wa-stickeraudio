import { TRIVIA_QUESTIONS, type TriviaQuestion } from '../data/trivia-questions.js';

/**
 * Repositori pertanyaan trivia per chatId (disimpan di memori).
 * - Mengacak deck pertanyaan tanpa pengulangan sampai semua pertanyaan keluar.
 * - Menyimpan pertanyaan terakhir per chatId untuk perintah .jawab.
 * - Menerapkan jeda (cooldown) 5 detik per chatId untuk .ivan.
 */
export class QuestionRepository {
  private decks = new Map<string, TriviaQuestion[]>();
  private lastQuestionByChat = new Map<string, TriviaQuestion>();
  private lastAskTimeByChat = new Map<string, number>();

  constructor(
    private readonly questions: TriviaQuestion[] = TRIVIA_QUESTIONS,
    private readonly now: () => number = () => Date.now(),
    private readonly cooldownMs = 5_000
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

    const question = deck.pop()!;
    this.lastQuestionByChat.set(chatId, question);
    return question;
  }

  /**
   * Mengambil dan menghapus pertanyaan terakhir untuk chatId tertentu
   */
  popLastQuestion(chatId: string): TriviaQuestion | null {
    const question = this.lastQuestionByChat.get(chatId);
    if (!question) return null;
    this.lastQuestionByChat.delete(chatId);
    return question;
  }
}
