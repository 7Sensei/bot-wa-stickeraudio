import assert from 'node:assert/strict';
import test from 'node:test';
import { buildMenuMessages } from './menu.catalog.js';

test('default menu lists features without command details', () => {
  const result = buildMenuMessages(undefined, '.', [
    'ff', 'freefire', 'cekff', 'mandi', 'cekgila', 'mancing', 'amongus',
  ]);

  assert.ok(result);
  assert.equal(result.messages.length, 1);
  assert.match(result.messages[0]!, /Stiker dan media/);
  assert.match(result.messages[0]!, /Game dan trivia/);
  assert.match(result.messages[0]!, /Hiburan & Fun/);
  assert.doesNotMatch(result.messages[0]!, /\.s\b|Ubah gambar/i);
  assert.doesNotMatch(result.messages[0]!, /Free Fire|freefire/i);
});

test('all menu lists registered commands without summaries', () => {
  const result = buildMenuMessages('all', '.', [
    'anime',
    'mandi',
    'cekgila',
    'gila',
    'mancing',
    'pancing',
    'fishing',
    'topmancing',
    'tasikan',
    'amongus',
    'au',
    'impostor',
    'vote',
    'tuduh',
    'kurs',
    'valas',
    'crypto',
    'koin',
    'coin',
    'steam',
    'tcg',
    'card',
    'kartu',
    'tmdb',
    'film',
    'movie',
    'series',
    'islam',
    'sholat',
    'quran',
    'hadis',
    'arbain',
    'husna',
    'hijriah',
    'kiblat',
    'autosholat',
    'autoadzan',
    'libur',
    'harilibur',
    'tanggalmerah',
    'cuti',
    'bmkg',
    'gempa',
    'infogempa',
    'cuaca',
    'prakiraancuaca',
    'nowcast',
    'peringatancuaca',
    'kodepos',
    'pos',
    'postal',
    'cekkodepos',
    'ump',
    'umk',
    'umr',
    'upah',
    'ff',
    'freefire',
    'cekff',
    'custom-plugin-command',
  ]);

  assert.ok(result);
  assert.equal(result.messages.length, 1);
  assert.match(result.messages[0]!, /\.s\b/);
  assert.match(result.messages[0]!, /\.anime\b/);
  assert.match(result.messages[0]!, /\.mandi\b/);
  assert.match(result.messages[0]!, /\.cekgila\b/);
  assert.match(result.messages[0]!, /\.gila\b/);
  assert.match(result.messages[0]!, /\.mancing\b/);
  assert.match(result.messages[0]!, /\.pancing\b/);
  assert.match(result.messages[0]!, /\.fishing\b/);
  assert.match(result.messages[0]!, /\.topmancing\b/);
  assert.match(result.messages[0]!, /\.tasikan\b/);
  assert.match(result.messages[0]!, /\.amongus\b/);
  assert.match(result.messages[0]!, /\.au\b/);
  assert.match(result.messages[0]!, /\.impostor\b/);
  assert.match(result.messages[0]!, /\.vote\b/);
  assert.match(result.messages[0]!, /\.tuduh\b/);
  assert.match(result.messages[0]!, /\.kurs\b/);
  assert.match(result.messages[0]!, /\.valas\b/);
  assert.match(result.messages[0]!, /\.crypto\b/);
  assert.match(result.messages[0]!, /\.koin\b/);
  assert.match(result.messages[0]!, /\.coin\b/);
  assert.match(result.messages[0]!, /\.steam\b/);
  assert.match(result.messages[0]!, /\.tcg\b/);
  assert.match(result.messages[0]!, /\.card\b/);
  assert.match(result.messages[0]!, /\.kartu\b/);
  assert.match(result.messages[0]!, /\.tmdb\b/);
  assert.match(result.messages[0]!, /\.film\b/);
  assert.match(result.messages[0]!, /\.movie\b/);
  assert.match(result.messages[0]!, /\.series\b/);
  assert.match(result.messages[0]!, /\.islam\b/);
  assert.match(result.messages[0]!, /\.sholat\b/);
  assert.match(result.messages[0]!, /\.quran\b/);
  assert.match(result.messages[0]!, /\.hadis\b/);
  assert.match(result.messages[0]!, /\.arbain\b/);
  assert.match(result.messages[0]!, /\.husna\b/);
  assert.match(result.messages[0]!, /\.hijriah\b/);
  assert.match(result.messages[0]!, /\.kiblat\b/);
  assert.match(result.messages[0]!, /\.autosholat\b/);
  assert.match(result.messages[0]!, /\.autoadzan\b/);
  assert.match(result.messages[0]!, /\.libur\b/);
  assert.match(result.messages[0]!, /\.harilibur\b/);
  assert.match(result.messages[0]!, /\.tanggalmerah\b/);
  assert.match(result.messages[0]!, /\.cuti\b/);
  assert.match(result.messages[0]!, /\.bmkg\b/);
  assert.match(result.messages[0]!, /\.gempa\b/);
  assert.match(result.messages[0]!, /\.infogempa\b/);
  assert.match(result.messages[0]!, /\.cuaca\b/);
  assert.match(result.messages[0]!, /\.prakiraancuaca\b/);
  assert.match(result.messages[0]!, /\.nowcast\b/);
  assert.match(result.messages[0]!, /\.peringatancuaca\b/);
  assert.match(result.messages[0]!, /\.kodepos\b/);
  assert.match(result.messages[0]!, /\.pos\b/);
  assert.match(result.messages[0]!, /\.postal\b/);
  assert.match(result.messages[0]!, /\.cekkodepos\b/);
  assert.match(result.messages[0]!, /\.ump\b/);
  assert.match(result.messages[0]!, /\.umk\b/);
  assert.match(result.messages[0]!, /\.umr\b/);
  assert.match(result.messages[0]!, /\.upah\b/);
  assert.doesNotMatch(result.messages[0]!, /\.ff\b|\.freefire\b|\.cekff\b/i);
  assert.match(result.messages[0]!, /\.custom-plugin-command\b/);
  assert.doesNotMatch(result.messages[0]!, /Ubah gambar|Tampilkan ranking/);
});

test('detailed menu includes summaries and splits output into multiple messages', () => {
  const result = buildMenuMessages('alldetail', '.', [
    'anime',
    'mandi',
    'cekgila',
    'gila',
    'mancing',
    'pancing',
    'fishing',
    'topmancing',
    'tasikan',
    'amongus',
    'au',
    'impostor',
    'vote',
    'tuduh',
    'kurs',
    'crypto',
    'steam',
    'tcg',
    'tmdb',
    'islam',
    'autosholat',
    'libur',
    'bmkg',
    'kodepos',
    'ump',
    'umk',
    'ff',
    'freefire',
    'cekff',
  ]);

  assert.ok(result);
  assert.ok(result.messages.length > 1);
  assert.match(result.messages[0]!, /Semua command dan ringkasan \(1\//);
  assert.ok(result.messages.some((message) => /\.anime\b/.test(message)));
  assert.ok(result.messages.some((message) => /Cari anime/.test(message)));
  assert.ok(result.messages.some((message) =>
    /Kirim pesan lucu soal mandi \(balas atau sebut seseorang untuk menandai\)/.test(message)
  ));
  assert.ok(result.messages.some((message) =>
    /Cek persentase kegilaan diri sendiri atau orang lain.*\(\.cekgila @tag, \.cekgila \(reply pesan\), \.cekgila Budi\)/i.test(message)
  ));
  assert.ok(result.messages.some((message) =>
    /Main Mancing Mania: tangkap ikan, kumpulkan koin, upgrade joran, lihat tas dan papan peringkat.*\(\.mancing, \.mancing tas, \.mancing upgrade, \.topmancing\)/i.test(message)
  ));
  assert.ok(result.messages.some((message) =>
    /Main Among Us grup dengan peran rahasia, petunjuk, dan voting tersangka.*\(\.amongus, ikut, \.amongus mulai, \.amongus vote, \.vote 2\)/i.test(message)
  ));
  assert.ok(result.messages.some((message) =>
    /simulasi konversi Rupiah \(\.kurs USD 100\)/.test(message)
  ));
  assert.ok(result.messages.some((message) =>
    /cek harga kripto atau konversi aset \(\.crypto, \.crypto ETH, \.crypto 1 btc eth\)/i.test(message)
  ));
  assert.ok(result.messages.some((message) =>
    /Cari game, cek detail AppID, atau lihat diskon Steam Indonesia \(\.steam Dota 2, \.steam 730, \.steam diskon\)/i.test(message)
  ));
  assert.ok(result.messages.some((message) =>
    /Cari kartu, cek detail dan riwayat harga, daftar set atau TCG \(\.tcg one-piece luffy, \.tcg detail 253325, \.tcg sets pokemon, \.tcg list\)/i.test(message)
  ));
  assert.ok(result.messages.some((message) =>
    /Cari film, serial, aktor, trending, dan rekomendasi \(\.tmdb Oppenheimer, \.tmdb movie 872585, \.tmdb trending, \.tmdb bioskop\)/i.test(message)
  ));
  assert.ok(result.messages.some((message) =>
    /Jadwal sholat, pengingat otomatis grup.*\(\.autosholat on Kudus, \.islam, \.sholat Kudus, \.quran 2:255/i.test(message)
  ));
  assert.ok(result.messages.some((message) =>
    /Cek libur nasional dan cuti bersama.*\(\.libur, \.libur 2026, \.libur desember, \.libur 2026-12-25, \.libur cari idul fitri\)/i.test(message)
  ));
  assert.ok(result.messages.some((message) =>
    /Cek gempa terbaru dan peta guncangan.*\(\.gempa, \.gempa dirasakan, \.cuaca Kudus, \.nowcast\)/i.test(message)
  ));
  assert.ok(result.messages.some((message) =>
    /Cari kode pos berdasarkan kode atau nama wilayah.*\(\.kodepos 10110, \.kodepos Kalirejo, Kudus, \.kodepos provinsi\)/i.test(message)
  ));
  assert.ok(result.messages.some((message) =>
    /Cek daftar dan riwayat upah minimum provinsi.*\(\.ump Jawa Tengah, \.ump semua, \.ump riwayat DKI Jakarta, \.umk Kota Bandung\)/i.test(message)
  ));
  assert.ok(result.messages.every((message) =>
    !/\.ff\b|\.freefire\b|\.cekff\b/i.test(message)
  ));
});

test('unknown menu mode is rejected', () => {
  assert.equal(buildMenuMessages('invalid', '.', []), null);
});
