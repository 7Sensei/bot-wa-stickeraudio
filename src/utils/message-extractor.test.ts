import assert from 'node:assert/strict';
import test from 'node:test';
import type { proto } from '@whiskeysockets/baileys';
import {
  extractQuotedMessageId,
  extractQuotedMessageType,
  extractQuotedParticipant,
} from './message-extractor.js';

test('quoted message helpers expose the reply target and its media type', () => {
  const message: proto.IMessage = {
    extendedTextMessage: {
      contextInfo: {
        participant: '6281234567890@s.whatsapp.net',
        stanzaId: 'quoted-message-id',
        quotedMessage: { stickerMessage: {} },
      },
    },
  };

  assert.equal(extractQuotedParticipant(message), '6281234567890@s.whatsapp.net');
  assert.equal(extractQuotedMessageId(message), 'quoted-message-id');
  assert.equal(extractQuotedMessageType(message), 'stickerMessage');
});
