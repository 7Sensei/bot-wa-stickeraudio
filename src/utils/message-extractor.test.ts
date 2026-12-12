import assert from 'node:assert/strict';
import test from 'node:test';
import type { proto } from '@whiskeysockets/baileys';
import {
  extractMentionedJids,
  extractQuotedMessageId,
  extractQuotedMessageText,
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

test('extracts text from a quoted WhatsApp message', () => {
  const message: proto.IMessage = {
    extendedTextMessage: {
      contextInfo: {
        quotedMessage: { conversation: 'Server IP: 8.8.8.8' },
      },
    },
  };

  assert.equal(extractQuotedMessageText(message), 'Server IP: 8.8.8.8');
  assert.equal(extractQuotedMessageText({}), '');
});

test('extracts mentions and reply sender from a message context', () => {
  const message: proto.IMessage = {
    extendedTextMessage: {
      text: '@target',
      contextInfo: {
        participant: '6281234567890@s.whatsapp.net',
        mentionedJid: ['6281111111111@s.whatsapp.net'],
      },
    },
  };

  assert.deepEqual(extractMentionedJids(message), ['6281111111111@s.whatsapp.net']);
  assert.equal(extractQuotedParticipant(message), '6281234567890@s.whatsapp.net');
});
