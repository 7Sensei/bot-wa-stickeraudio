import assert from 'node:assert/strict';
import test from 'node:test';
import { MANDI_MESSAGES } from '../data/mandi-messages.js';
import { MandiRepository } from './mandi.repository.js';

test('draws every message once before repeating within a chat', () => {
  let now = 0;
  const repository = new MandiRepository({
    now: () => now,
    random: () => 0,
  });
  const drawn: string[] = [];

  for (let index = 0; index < 40; index++) {
    const message = repository.draw('chat-a');
    assert.ok(message);
    drawn.push(message);
    now += 3000;
  }

  assert.equal(new Set(drawn).size, 40);
});

test('reshuffles an exhausted deck without repeating its last message first', () => {
  let now = 0;
  let shuffleCount = 0;
  const repository = new MandiRepository({
    messages: ['pesan-a', 'pesan-b'],
    now: () => now,
    random: () => shuffleCount++ === 0 ? 0 : 1,
  });
  let lastMessage = repository.draw('chat-a')!;
  now += 3000;
  lastMessage = repository.draw('chat-a')!;
  now += 3000;

  const nextDeckFirstMessage = repository.draw('chat-a');
  assert.ok(nextDeckFirstMessage);
  assert.notEqual(nextDeckFirstMessage, lastMessage);
});

test('applies a three-second cooldown independently per chat', () => {
  let now = 0;
  const repository = new MandiRepository({
    now: () => now,
    random: () => 0,
  });

  assert.ok(repository.draw('chat-a'));
  assert.equal(repository.draw('chat-a'), null);
  assert.ok(repository.draw('chat-b'));
  assert.equal(repository.draw('chat-b'), null);

  now = 3000;
  assert.ok(repository.draw('chat-a'));
  assert.ok(repository.draw('chat-b'));
  assert.equal(repository.draw('chat-b'), null);
  now = 6000;
  assert.ok(repository.draw('chat-b'));
});

test('keeps the message deck independent for each chat', () => {
  let now = 0;
  const repository = new MandiRepository({
    messages: ['pesan-a', 'pesan-b', 'pesan-c'],
    now: () => now,
    random: () => 0,
  });

  const firstInChatA = repository.draw('chat-a');
  now += 3000;
  repository.draw('chat-a');
  const firstInChatB = repository.draw('chat-b');

  assert.equal(firstInChatB, firstInChatA);
});

test('mandi messages are unique, non-empty, and at most 200 characters', () => {
  assert.ok(MANDI_MESSAGES.length >= 30);
  assert.equal(new Set(MANDI_MESSAGES).size, MANDI_MESSAGES.length);
  for (const message of MANDI_MESSAGES) {
    assert.ok(message.trim().length > 0);
    assert.ok(message.length <= 200);
  }
});
