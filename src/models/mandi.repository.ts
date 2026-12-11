import { MANDI_MESSAGES } from '../data/mandi-messages.js';

export interface MandiRepositoryOptions {
  messages?: readonly string[];
  now?: () => number;
  random?: () => number;
  cooldownMs?: number;
}

interface ChatDeck {
  deck: string[];
  lastMessage?: string;
  lastDrawAt?: number;
}

export class MandiRepository {
  private readonly chats = new Map<string, ChatDeck>();
  private readonly messages: readonly string[];
  private readonly now: () => number;
  private readonly random: () => number;
  private readonly cooldownMs: number;

  constructor({
    messages = MANDI_MESSAGES,
    now = Date.now,
    random = Math.random,
    cooldownMs = 3000,
  }: MandiRepositoryOptions = {}) {
    this.messages = messages;
    this.now = now;
    this.random = random;
    this.cooldownMs = cooldownMs;
  }

  draw(chatId: string): string | null {
    const now = this.now();
    const chat = this.chats.get(chatId) ?? { deck: [] };
    if (chat.lastDrawAt !== undefined && now - chat.lastDrawAt < this.cooldownMs) {
      return null;
    }
    if (this.messages.length === 0) return null;

    if (chat.deck.length === 0) {
      chat.deck = this.shuffleMessages();
      if (chat.lastMessage && chat.deck.length > 1 && chat.deck[0] === chat.lastMessage) {
        const differentIndex = chat.deck.findIndex((message) => message !== chat.lastMessage);
        if (differentIndex !== -1) {
          [chat.deck[0], chat.deck[differentIndex]] = [chat.deck[differentIndex]!, chat.deck[0]!];
        }
      }
    }

    const message = chat.deck.shift();
    if (message === undefined) return null;

    chat.lastMessage = message;
    chat.lastDrawAt = now;
    this.chats.set(chatId, chat);
    return message;
  }

  private shuffleMessages(): string[] {
    const deck = [...this.messages];
    for (let index = deck.length - 1; index > 0; index--) {
      const swapIndex = Math.min(index, Math.max(0, Math.floor(this.random() * (index + 1))));
      [deck[index], deck[swapIndex]] = [deck[swapIndex]!, deck[index]!];
    }
    return deck;
  }
}
