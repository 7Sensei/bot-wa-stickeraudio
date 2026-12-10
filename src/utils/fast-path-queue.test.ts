import assert from 'node:assert/strict';
import test from 'node:test';
import { FastPathQueue } from './fast-path-queue.js';

const delay = (milliseconds: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

test('fast-path queue preserves order within a chat and processes chats concurrently', async () => {
  const queue = new FastPathQueue(2, 10);
  const events: string[] = [];

  const first = queue.enqueue('chat-a', async () => {
    events.push('a1-start');
    await delay(30);
    events.push('a1-end');
  });
  const second = queue.enqueue('chat-a', async () => {
    events.push('a2');
  });
  const otherChat = queue.enqueue('chat-b', async () => {
    events.push('b1');
  });

  await Promise.all([first, second, otherChat]);
  assert.ok(events.indexOf('b1') < events.indexOf('a1-end'));
  assert.ok(events.indexOf('a1-end') < events.indexOf('a2'));
});

test('fast-path queue rejects work explicitly when its pending capacity is full', async () => {
  const queue = new FastPathQueue(1, 1);
  let releaseFirst!: () => void;
  const first = queue.enqueue('chat-a', () => new Promise<void>((resolve) => {
    releaseFirst = resolve;
  }));
  await Promise.resolve();
  const pending = queue.enqueue('chat-b', async () => {});

  await assert.rejects(
    () => queue.enqueue('chat-c', async () => {}),
    /FastPathQueue penuh/
  );
  releaseFirst();
  await Promise.all([first, pending]);
});
