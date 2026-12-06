import { QuestionRepository } from '../models/question.repository.js';

export interface IvanAskResult {
  text: string;
  mentions: string[];
}

export interface IvanRevealResult {
  text: string;
}

export class IvanViewModel {
  constructor(private readonly repo: QuestionRepository = new QuestionRepository()) {}

  /**
   * Mengambil satu pertanyaan trivia acak untuk chatId.
   * Mengembalikan null jika kena jeda 5 detik.
   */
  ask(params: { chatId: string; quotedParticipant?: string }): IvanAskResult | null {
    const { chatId, quotedParticipant } = params;
    const question = this.repo.drawQuestion(chatId);
    if (!question) return null;

    const targetJid = quotedParticipant?.trim();
    if (targetJid) {
      const numberPart = targetJid.split('@')[0] || targetJid;
      return {
        text: `🧠 Trivia untuk @${numberPart} (${question.category}):\n\n${question.text}\n\nKetik .jawab untuk melihat jawabannya.`,
        mentions: [targetJid],
      };
    }

    return {
      text: `🧠 Trivia (${question.category}):\n\n${question.text}\n\nKetik .jawab untuk melihat jawabannya.`,
      mentions: [],
    };
  }

  /**
   * Membuka jawaban pertanyaan terakhir di chatId dan melupakannya
   */
  reveal(params: { chatId: string }): IvanRevealResult {
    const question = this.repo.popLastQuestion(params.chatId);
    if (!question) {
      return { text: 'Belum ada pertanyaan. Ketik .ivan dulu.' };
    }
    return { text: `✅ Jawaban: ${question.answer}` };
  }
}
