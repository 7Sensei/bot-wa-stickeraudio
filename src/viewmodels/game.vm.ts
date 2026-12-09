import { GameRepository } from '../models/game.repository.js';

export interface GameResult {
  text: string;
  mentions?: string[];
}

export class GameViewModel {
  constructor(private readonly repo: GameRepository = new GameRepository()) {}

  tictactoe(params: { chatId: string; senderJid: string }): GameResult {
    return this.repo.startTicTacToe(params.chatId, params.senderJid);
  }

  hangman(params: { chatId: string }): GameResult {
    return { text: this.repo.startHangman(params.chatId) };
  }

  bomb(params: { chatId: string; senderJid: string }): GameResult {
    return { text: this.repo.startBomb(params.chatId, params.senderJid).text };
  }

  guessHangman(params: { chatId: string; letter: string }): GameResult | null {
    const result = this.repo.guessHangman(params.chatId, params.letter);
    return result ? { text: result.text } : null;
  }

  surrenderHangman(params: { chatId: string }): GameResult | null {
    const text = this.repo.surrenderHangman(params.chatId);
    return text ? { text } : null;
  }

  pickBomb(params: { chatId: string; senderJid: string; position: number }): GameResult | null {
    const result = this.repo.pickBomb(params.chatId, params.senderJid, params.position);
    return result ? { text: result.text } : null;
  }

  surrenderBomb(params: { chatId: string; senderJid: string }): GameResult | null {
    const text = this.repo.surrenderBomb(params.chatId, params.senderJid);
    return text ? { text } : null;
  }

  moveTicTacToe(params: { chatId: string; senderJid: string; position: number }): GameResult | null {
    const result = this.repo.moveTicTacToe(params.chatId, params.senderJid, params.position);
    return result ? { text: result.text } : null;
  }

  surrenderTicTacToe(params: { chatId: string; senderJid: string }): GameResult | null {
    const result = this.repo.surrenderTicTacToe(params.chatId, params.senderJid);
    return result ? { text: result.text } : null;
  }

  judgeText(params: { chatId: string; senderJid: string; text: string }): GameResult | null {
    const raw = params.text.trim();
    const normalized = raw.toLowerCase();

    if (/^(menyerah|surrender|suren|keluar)$/.test(normalized)) {
      const hangman = this.surrenderHangman(params);
      if (hangman) return hangman;
      const bomb = this.surrenderBomb(params);
      if (bomb) return bomb;
      const ttt = this.surrenderTicTacToe(params);
      if (ttt) return ttt;
      return null;
    }

    if (/^[1-9]$/.test(raw)) {
      const position = Number(raw);
      const tttRoom = this.repo.getTicTacToe(params.chatId);
      if (tttRoom?.status === 'playing') {
        const result = this.moveTicTacToe({ ...params, position });
        if (result) return result;
      }
      const bomb = this.pickBomb({ ...params, position });
      if (bomb) return bomb;
      return null;
    }

    if (/^[a-z]$/i.test(raw) && this.repo.hasHangman(params.chatId)) {
      return this.guessHangman({ chatId: params.chatId, letter: raw });
    }

    return null;
  }
}
