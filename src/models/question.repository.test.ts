import assert from 'node:assert/strict';
import test from 'node:test';
import { QuestionRepository } from './question.repository.js';

test('notifies once when an ivan trivia prompt expires', async () => {
  const repo = new QuestionRepository([], Date.now, 0, 15, 15);
  const expirations: string[] = [];
  repo.setExpirationHandler(({ chatId, kind }) => {
    expirations.push(`${chatId}:${kind}`);
  });

  repo.startActive('chat-ivan', {
    kind: 'trivia',
    id: 'test',
    answer: 'answer',
    spec: { accept: ['answer'] },
    windowMs: 10,
  });

  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.deepEqual(expirations, ['chat-ivan:trivia']);
  assert.equal(repo.getActive('chat-ivan'), null);
  repo.dispose();
});

test('notifies when a tebak prompt expires and cancels notification on close', async () => {
  const repo = new QuestionRepository([], Date.now, 0, 15, 15);
  const expirations: string[] = [];
  repo.setExpirationHandler(({ chatId, kind }) => {
    expirations.push(`${chatId}:${kind}`);
  });

  repo.startActive('chat-tebak', {
    kind: 'tebak',
    id: 'test',
    answer: 'answer',
    spec: { accept: ['answer'] },
    windowMs: 10,
  });
  repo.startActive('chat-closed', {
    kind: 'trivia',
    id: 'closed',
    answer: 'answer',
    spec: { accept: ['answer'] },
    windowMs: 10,
  });
  repo.close('chat-closed');

  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.deepEqual(expirations, ['chat-tebak:tebak']);
  repo.dispose();
});
