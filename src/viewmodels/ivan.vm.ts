import { config } from '../config/index.js';
import { TRIVIA_ACCEPT } from '../data/trivia-accept.js';
import { isCorrect, parseConfirm, wordCount, type AnswerSpec } from '../models/answer-matcher.js';
import { QuestionRepository } from '../models/question.repository.js';

export interface IvanAskResult {
  text: string;
  mentions: string[];
}

export interface IvanJudgeResult {
  kind: 'correct' | 'wrong' | 'giveup' | 'continue';
  text: string;
  mentions?: string[];
}

export interface IvanRevealResult {
  text: string;
}

export class IvanViewModel {
  constructor(
    private readonly repo: QuestionRepository = new QuestionRepository(),
    private readonly acceptMap: Record<number, AnswerSpec> = TRIVIA_ACCEPT,
    private readonly maxWrongPerUser: number = config.ivanMaxWrongPerUser
  ) {}

  /**
   * Mengambil satu pertanyaan trivia acak dan membukanya sebagai pertanyaan aktif untuk chatId.
   * Mengembalikan null jika kena jeda 5 detik.
   */
  ask(params: { chatId: string; quotedParticipant?: string }): IvanAskResult | null {
    const { chatId, quotedParticipant } = params;
    const question = this.repo.drawQuestion(chatId);
    if (!question) return null;

    const targetJid = quotedParticipant?.trim() || undefined;
    this.repo.startQuestion(chatId, question, { targetJid });

    if (targetJid) {
      const numberPart = targetJid.split('@')[0] || targetJid;
      return {
        text: `🧠 Trivia untuk @${numberPart} (${question.category}):\n\n${question.text}\n\nJawab langsung di chat. Ketik .jawab untuk menyerah.`,
        mentions: [targetJid],
      };
    }

    return {
      text: `🧠 Trivia (${question.category}):\n\n${question.text}\n\nJawab langsung di chat. Ketik .jawab untuk menyerah.`,
      mentions: [],
    };
  }

  /**
   * Meminta konfirmasi menyerah untuk pertanyaan aktif di chatId (.jawab).
   */
  requestGiveUp(params: { chatId: string; senderJid: string }): IvanRevealResult {
    const { chatId, senderJid } = params;
    const active = this.repo.getActive(chatId);
    if (!active) {
      return { text: 'Belum ada pertanyaan aktif. Ketik .ivan dulu.' };
    }

    this.repo.setPendingGiveUp(chatId, senderJid);
    return {
      text: '🏳️ Yakin mau menyerah?\n\nKetik y untuk menyerah dan lihat jawaban.\nKetik n atau t untuk lanjut menjawab.\n(berlaku 30 detik)',
    };
  }

  /**
   * Mengevaluasi pesan teks biasa pada chatId:
   * (1) Konfirmasi menyerah milik pengirim yang sama (y/n/t)
   * (2) Penilaian kandidat jawaban pertanyaan aktif
   */
  judge(params: { chatId: string; senderJid: string; text: string }): IvanJudgeResult | null {
    const { chatId, senderJid, text } = params;
    const active = this.repo.getActive(chatId);
    if (!active) return null;

    // 1. Cek konfirmasi menyerah milik pengirim ini lebih dulu
    const pending = this.repo.getPendingGiveUp(chatId);
    if (pending && pending.senderJid === senderJid) {
      const confirm = parseConfirm(text);
      if (confirm === 'yes') {
        const closed = this.repo.close(chatId);
        return {
          kind: 'giveup',
          text: `💡 Jawabannya: ${closed?.answer ?? active.question.answer}`,
        };
      }
      if (confirm === 'no') {
        this.repo.clearPendingGiveUp(chatId);
        return {
          kind: 'continue',
          text: '👍 Oke, silakan lanjut menjawab.',
        };
      }
      // Pesan lain: hapus konfirmasi diam-diam lalu nilai sebagai jawaban biasa
      this.repo.clearPendingGiveUp(chatId);
    }

    // 2. Penilaian jawaban: jika pertanyaan ditujukan ke seseorang, hanya JID tersebut yang dinilai
    if (active.targetJid && active.targetJid !== senderJid) {
      return null;
    }

    const words = wordCount(text);
    if (words === 0 || words > 8) {
      return null;
    }

    const spec = this.acceptMap[active.question.id];
    if (spec && isCorrect(text, spec)) {
      this.repo.close(chatId);
      const numberPart = senderJid.split('@')[0] || senderJid;
      return {
        kind: 'correct',
        text: `✅ Benar, @${numberPart}! Jawabannya: ${active.question.answer}`,
        mentions: [senderJid],
      };
    }

    // Cek batas maksimal balasan salah per pengirim per pertanyaan
    if (this.repo.getWrongCount(chatId, senderJid) >= this.maxWrongPerUser) {
      return null;
    }

    this.repo.recordWrong(chatId, senderJid);
    return {
      kind: 'wrong',
      text: '❌ Jawabanmu salah, coba lagi!',
    };
  }
}
