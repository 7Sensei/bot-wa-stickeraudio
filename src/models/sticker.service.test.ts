import assert from 'node:assert/strict';
import test from 'node:test';
import { createStickerExif, parseStickerExifMetadata } from './sticker.service.js';

test('sticker EXIF parser reads generated pack metadata from the binary payload', () => {
  const exif = createStickerExif('Test pack', 'Test author', ['✨', '🔥']);

  assert.deepEqual(parseStickerExifMetadata(exif), {
    packName: 'Test pack',
    publisher: 'Test author',
    emojis: ['✨', '🔥'],
  });
});

test('sticker EXIF parser rejects malformed or unrelated payloads', () => {
  assert.equal(parseStickerExifMetadata(Buffer.from('not-json')), null);
  assert.equal(parseStickerExifMetadata(Buffer.from('{"other":"value"}')), null);
});
