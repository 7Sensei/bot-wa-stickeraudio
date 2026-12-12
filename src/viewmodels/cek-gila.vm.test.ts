import assert from 'node:assert/strict';
import test from 'node:test';
import { CekGilaViewModel } from './cek-gila.vm.js';

const mentionedJid = '6281111111111@s.whatsapp.net';
const quotedJid = '6282222222222@s.whatsapp.net';
const senderJid = '6283333333333@s.whatsapp.net';

test('mention target takes priority and is returned as an active mention', () => {
  const result = new CekGilaViewModel(() => 0).handleCommandResult({
    rawInput: 'Budi',
    mentionedJids: [mentionedJid],
    quotedSenderJid: quotedJid,
    senderJid,
  });

  assert.match(result.text, /Target: @6281111111111/);
  assert.deepEqual(result.mentions, [mentionedJid]);
});

test('reply target is mentioned when no explicit mention is present', () => {
  const result = new CekGilaViewModel(() => 0).handleCommandResult({
    rawInput: '',
    quotedSenderJid: quotedJid,
    senderJid,
  });

  assert.match(result.text, /Target: @6282222222222/);
  assert.deepEqual(result.mentions, [quotedJid]);
});

test('manual name is used without a WhatsApp mention', () => {
  const result = new CekGilaViewModel(() => 0).handleCommandResult({
    rawInput: 'Budi Santoso',
    senderJid,
  });

  assert.match(result.text, /Target: Budi Santoso/);
  assert.equal(result.mentions, undefined);
});

test('no target checks the sender and falls back to sender name when sender JID is absent', () => {
  const self = new CekGilaViewModel(() => 0).handleCommandResult({
    rawInput: '',
    senderJid,
    senderName: 'Ayu',
  });
  assert.match(self.text, /Target: @6283333333333/);
  assert.deepEqual(self.mentions, [senderJid]);

  const named = new CekGilaViewModel(() => 0).handleCommandResult({
    rawInput: '',
    senderName: 'Ayu',
  });
  assert.match(named.text, /Target: Ayu/);

  const fallback = new CekGilaViewModel(() => 0).handleCommandResult({ rawInput: '' });
  assert.match(fallback.text, /Target: Kamu/);
});

test('renders all five score ranges with the matching comment and 10-cell bar', () => {
  const ranges = [
    [0, 'Masih waras total, lurus jalan pikirannya.'],
    [16, 'Mulai agak konslet dikit, masih bisa diselamatkan kopi.'],
    [41, 'Setengah waras setengah halu, gejala mulai kelihatan.'],
    [66, 'Level akut! Sering senyum-senyum sendiri lihat layar HP.'],
    [86, 'Stadium akhir / Darurat RSJ! Jangan didekati tanpa pengawasan.'],
  ] as const;

  for (const [score, comment] of ranges) {
    const text = new CekGilaViewModel(() => score / 101).handleCommand('');
    assert.ok(text.includes(`Persentase: *${score}%*`));
    assert.ok(text.includes(comment));
    const bar = text.match(/\[([▓░]{10})\]/)?.[1];
    assert.ok(bar);
    assert.equal(bar.length, 10);
  }
});

test('accepts a complete command string in handleCommand', () => {
  const result = new CekGilaViewModel(() => 0.5).handleCommand('.cekgila Budi');
  assert.match(result, /Target: Budi/);
  assert.match(result, /Persentase: \*50%\*/);
});
