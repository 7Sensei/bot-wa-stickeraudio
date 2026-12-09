export type TicTacToeSymbol = 'X' | 'O';

export interface TicTacToeRoom {
  chatId: string;
  playerX: string;
  playerO?: string;
  board: Array<TicTacToeSymbol | null>;
  currentTurn: string;
  status: 'waiting' | 'playing';
}

export interface HangmanGame {
  chatId: string;
  word: string;
  guessedLetters: string[];
  wrongGuesses: number;
  maxWrongGuesses: number;
  expiresAt: number;
}

export interface BombGame {
  chatId: string;
  senderJid: string;
  bombPosition: number;
  opened: Set<number>;
  expiresAt: number;
}

export interface TriviaGame {
  chatId: string;
}

const HANGMAN_WORDS = [
  'javascript',
  'whatsapp',
  'termux',
  'stiker',
  'nodejs',
  'indonesia',
  'hangman',
  'komputer',
];

export class GameRepository {
  private ticTacToeByChat = new Map<string, TicTacToeRoom>();
  private hangmanByChat = new Map<string, HangmanGame>();
  private bombByChat = new Map<string, BombGame>();

  constructor(private readonly now: () => number = () => Date.now()) {}

  private expired(expiresAt: number): boolean {
    return this.now() > expiresAt;
  }

  startTicTacToe(chatId: string, senderJid: string): { text: string; joined: boolean } {
    const existing = this.ticTacToeByChat.get(chatId);
    if (existing?.status === 'waiting') {
      if (existing.playerX === senderJid) {
        return { text: 'Anda sudah membuat room Tic-Tac-Toe. Kirim .ttt atau .ttt <ruang> dari pemain lain untuk bergabung.', joined: false };
      }
      existing.playerO = senderJid;
      existing.currentTurn = existing.playerX;
      existing.status = 'playing';
      return { text: this.renderTicTacToe(existing), joined: true };
    }

    const room: TicTacToeRoom = {
      chatId,
      playerX: senderJid,
      board: Array(9).fill(null),
      currentTurn: senderJid,
      status: 'waiting',
    };
    this.ticTacToeByChat.set(chatId, room);
    return { text: '🎮 *TIC-TAC-TOE*\n\nRoom dibuat. Pemain lain ketik *.ttt* untuk bergabung.\nKetik *.ttt keluar* untuk membatalkan.', joined: false };
  }

  getTicTacToe(chatId: string): TicTacToeRoom | undefined {
    return this.ticTacToeByChat.get(chatId);
  }

  moveTicTacToe(chatId: string, senderJid: string, position: number): { text: string; finished: boolean } | null {
    const room = this.ticTacToeByChat.get(chatId);
    if (!room || room.status !== 'playing') return null;
    if (senderJid !== room.currentTurn) {
      return { text: 'Sekarang giliran lawan Anda.', finished: false };
    }

    if (!Number.isInteger(position) || position < 1 || position > 9) {
      return { text: 'Pilihan harus angka 1 sampai 9.', finished: false };
    }

    const index = position - 1;
    if (room.board[index]) {
      return { text: 'Kotak tersebut sudah terisi. Pilih kotak lain.', finished: false };
    }

    const symbol: TicTacToeSymbol = senderJid === room.playerX ? 'X' : 'O';
    room.board[index] = symbol;
    const winner = this.getTicTacToeWinner(room);

    if (winner) {
      this.ticTacToeByChat.delete(chatId);
      return { text: `${this.renderTicTacToe(room)}\n\n🏆 Pemenang: ${winner === 'X' ? '❎ X' : '⭕ O'}!`, finished: true };
    }
    if (room.board.every(Boolean)) {
      this.ticTacToeByChat.delete(chatId);
      return { text: `${this.renderTicTacToe(room)}\n\n🤝 Permainan seri!`, finished: true };
    }

    room.currentTurn = senderJid === room.playerX ? room.playerO! : room.playerX;
    return { text: this.renderTicTacToe(room), finished: false };
  }

  surrenderTicTacToe(chatId: string, senderJid: string): { text: string; finished: boolean } | null {
    const room = this.ticTacToeByChat.get(chatId);
    if (!room) return null;
    if (room.status === 'waiting') {
      if (room.playerX === senderJid) {
        this.ticTacToeByChat.delete(chatId);
        return { text: 'Room Tic-Tac-Toe dibatalkan.', finished: true };
      }
      return null;
    }
    this.ticTacToeByChat.delete(chatId);
    const winner = senderJid === room.playerX ? 'O' : 'X';
    return { text: `🏳️ Pemain menyerah.\n🏆 Pemenang: ${winner === 'X' ? '❎ X' : '⭕ O'}!`, finished: true };
  }

  private getTicTacToeWinner(room: TicTacToeRoom): TicTacToeSymbol | null {
    const patterns = [
      [0, 1, 2], [3, 4, 5], [6, 7, 8],
      [0, 3, 6], [1, 4, 7], [2, 5, 8],
      [0, 4, 8], [2, 4, 6],
    ];
    for (const [a, b, c] of patterns) {
      const value = room.board[a!];
      if (value && value === room.board[b!] && value === room.board[c!]) return value;
    }
    return null;
  }

  private renderTicTacToe(room: TicTacToeRoom): string {
    const symbols = room.board.map((value, i) => value === 'X' ? '❎' : value === 'O' ? '⭕' : `${i + 1}️⃣`);
    const current = room.status === 'playing' ? `\nGiliran: ${room.currentTurn === room.playerX ? '❎ X' : '⭕ O'}\n` : '';
    return (
      `🎮 *TIC-TAC-TOE*\n\n` +
      `${symbols.slice(0, 3).join('')}\n${symbols.slice(3, 6).join('')}\n${symbols.slice(6).join('')}` +
      current +
      `\nBalas dengan angka 1-9 atau ketik *menyerah*.`
    );
  }

  startHangman(chatId: string): string {
    const word = HANGMAN_WORDS[Math.floor(Math.random() * HANGMAN_WORDS.length)]!;
    const game: HangmanGame = {
      chatId,
      word,
      guessedLetters: [],
      wrongGuesses: 0,
      maxWrongGuesses: 6,
      expiresAt: this.now() + 3 * 60 * 1000,
    };
    this.hangmanByChat.set(chatId, game);
    return `🎮 *HANGMAN*\n\nKata: ${this.maskHangman(game)}\nTebak satu huruf langsung di chat.\nKesempatan salah: ${game.maxWrongGuesses}.`;
  }

  guessHangman(chatId: string, letter: string): { text: string; finished: boolean } | null {
    let game = this.hangmanByChat.get(chatId);
    if (!game) return null;
    if (this.expired(game.expiresAt)) {
      this.hangmanByChat.delete(chatId);
      return { text: `⏰ Hangman berakhir. Jawabannya: ${game.word}.`, finished: true };
    }

    const normalized = letter.trim().toLowerCase();
    if (!/^[a-z]$/.test(normalized)) return null;
    if (game.guessedLetters.includes(normalized)) {
      return { text: `Huruf "${normalized}" sudah ditebak sebelumnya.`, finished: false };
    }
    game.guessedLetters.push(normalized);

    if (!game.word.includes(normalized)) {
      game.wrongGuesses++;
      if (game.wrongGuesses >= game.maxWrongGuesses) {
        this.hangmanByChat.delete(chatId);
        return { text: `💀 Kesempatan habis.\nJawaban Hangman: ${game.word}.`, finished: true };
      }
      return {
        text: `❌ Salah! Kata: ${this.maskHangman(game)}\nSisa kesempatan: ${game.maxWrongGuesses - game.wrongGuesses}.`,
        finished: false,
      };
    }

    if (!this.maskHangman(game).includes('_')) {
      this.hangmanByChat.delete(chatId);
      return { text: `🎉 Benar! Jawabannya: ${game.word}.`, finished: true };
    }
    return { text: `✅ Tepat! Kata: ${this.maskHangman(game)}\nHuruf: ${game.guessedLetters.join(', ')}.`, finished: false };
  }

  private maskHangman(game: HangmanGame): string {
    return [...game.word].map((char) => game.guessedLetters.includes(char) ? char : '_').join(' ');
  }

  surrenderHangman(chatId: string): string | null {
    const game = this.hangmanByChat.get(chatId);
    if (!game) return null;
    this.hangmanByChat.delete(chatId);
    return `🏳️ Jawaban Hangman: ${game.word}.`;
  }

  startBomb(chatId: string, senderJid: string): { text: string; bombPosition: number } {
    const bombPosition = Math.floor(Math.random() * 9) + 1;
    const opened = new Set<number>();
    this.bombByChat.set(senderJid, {
      chatId,
      senderJid,
      bombPosition,
      opened,
      expiresAt: this.now() + 3 * 60 * 1000,
    });
    return {
      text: `💣 *BOMB*\n\nPilih kotak 1-9 tanpa menyentuh bom.\n${this.renderBomb(opened)}\n\nMenyerah dengan ketik *menyerah* atau *suren*.`,
      bombPosition,
    };
  }

  pickBomb(chatId: string, senderJid: string, position: number): { text: string; finished: boolean } | null {
    const game = this.bombByChat.get(senderJid);
    if (!game || game.chatId !== chatId) return null;
    if (this.expired(game.expiresAt)) {
      this.bombByChat.delete(senderJid);
      return { text: `⏰ Waktu habis.\nBom berada di kotak ${game.bombPosition}.`, finished: true };
    }
    if (!Number.isInteger(position) || position < 1 || position > 9) return null;
    if (game.opened.has(position)) {
      return { text: 'Kotak itu sudah dibuka. Pilih kotak lain.', finished: false };
    }
    game.opened.add(position);

    if (position === game.bombPosition) {
      this.bombByChat.delete(senderJid);
      return { text: `💥 *BOOM!*\nAnda memilih kotak bom.\n${this.renderBomb(game.opened, game.bombPosition)}`, finished: true };
    }
    if (game.opened.size === 8) {
      this.bombByChat.delete(senderJid);
      return { text: `🎉 Semua kotak aman berhasil dibuka!\n${this.renderBomb(game.opened, game.bombPosition)}`, finished: true };
    }
    return {
      text: `✅ Kotak ${position} aman.\n${this.renderBomb(game.opened)}\n\nPilih kotak lain atau ketik *menyerah*.`,
      finished: false,
    };
  }

  surrenderBomb(chatId: string, senderJid: string): string | null {
    const game = this.bombByChat.get(senderJid);
    if (!game || game.chatId !== chatId) return null;
    this.bombByChat.delete(senderJid);
    return `🏳️ Anda menyerah.\nBom berada di kotak ${game.bombPosition}.`;
  }

  private renderBomb(opened: Set<number>, revealBomb?: number): string {
    return Array.from({ length: 9 }, (_, i) => {
      const position = i + 1;
      if (revealBomb === position) return '💥';
      if (opened.has(position)) return '✅';
      return String(position);
    }).join(' ');
  }

  hasHangman(chatId: string): boolean {
    return this.hangmanByChat.has(chatId);
  }

  hasBomb(chatId: string, senderJid: string): boolean {
    const game = this.bombByChat.get(senderJid);
    return Boolean(game && game.chatId === chatId);
  }
}
