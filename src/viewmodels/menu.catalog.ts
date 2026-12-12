interface MenuCommandEntry {
  commands: readonly string[];
  summary: string;
  plugin?: boolean;
}

interface MenuGroup {
  title: string;
  entries: readonly MenuCommandEntry[];
}

const MENU_GROUPS: readonly MenuGroup[] = [
  {
    title: 'Stiker dan media',
    entries: [
      { commands: ['s', 'stiker', 'sticker'], summary: 'Ubah gambar atau video menjadi stiker.' },
      { commands: ['scrop', 'stikercrop'], summary: 'Buat stiker dengan crop penuh.' },
      { commands: ['toimg', 'img'], summary: 'Ubah stiker statis menjadi gambar.' },
      { commands: ['exif'], summary: 'Tampilkan pack dan pembuat stiker.', plugin: true },
      { commands: ['som', 'ss', 'soundsticker'], summary: 'Ubah video menjadi stiker bersuara.' },
    ],
  },
  {
    title: 'Audio',
    entries: [
      { commands: ['audio', 'mp3', 'potong', 'trim'], summary: 'Ekstrak atau potong audio.' },
      { commands: ['vn', 'voicenote', 'ptt'], summary: 'Ubah audio atau video menjadi voice note.' },
    ],
  },
  {
    title: 'Game dan trivia',
    entries: [
      { commands: ['ivan', 'trivia'], summary: 'Mulai sesi trivia.' },
      { commands: ['jawab'], summary: 'Menyerah pada sesi trivia atau tebak gambar.' },
      { commands: ['answer', 'jawaban'], summary: 'Kirim jawaban trivia.' },
      { commands: ['tebak'], summary: 'Mulai tebak gambar atau pilih level.' },
      { commands: ['petunjuk'], summary: 'Minta petunjuk tebak gambar.' },
      { commands: ['ttt', 'tictactoe'], summary: 'Main Tic-Tac-Toe.' },
      { commands: ['hangman'], summary: 'Mulai permainan Hangman.' },
      { commands: ['guess', 'tebak-huruf'], summary: 'Tebak huruf dalam Hangman.' },
      { commands: ['bomb', 'bom'], summary: 'Main permainan bom.' },
    ],
  },
  {
    title: 'Islami & Ibadah (MyQuran)',
    entries: [
      {
        commands: [
          'islam', 'muslim', 'islami', 'sholat', 'jadwalsholat', 'imsak',
          'quran', 'alquran', 'ayat', 'surat', 'surah', 'hadis', 'hadits',
          'arbain', 'husna', 'asmaulhusna', 'hijriah', 'kalender', 'hijri',
          'kiblat', 'qibla', 'autosholat', 'autoadzan',
        ],
        summary: 'Jadwal sholat, pengingat otomatis grup, Al-Quran dan tafsir, hadis, Arbain, Asmaul Husna, kalender Hijriah, serta arah kiblat (.autosholat on Kudus, .islam, .sholat Kudus, .quran 2:255, .hadis cari sabar, .arbain 1, .husna 1, .hijriah, .kiblat Kudus).',
        plugin: true,
      },
    ],
  },
  {
    title: 'Hari Libur & Kalender (.libur)',
    entries: [
      {
        commands: ['libur', 'harilibur', 'tanggalmerah', 'cuti'],
        summary: 'Cek libur nasional dan cuti bersama, kalender bulanan, hitung tanggal, pencarian, serta hari peringatan (.libur, .libur 2026, .libur desember, .libur 2026-12-25, .libur cari idul fitri).',
        plugin: true,
      },
    ],
  },
  {
    title: 'Cuaca & Gempa (BMKG)',
    entries: [
      {
        commands: ['bmkg', 'gempa', 'infogempa', 'cuaca', 'prakiraancuaca', 'nowcast', 'peringatancuaca'],
        summary: 'Cek gempa terbaru dan peta guncangan, gempa M 5.0+ atau dirasakan, prakiraan cuaca 3 hari, serta peringatan dini (.gempa, .gempa dirasakan, .cuaca Kudus, .nowcast).',
        plugin: true,
      },
    ],
  },
  {
    title: 'Layanan Publik & Wilayah',
    entries: [
      {
        commands: ['kodepos', 'pos', 'postal', 'cekkodepos'],
        summary: 'Cari kode pos berdasarkan kode atau nama wilayah, serta lihat daftar provinsi dan kabupaten/kota (.kodepos 10110, .kodepos Kalirejo, Kudus, .kodepos provinsi).',
        plugin: true,
      },
      {
        commands: ['ump', 'umk', 'umr', 'upah'],
        summary: 'Cek daftar dan riwayat upah minimum provinsi serta UMK kabupaten/kota (.ump Jawa Tengah, .ump semua, .ump riwayat DKI Jakarta, .umk Kota Bandung).',
        plugin: true,
      },
    ],
  },
  {
    title: 'Hiburan & Fun',
    entries: [
      {
        commands: ['mandi'],
        summary: 'Kirim pesan lucu soal mandi (balas atau sebut seseorang untuk menandai).',
        plugin: true,
      },
      {
        commands: ['cekgila', 'gila'],
        summary: 'Cek persentase kegilaan diri sendiri atau orang lain lewat tag, reply, atau nama (.cekgila @tag, .cekgila (reply pesan), .cekgila Budi).',
        plugin: true,
      },
      {
        commands: ['mancing', 'pancing', 'fishing', 'topmancing', 'tasikan'],
        summary: 'Main Mancing Mania: tangkap ikan, kumpulkan koin, upgrade joran, lihat tas dan papan peringkat (.mancing, .mancing tas, .mancing upgrade, .topmancing).',
        plugin: true,
      },
      {
        commands: ['amongus', 'au', 'impostor', 'vote', 'tuduh'],
        summary: 'Main Among Us grup dengan peran rahasia, petunjuk, dan voting tersangka (.amongus, ikut, .amongus mulai, .amongus vote, .vote 2).',
        plugin: true,
      },
    ],
  },
  {
    title: 'Utilitas bot',
    entries: [
      { commands: ['menu', 'help', 'bantuan'], summary: 'Tampilkan daftar fitur dan command.' },
      { commands: ['id'], summary: 'Tampilkan ID chat.' },
      { commands: ['status', 'ping'], summary: 'Tampilkan status bot.' },
    ],
  },
  {
    title: 'Moderasi dan pengaturan',
    entries: [
      { commands: ['ban', 'unban'], summary: 'Blokir atau pulihkan akses pengguna.' },
      { commands: ['mod'], summary: 'Tambah atau hapus moderator bot.' },
      { commands: ['mode'], summary: 'Atur mode penggunaan bot.' },
      { commands: ['welcome'], summary: 'Atur pesan masuk dan keluar grup.' },
    ],
  },
  {
    title: 'Manajemen grup',
    entries: [
      { commands: ['close', 'gc-close', 'groupclose'], summary: 'Tutup grup untuk anggota.', plugin: true },
      { commands: ['open', 'gc-open', 'groupopen'], summary: 'Buka grup untuk anggota.', plugin: true },
      { commands: ['lock', 'gc-lock'], summary: 'Kunci pengaturan grup.', plugin: true },
      { commands: ['unlock', 'gc-unlock'], summary: 'Buka kunci pengaturan grup.', plugin: true },
      { commands: ['groupinfo', 'gc-info'], summary: 'Tampilkan informasi grup.', plugin: true },
      { commands: ['getlink', 'gc-link', 'grouplink'], summary: 'Tampilkan tautan undangan grup.', plugin: true },
      { commands: ['resetlink', 'gc-reset'], summary: 'Buat ulang tautan undangan grup.', plugin: true },
      { commands: ['setdesc', 'gc-desc'], summary: 'Ubah deskripsi grup.', plugin: true },
      { commands: ['setname', 'gc-rename'], summary: 'Ubah nama grup.', plugin: true },
      { commands: ['add', 'gc-add'], summary: 'Tambahkan anggota ke grup.', plugin: true },
      { commands: ['kick', 'gc-kick', 'tendang'], summary: 'Keluarkan anggota dari grup.', plugin: true },
      { commands: ['promote', 'gc-promote'], summary: 'Jadikan anggota sebagai admin.', plugin: true },
      { commands: ['demote', 'gc-demote'], summary: 'Turunkan admin menjadi anggota.', plugin: true },
      { commands: ['delete', 'del'], summary: 'Hapus pesan yang dibalas.', plugin: true },
      { commands: ['join'], summary: 'Gabungkan bot ke grup dari tautan.', plugin: true },
    ],
  },
  {
    title: 'Nilai tukar',
    entries: [
      {
        commands: ['kurs', 'valas'],
        summary: 'Cek kurs referensi pasar dan simulasi konversi Rupiah (.kurs USD 100).',
        plugin: true,
      },
    ],
  },
  {
    title: 'Kripto',
    entries: [
      {
        commands: ['crypto', 'koin', 'coin'],
        summary: 'Cek harga kripto atau konversi aset (.crypto, .crypto ETH, .crypto 1 btc eth).',
        plugin: true,
      },
    ],
  },
  {
    title: 'Steam',
    entries: [
      {
        commands: ['steam'],
        summary: 'Cari game, cek detail AppID, atau lihat diskon Steam Indonesia (.steam Dota 2, .steam 730, .steam diskon).',
        plugin: true,
      },
    ],
  },
  {
    title: 'Trading Card Game (TCG)',
    entries: [
      {
        commands: ['tcg', 'card', 'kartu'],
        summary: 'Cari kartu, cek detail dan riwayat harga, daftar set atau TCG (.tcg one-piece luffy, .tcg detail 253325, .tcg sets pokemon, .tcg list).',
        plugin: true,
      },
    ],
  },
  {
    title: 'Film & Serial (TMDB)',
    entries: [
      {
        commands: ['tmdb', 'film', 'movie', 'series'],
        summary: 'Cari film, serial, aktor, trending, dan rekomendasi (.tmdb Oppenheimer, .tmdb movie 872585, .tmdb trending, .tmdb bioskop).',
        plugin: true,
      },
    ],
  },
  {
    title: 'GitHub',
    entries: [
      {
        commands: ['ghstalk', 'stalkgithub', 'githubstalk', 'cekgh'],
        summary: 'Tampilkan profil publik GitHub.',
        plugin: true,
      },
    ],
  },
  {
    title: 'MyAnimeList',
    entries: [
      { commands: ['anime', 'mal'], summary: 'Cari anime.', plugin: true },
      { commands: ['animeinfo', 'animedetail'], summary: 'Tampilkan detail anime berdasarkan ID.', plugin: true },
      { commands: ['topanime'], summary: 'Tampilkan ranking anime.', plugin: true },
      { commands: ['seasonal'], summary: 'Tampilkan anime berdasarkan musim dan tahun.', plugin: true },
      { commands: ['manga'], summary: 'Cari manga.', plugin: true },
      { commands: ['mangainfo', 'mangadetail'], summary: 'Tampilkan detail manga berdasarkan ID.', plugin: true },
      { commands: ['topmanga'], summary: 'Tampilkan ranking manga.', plugin: true },
    ],
  },
];

const HIDDEN_MENU_COMMANDS = new Set(['ff', 'freefire', 'cekff']);

export type MenuContent = { messages: string[] } | null;

function getActiveGroups(pluginCommands: readonly string[]): MenuGroup[] {
  const activePlugins = new Set(pluginCommands.map((command) => command.toLowerCase()));
  const knownPluginCommands = new Set<string>();
  const groups = MENU_GROUPS.map((group) => ({
    title: group.title,
    entries: group.entries
      .map((entry) => {
        if (!entry.plugin) return entry;
        const commands = entry.commands.filter((command) => activePlugins.has(command));
        for (const command of commands) knownPluginCommands.add(command);
        return { ...entry, commands };
      })
      .filter((entry) => entry.commands.length > 0),
  })).filter((group) => group.entries.length > 0);

  const extraCommands = [...activePlugins]
    .filter((command) => !knownPluginCommands.has(command) && !HIDDEN_MENU_COMMANDS.has(command))
    .sort();
  if (extraCommands.length > 0) {
    groups.push({
      title: 'Plugin tambahan',
      entries: extraCommands.map((command) => ({
        commands: [command],
        summary: 'Command dari plugin tambahan.',
      })),
    });
  }
  return groups;
}

function formatCommands(commands: readonly string[], prefix: string): string {
  return commands.map((command) => `\`${prefix}${command}\``).join(' / ');
}

function splitLines(lines: readonly string[], maxLength = 3000): string[] {
  const chunks: string[] = [];
  let currentLines: string[] = [];
  let currentLength = 0;

  for (const line of lines) {
    const lineLength = line.length + (currentLines.length > 0 ? 1 : 0);
    if (currentLines.length > 0 && currentLength + lineLength > maxLength) {
      chunks.push(currentLines.join('\n'));
      currentLines = [];
      currentLength = 0;
    }
    currentLines.push(line);
    currentLength += line.length + (currentLines.length > 1 ? 1 : 0);
  }
  if (currentLines.length > 0) chunks.push(currentLines.join('\n'));

  if (chunks.length === 1 && lines.length > 1) {
    const midpoint = Math.ceil(lines.length / 2);
    chunks.splice(0, 1, lines.slice(0, midpoint).join('\n'), lines.slice(midpoint).join('\n'));
  }
  return chunks.filter(Boolean);
}

export function buildMenuMessages(
  mode: string | undefined,
  prefix: string,
  pluginCommands: readonly string[]
): MenuContent {
  const groups = getActiveGroups(pluginCommands);

  if (mode === undefined) {
    return {
      messages: [
        [
          '🤖 *Fitur bot*',
          ...groups.map((group) => `• ${group.title}`),
        ].join('\n'),
      ],
    };
  }

  if (mode === 'all') {
    return {
      messages: [
        [
          '📋 *Semua command bot*',
          ...groups.map((group) =>
            `\n*${group.title}*\n` +
            group.entries.map((entry) => `• ${formatCommands(entry.commands, prefix)}`).join('\n')
          ),
        ].join('\n'),
      ],
    };
  }

  if (mode !== 'alldetail') return null;

  const detailLines = groups.flatMap((group) => [
    `*${group.title}*`,
    ...group.entries.map(
      (entry) => `• ${formatCommands(entry.commands, prefix)} — ${entry.summary}`
    ),
    '',
  ]);
  const chunks = splitLines(detailLines);
  return {
    messages: chunks.map(
      (chunk, index) =>
        `📖 *Semua command dan ringkasan (${index + 1}/${chunks.length})*\n\n${chunk}`
    ),
  };
}
