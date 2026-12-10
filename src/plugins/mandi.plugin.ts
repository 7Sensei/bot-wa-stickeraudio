import type { CommandPlugin } from './plugin.types.js';

const replies = [
  '🚿 Ivan kalau mandi: mulai cari sabun, berakhir konser tunggal bareng shower.',
  '🛁 Menurut ramalan, busa di kamar mandi Ivan berpeluang 100%.',
  'Ivan mandi sebentar—sampo sudah menunggu giliran tampil.',
  '🚿 Kalau Ivan mandi, sponsnya otomatis naik jabatan jadi asisten pribadi.',
  'Kabar dari kamar mandi: Ivan sedang rapat penting dengan sabun.',
  '🧼 Ivan masuk kamar mandi, sabunnya langsung bilang, “Akhirnya kita bertemu!”',
  '🚿 Misi mandi Ivan: basahi badan, pakai sabun, jangan lupa keluar sebelum jadi penghuni tetap.',
  'Shower-nya Ivan hafal playlist sampai sabunnya ikut bisa nyanyi.',
  '🛁 Ivan mandi pakai mode hemat air—yang boros cuma waktu memilih lagu.',
  'Update: Ivan dan handuk sudah sepakat, setelah mandi jangan lupa dikeringkan.',
];

const plugin: CommandPlugin = {
  name: 'mandi-jokes',
  commands: ['mandi'],
  handle(context) {
    if (!context.isGroup) {
      return { isMenu: true, menuText: 'Command .mandi hanya bisa digunakan di grup.' };
    }

    return {
      isMenu: true,
      menuText: replies[Math.floor(Math.random() * replies.length)]!,
    };
  },
};

export default plugin;
