import assert from 'node:assert/strict';
import test from 'node:test';
import { OutboundThrottle } from './outbound-throttle.js';

test('outbound throttle serializes sends and enforces a minimum interval', async () => {
  const throttle = new OutboundThrottle(25);
  const timestamps: number[] = [];

  await Promise.all([
    throttle.enqueue(async () => { timestamps.push(Date.now()); }),
    throttle.enqueue(async () => { timestamps.push(Date.now()); }),
  ]);

  assert.equal(timestamps.length, 2);
  assert.ok(timestamps[1]! - timestamps[0]! >= 20);
});

test('failed outbound work does not block subsequent sends', async () => {
  const throttle = new OutboundThrottle(0);
  await assert.rejects(() => throttle.enqueue(async () => {
    throw new Error('send failed');
  }), /send failed/);
  assert.equal(await throttle.enqueue(async () => 'sent'), 'sent');
});
