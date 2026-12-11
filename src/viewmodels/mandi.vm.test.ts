import assert from 'node:assert/strict';
import test from 'node:test';
import { MandiRepository } from '../models/mandi.repository.js';
import { MandiViewModel } from './mandi.vm.js';

test('replies without a mention when no target is provided', () => {
  const viewModel = new MandiViewModel(
    new MandiRepository({ messages: ['Pesan mandi'], now: () => 0 })
  );
  const reply = viewModel.reply({ chatId: 'chat-a' });

  assert.deepEqual(reply, { text: 'Pesan mandi', mentions: [] });
  assert.ok(!reply?.text.includes('@'));
});

test('mentions a supplied target JID in the reply', () => {
  const targetJid = '6281234567890@s.whatsapp.net';
  const viewModel = new MandiViewModel(
    new MandiRepository({ messages: ['Pesan mandi'], now: () => 0 })
  );
  const reply = viewModel.reply({ chatId: 'chat-a', targetJid });

  assert.deepEqual(reply, {
    text: '@6281234567890 Pesan mandi',
    mentions: [targetJid],
  });
});
