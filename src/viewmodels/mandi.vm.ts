import { MandiRepository } from '../models/mandi.repository.js';

export interface MandiReplyInput {
  chatId: string;
  targetJid?: string;
}

export interface MandiReply {
  text: string;
  mentions: string[];
}

export class MandiViewModel {
  constructor(private readonly repository: MandiRepository = new MandiRepository()) {}

  reply({ chatId, targetJid }: MandiReplyInput): MandiReply | null {
    const message = this.repository.draw(chatId);
    if (message === null) return null;
    if (!targetJid) return { text: message, mentions: [] };

    const number = targetJid.split('@')[0] || targetJid;
    return { text: `@${number} ${message}`, mentions: [targetJid] };
  }
}
