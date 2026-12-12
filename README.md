# Bot WhatsApp Stiker & Audio (Termux ARM)

Bot WhatsApp otomatis untuk pembuatan stiker (gambar, video, GIF, dan stiker bersuara) serta konversi audio (video ke MP3, audio ke Voice Note WhatsApp). Didesain khusus menggunakan pola arsitektur **MVVM** (Model-View-ViewModel) dan state management **Zustand Vanilla**, dioptimalkan agar berjalan stabil di HP Android melalui **Termux** dengan RAM dan CPU terbatas.

---

## ⚡ Fitur Utama

- 🎨 **Stiker Gambar & Animasi (`.s` / `.stiker`)**:
  - Konversi gambar (JPG, PNG, WebP) menjadi stiker WebP 512x512 dengan padding transparan proporsional.
  - Konversi video / GIF / WebM / dokumen WebP animasi menjadi stiker animasi WebP (maksimal 10 detik, menggunakan ladder resolusi adaptif agar ukuran selalu `< 1MB` sesuai standar WhatsApp).
  - Mendukung balas stiker yang ada untuk mengganti metadata Pack & Author.
  - Kustomisasi metadata stiker (Pack Name & Author) langsung lewat perintah, contoh: `.s Kucing Lucu | By Sensei`.
  - Membaca metadata pack dan pembuat dari stiker melalui `.exif` (balas stiker; diproses lokal).
- 👥 **Pengelolaan Grup**:
  - Atur izin kirim pesan dan edit info grup, kelola anggota/admin, tautan undangan, info grup, dan hapus pesan yang dibalas.
  - Perintah perubahan grup memerlukan pengirim sebagai admin dan bot sebagai admin. `.join` hanya dapat dipakai owner dari chat pribadi.
- 🐙 **Profil GitHub (`.ghstalk`)**:
  - Menampilkan informasi profil publik melalui GitHub REST API resmi.
- 🧩 **Plugin Modular & Hot-Reload**:
  - Command tambahan dapat dibuat sebagai plugin di `src/plugins/`; perubahan plugin dimuat ulang tanpa restart.
- 🛡️ **Pengiriman Lebih Terkendali**:
  - Bot mensimulasikan status mengetik untuk balasan teks, membatasi laju pesan keluar, dan memberi jeda acak saat reconnect.
  - Ini mengurangi lonjakan trafik, tetapi tidak menjamin akun bebas dari pembatasan atau banned WhatsApp.
- ⚡ **Fast-Path Pesan Masuk**:
  - Pesan diproses lewat antrean terbatas dengan urutan per chat tetap terjaga, agar satu grup ramai tidak menahan chat lain.
- 🔊 **Stiker Bersuara / Sound Sticker (`.som` / `.ss`)**:
  - Mengubah video / GIF / dokumen WebM yang memiliki audio menjadi stiker animasi WhatsApp yang dapat mengeluarkan suara saat diketuk.
  - Menggunakan kompresi adaptif agar ukuran WebP stiker tetap di bawah **500 KB** dan audio Ogg Opus di bawah **256 KB**.
  - Mendukung kustomisasi pack & author: `.som PackName | AuthorName`.
  - **Mekanisme Fallback Otomatis**: Jika video tidak memiliki stream suara, audionya senyap, atau pengiriman stiker bersuara gagal, bot secara otomatis mengirimkannya sebagai stiker animasi biasa disertai pemberitahuan ramah.
- 🎵 **Ekstraksi MP3 (`.audio`)**:
  - Ekstrak suara dari video menjadi file audio MP3 berkualitas jernih.
- 🎙️ **Voice Note WhatsApp (`.vn`)**:
  - Ubah file audio atau video menjadi format Voice Note PTT asli WhatsApp (Ogg Opus mono 48kHz).
- 📋 **Menu Bantuan (`.menu`)**:
  - Menampilkan ringkasan seluruh perintah dan batasan media bot.
- 🚦 **Single-Concurrency Queue (Antrean Ramah Termux)**:
  - Proses konversi media `ffmpeg` dijalankan secara antrean 1 per 1 agar HP Android tidak kehabisan RAM (mencegah Android OOM killer).
- 🧹 **Manajemen File Sementara Otomatis**:
  - Semua file sementara di folder `temp/` langsung dihapus setelah konversi selesai.
- 🔑 **Login Kode Pairing**:
  - Tidak perlu scan QR code dari HP lain; cukup gunakan 8 digit kode pairing langsung dari aplikasi WhatsApp.

---

## ⚠️ Peringatan Penting Mengenai Fitur Stiker Bersuara

> [!WARNING]
> **Format Eksperimental & Hasil Rekayasa Balik (Reverse Engineering)**:
> Struktur stiker bersuara dibentuk dengan menyematkan pesan audio ke dalam pembungkus `FutureProofMessage` (field 134) yang tidak didukung secara resmi di SDK Baileys standar.
> - Format ini dapat sewaktu-waktu berhenti bekerja apabila WhatsApp memperbarui protokol atau aplikasi klien resminya.
> - Penggunaan fitur tidak resmi ini membawa risiko peninjauan atau pembatasan nomor oleh pihak WhatsApp. Gunakan secara bijak dan wajar pada nomor pribadi/uji coba.

---

## 📱 Panduan Pemasangan Cepat di Termux (Android)

Gunakan Node.js **20.19.0 atau lebih baru**.

Cara termudah memasang dan menjalankan bot di Termux adalah menggunakan skrip otomatis `setup-termux.sh`:

### 1. Unduh Proyek dari GitHub & Jalankan Skrip Setup
Buka aplikasi **Termux** di HP Anda, lalu jalankan perintah berikut:

```bash
# Clone repository proyek
git clone <URL_REPO_GITHUB_ANDA> bot-wa-stickeraudio

# Masuk ke folder proyek
cd bot-wa-stickeraudio

# Jalankan skrip setup otomatis
bash setup-termux.sh
```

Skrip `setup-termux.sh` akan otomatis melakukan:
1. `pkg update && pkg upgrade -y`
2. `pkg install nodejs-lts git ffmpeg libwebp python make clang pkg-config -y`
3. `npm install`
4. Membangun dan memverifikasi binding native `sqlite3` untuk Android/Termux
5. Menyiapkan file `.env` dari `.env.example`

### 2. Atur Nomor WhatsApp Bot
Buka dan edit file `.env`:

```bash
nano .env
```
Ubah nilai `BOT_PHONE_NUMBER` dengan nomor WhatsApp bot Anda (diawali kode negara tanpa `+` atau spasi, contoh: `6281234567890`).
Isi `BOT_OWNER_JIDS` dengan JID owner yang dipisahkan koma (contoh: `6281234567890@s.whatsapp.net`). Pengaturan persisten disimpan otomatis ke file SQLite lokal; tidak perlu menyiapkan server database.

Simpan perubahan di nano:
- Tekan `Ctrl + O`, lalu `Enter`
- Tekan `Ctrl + X` untuk keluar

### 3. Jalankan Bot
```bash
npm start
```

### 4. Tautkan Perangkat (Pairing Code & Menu Multi-Sesi)
Saat `npm start` dijalankan, bot akan menampilkan **menu interaktif bernomor**:
1. **Hubungkan perangkat WhatsApp baru**: Masukkan nama sesi (huruf kecil/angka/`-`/`_`) dan nomor WhatsApp bot untuk mendapatkan kode pairing 8 digit.
2. **Sesi tersimpan**: Jalankan ulang sesi (`<nomor>`), hentikan sesi aktif tanpa menghapus data (`x<nomor>`), atau hapus sesi secara permanen (`h<nomor>`).
3. **Keluar**: Hentikan semua sesi dengan rapi.

### Penyimpanan SQLite

Ban, daftar moderator, mode bot, dan status welcome per grup disimpan di `data/settings.db` menggunakan Sequelize ORM dengan SQLite. Database tetap lokal—tidak perlu Docker, MongoDB, atau server terpisah.

Saat upgrade, tabel dan kolom yang sudah ada dipertahankan sehingga file SQLite dari versi sebelumnya dapat digunakan. Tetap hentikan bot dan buat salinan `data/settings.db` sebelum upgrade. Path dapat diubah dengan `SETTINGS_DB_PATH` di `.env`; file database dikecualikan dari Git.

SQLite memakai driver native `sqlite3`. Skrip setup Termux juga memasang Python, Make, Clang, dan pkg-config untuk membangun driver jika paket prebuilt tidak tersedia.

Jika muncul error `Could not locate the bindings file`, kemungkinan addon native belum dibangun untuk Node.js/arsitektur perangkat ini. Jangan salin folder `node_modules` dari PC atau platform lain. Dari folder proyek di Termux jalankan:

```bash
pkg install python make clang pkg-config -y
npm install-scripts ls
npm install-scripts approve sqlite3
npm rebuild sqlite3
node -e "require('sqlite3'); console.log('sqlite3 siap')"
```

Pada npm 11+, skrip instalasi dependency diblokir secara default. Persetujuan `sqlite3` diperlukan agar proses build native dapat berjalan; tidak perlu menyetujui semua paket yang terdaftar.

Jika perintah rebuild gagal, kirim seluruh output mulai dari baris `gyp ERR!` agar penyebab build dapat diketahui.

## 🧩 Plugin dan Hot-Reload

Tambahkan command baru sebagai file `src/plugins/nama.plugin.ts` yang mengekspor plugin default:

```ts
import type { CommandPlugin } from './plugin.types.js';

const plugin: CommandPlugin = {
  name: 'hello',
  commands: ['hello'],
  handle: async (context) => ({
    isMenu: true,
    menuText: `Halo, ${context.senderId}!`,
  }),
};

export default plugin;
```

Plugin dimuat saat startup. Perubahan atau penambahan file plugin TypeScript akan dipantau dan diterapkan otomatis (sekitar 150 ms debounce); hapus file untuk melepas command-nya. Command inti tetap memiliki prioritas atas plugin. Plugin menjalankan kode lokal dengan hak penuh proses bot, jadi hanya tambahkan plugin dari sumber tepercaya.

## 🛡️ Pacing dan Pemrosesan Pesan

Pengiriman keluar diserialisasi dengan jeda minimum, dan balasan teks menampilkan status composing sebelum dikirim. Sesi yang dimulai bersamaan dijadwalkan bertahap, sementara reconnect diberi jitter. Pesan masuk diproses dengan concurrency terbatas dan tetap berurutan per chat; antrean memiliki batas agar penggunaan memori tidak tumbuh tanpa kendali. Teknik ini bukan jaminan anti-ban—patuhi kebijakan WhatsApp dan hindari pengiriman massal.

---

## 👥 Multi-Sesi WhatsApp

Bot mendukung menjalankan **lebih dari satu nomor/akun WhatsApp secara bersamaan** dalam satu proses Termux, sambil tetap memakai antrean konversi tunggal (`1` proses `ffmpeg` pada satu waktu) agar RAM aman.

### Struktur Folder Sesi
Setiap sesi disimpan terpisah di dalam folder `auth/<id>/`:
- `auth/<id>/creds.json` dan kunci sesi Baileys
- `auth/<id>/meta.json` (metadata: `id`, `name`, `phone`, `createdAt`, `lastConnectedAt`)

### Migrasi Otomatis dari Versi Single-Session
Jika sebelumnya Anda sudah memiliki file `creds.json` langsung di root `auth/`, saat bot pertama kali dijalankan file kredensial tersebut otomatis dipindahkan ke `auth/default/` beserta `meta.json` tanpa perlu pairing ulang.

### Mode Non-Interaktif (Untuk PM2 / Skrip Otomatis)
Untuk menjalankan bot di latar belakang tanpa menu interaktif:
```bash
# Jalankan satu sesi tertentu (misal: default)
npm start -- --session default

# Jalankan semua sesi tersimpan
npm start -- --all
# atau:
npm run start:all
```
Jika stdin bukan TTY (misalnya dijalankan lewat `pm2` atau `nohup`) tanpa flag, bot otomatis berperilaku seperti `--all`.

> [!WARNING]
> **Penggunaan RAM & Risiko Akun Multi-Sesi**:
> - Setiap sesi aktif menambah pemakaian RAM dan koneksi jaringan di HP/Termux.
> - Jangan menjalankan dua sesi dengan nomor telepon yang sama secara bersamaan karena WhatsApp akan saling memutus koneksinya.
> - Menggunakan beberapa akun WhatsApp sekaligus lewat library tidak resmi tetap memiliki risiko pembatasan atau pemblokiran oleh WhatsApp. Gunakan secara wajar.

---

## 🔋 Tips Menjaga Bot Tetap Aktif di Termux (Background Mode)

Sistem Android secara agresif mematikan aplikasi di latar belakang untuk menghemat baterai. Ikuti langkah-langkah berikut agar bot tidak sering mati:

### 1. Aktifkan Termux Wake Lock
Mencegah CPU HP masuk ke mode tidur (*deep sleep*) saat layar mati:
```bash
termux-wake-lock
```

### 2. Matikan Optimasi Baterai untuk Termux
- Buka **Pengaturan HP** > **Aplikasi** > **Termux**.
- Pilih **Baterai** > Ubah ke **Tidak Dibatasi (Unrestricted)**.
- Izinkan juga izin *Autostart* / *Mulai Otomatis* jika HP Anda menggunakan antarmuka kustom (MIUI, HyperOS, ColorOS, Realme UI, dll).

### 3. Jalankan Menggunakan PM2 (Rekomendasi)
Agar bot otomatis hidup kembali jika terjadi crash:

```bash
# Pasang pm2 secara global
npm install -g pm2

# Jalankan bot di latar belakang
pm2 start "npm start" --name bot-wa

# Melihat log bot
pm2 logs bot-wa

# Memeriksa status bot
pm2 status

# Menghentikan bot
pm2 stop bot-wa
```

Atau Anda juga dapat menggunakan `tmux`:
```bash
pkg install tmux -y
tmux new -s bot
npm start
# Tekan Ctrl+B lalu D untuk detach dari tmux
```

---

## 📖 Daftar Perintah WhatsApp

| Perintah | Deskripsi | Contoh Penggunaan |
|---|---|---|
| `.s` / `.stiker` | Mengubah gambar/video/GIF/WebM/WebP menjadi stiker biasa (bisa tambah waktu mulai, misal `.s 0:05`) | Kirim media/dokumen dengan caption `.s` atau balas dengan `.s` |
| `.scrop` | Sama seperti `.s`, namun crop penuh 1:1 tanpa ruang kosong | Balas media dengan `.scrop` |
| `.toimg` | Mengubah stiker statis kembali menjadi gambar PNG | Balas stiker dengan `.toimg` |
| `.exif` | Membaca nama pack, pembuat, dan emoji metadata stiker | Balas stiker dengan `.exif` |
| `.s Pack \| Author` | Stiker dengan nama pack & pembuat kustom | `.s Stiker Lucu \| Mas Sensei` |
| `.som` / `.ss` | Mengubah video/GIF/dokumen WebM menjadi **stiker bersuara** | Balas video/WebM dengan `.som` atau `.ss` |
| `.som Pack \| Author` | Stiker bersuara dengan pack & author kustom | `.som Lucu Banget \| Mas Sensei` |
| `.audio` / `.potong` | Mengekstrak audio MP3 (mendukung potong `<mulai> <durasi>` & efek) | `.potong 0:10 15` atau balas video dengan `.audio` |
| `.vn` | Mengubah audio/video menjadi Voice Note (efek: `bass`, `chipmunk`, `lambat`, `robot`) | Balas pesan audio dengan `.vn` atau `.vn bass` |
| `.status` / `.ping` | Menampilkan uptime, RAM, status antrean FFmpeg, dan sesi aktif | Ketik `.status` atau `.ping` |
| `.menu` / `.menu all` / `.menu alldetail` | Menampilkan fitur, semua command, atau semua command beserta ringkasan (detail dikirim dalam beberapa pesan) | Ketik `.menu alldetail` di obrolan |
| `.id` | Menampilkan ID chat ini (untuk ALLOWED_CHATS) | Ketik `.id` di obrolan |
| `.ivan` | Mengirim pertanyaan trivia acak; jawab langsung di chat (reply = tandai orang itu, batas waktu 180 dtk, maks 3 salah/orang). Saat waktu habis, bot memberi tahu pertanyaan sudah ditutup | Ketik `.ivan` lalu balas langsung di chat |
| `.mandi` | Mengirim satu pesan lucu acak soal mandi; balas pesan atau sebut seseorang untuk menandainya | Ketik `.mandi`, balas pesan dengan `.mandi`, atau `.mandi @pengguna` |
| `.cekgila` / `.gila` | Menghitung persentase kegilaan diri sendiri atau orang lain; bisa dengan tag, reply, atau nama | `.cekgila @tag`, balas pesan dengan `.gila`, atau `.cekgila Budi` |
| `.mancing` / `.pancing` / `.fishing` | Mini-game memancing: kumpulkan ikan, koin dan XP; upgrade joran, lihat tas serta leaderboard | `.mancing`, `.mancing tas`, `.mancing upgrade`, `.topmancing` |
| `.amongus` / `.au` / `.impostor` | Mini-game deduksi sosial grup dengan peran rahasia, petunjuk, DM pribadi, dan voting | `.amongus`, ketik `ikut`, `.amongus mulai`, `.amongus vote`, `.vote 2` |
| `.kurs` / `.valas` | Melihat kurs referensi pasar; nominal opsional menampilkan simulasi konversi ke Rupiah | `.kurs`, `.kurs SGD`, atau `.kurs USD 100` |
| `.crypto` / `.koin` / `.coin` | Melihat harga aset kripto atau mengonversi jumlah antar aset kripto dan fiat | `.crypto`, `.crypto ETH`, atau `.crypto 1 btc eth` |
| `.steam` | Mencari game, melihat detail AppID dan pemain aktif, atau daftar diskon Steam Indonesia | `.steam Dota 2`, `.steam 730`, atau `.steam diskon` |
| `.tcg` / `.card` / `.kartu` | Mencari kartu TCG, melihat set, detail produk, atau riwayat harga TCGplayer | `.tcg one-piece luffy`, `.tcg detail 253325`, `.tcg sets pokemon`, atau `.tcg list` |
| `.tmdb` / `.film` / `.movie` / `.series` | Mencari film, serial, aktor, trending, bioskop, dan rekomendasi; detail mengirim poster | `.tmdb Oppenheimer`, `.tmdb movie 872585`, `.tmdb trending`, atau `.tmdb bioskop` |
| `.islam` / `.sholat` / `.quran` / `.hadis` / `.arbain` / `.husna` / `.hijriah` / `.kiblat` | Fitur ibadah: jadwal sholat, pengingat otomatis grup, Al-Quran dan tafsir, hadis, Asmaul Husna, kalender Hijriah, dan arah kiblat | `.autosholat on Kudus wib`, `.sholat Kudus`, `.quran 2:255`, `.hadis cari sabar`, `.arbain 1`, `.husna 1`, `.hijriah`, `.kiblat Kudus` |
| `.libur` / `.harilibur` / `.tanggalmerah` / `.cuti` | Cek libur nasional, cuti bersama, status tanggal, kalender bulanan, dan hari peringatan nasional | `.libur`, `.libur 2026`, `.libur desember`, `.libur 2026-12-25`, `.libur cari idul fitri` |
| `.bmkg` / `.gempa` / `.cuaca` / `.nowcast` | Informasi gempa bumi, prakiraan cuaca 3 hari, dan peringatan dini cuaca BMKG | `.gempa`, `.gempa dirasakan`, `.cuaca Kudus`, atau `.nowcast` |
| `.kodepos` / `.pos` / `.postal` / `.cekkodepos` | Cari kode pos dari kode atau nama wilayah, dan lihat daftar provinsi/kabupaten | `.kodepos 10110`, `.kodepos Kalirejo, Kudus`, `.kodepos provinsi` |
| `.ump` / `.umk` / `.umr` / `.upah` | Cek UMP seluruh provinsi, nominal dan riwayat kenaikan, serta UMK kabupaten/kota | `.ump Jawa Tengah`, `.ump semua`, `.ump riwayat DKI Jakarta`, `.umk Kota Bandung` |
| `.tebak [level]` | Main tebak gambar berlevel (`list` untuk daftar level, jawab langsung di chat). Saat waktu habis, bot memberi tahu tebak gambar sudah ditutup | `.tebak`, `.tebak 2`, `.tebak list` |
| `.petunjuk` | Meminta petunjuk huruf (maks 2 kali) untuk soal `.tebak` yang sedang aktif | Ketik `.petunjuk` di obrolan |
| `.jawab` | Menyerah dan melihat jawaban `.ivan` atau `.tebak` yang aktif (ada konfirmasi `y` / `n` / `t`, berlaku 30 detik) | Ketik `.jawab` lalu balas `y` atau `n` |
| `.ttt` / `.tictactoe` | Memulai atau bergabung ke game Tic-Tac-Toe (balas angka 1-9 untuk bermain) | `.ttt` |
| `.hangman` | Memulai game Hangman dan menebak satu huruf langsung di chat | `.hangman` |
| `.bomb` / `.bom` | Memulai game bom 3x3; pilih kotak 1-9 tanpa menyentuh bom | `.bomb` |
| `.trivia` / `.answer` | Memulai trivia lokal atau menjawab dengan `.answer <jawaban>` | `.trivia` |
| `.ban` / `.unban` | Ban atau buka ban pengguna (owner/mod; tag atau balas pengguna) | `.ban @pengguna` |
| `.mod add` / `.mod remove` | Menambah atau menghapus moderator bot (khusus owner) | `.mod add @pengguna` |
| `.mode public/private/self` | Mengatur akses command: semua pengguna, owner/mod, atau owner saja | `.mode private` |
| `.welcome on/off` | Mengaktifkan atau menonaktifkan pesan welcome/goodbye grup (admin grup atau owner/mod) | `.welcome on` |
| `.gc-info` | Menampilkan subjek, jumlah anggota/admin, tanggal dibuat, dan deskripsi grup | `.gc-info` |
| `.gc-link` / `.gc-reset` | Menampilkan tautan undangan atau mencabut tautan lama dan membuat yang baru | `.gc-link` |
| `.gc-close` / `.gc-open` | Membatasi atau membuka pengiriman pesan untuk anggota grup | `.gc-close` |
| `.gc-lock` / `.gc-unlock` | Membatasi atau membuka perubahan info grup | `.gc-lock` |
| `.gc-add` / `.gc-kick` | Menambahkan atau mengeluarkan anggota (tag, reply, atau nomor) | `.gc-add @pengguna` |
| `.gc-promote` / `.gc-demote` | Mengangkat atau mencabut admin anggota (tag, reply, atau nomor) | `.gc-promote @pengguna` |
| `.gc-desc` / `.gc-rename` | Mengubah deskripsi atau nama grup | `.gc-desc Deskripsi baru` |
| `.del` | Menghapus pesan yang dibalas; pengirim dan bot harus admin | Balas pesan dengan `.del` |
| `.join <tautan>` | Membuat bot bergabung ke grup melalui tautan undangan (khusus owner, lewat chat pribadi) | `.join https://chat.whatsapp.com/...` |
| `.ghstalk <username>` | Menampilkan data profil publik GitHub | `.ghstalk octocat` |
| `.anime <judul>` / `.mal <judul>` | Mencari anime melalui MyAnimeList API v2 dan menampilkan metadata serta tautan MAL | `.anime Frieren` |
| `.animeinfo <ID>` / `.mangainfo <ID>` | Menampilkan detail anime atau manga berdasarkan ID MAL | `.animeinfo 5114` |
| `.topanime [tipe]` | Melihat ranking anime MAL (`all`, `airing`, `upcoming`, `tv`, `movie`, dan lainnya) | `.topanime airing` |
| `.seasonal [musim] [tahun]` | Melihat anime musim tertentu; tanpa argumen memakai musim saat ini | `.seasonal summer 2026` |
| `.manga <judul>` | Mencari manga melalui MyAnimeList API v2 | `.manga Berserk` |
| `.topmanga [tipe]` | Melihat ranking manga, novel, manhwa, dan kategori lain dari MAL | `.topmanga manhwa` |

Ban, daftar moderator, mode bot, dan status welcome per grup disimpan di SQLite dan bertahan setelah restart. Path database default adalah `data/settings.db`; atur `SETTINGS_DB_PATH` dan `BOT_OWNER_JIDS` di `.env` bila perlu. Mode default adalah `public`; chatbot AI tidak termasuk dalam fitur yang diambil.

Perintah MAL menggunakan API v2 untuk pencarian anime/manga, ranking, dan daftar anime musiman. Respons menampilkan maksimal lima hasil beserta metadata dan tautan resmi. Buat API client di [halaman konfigurasi MAL](https://myanimelist.net/apiconfig), lalu isi `MAL_CLIENT_ID` di `.env`. Endpoint katalog publik menggunakan header `X-MAL-CLIENT-ID`; OAuth pengguna tidak diperlukan.

Perintah `.kurs` dan `.valas` menggunakan ExchangeRate-API Open Access tanpa API key. Data kurs publik memiliki cache lokal 30 menit, dan balasan mencantumkan waktu pembaruan serta atribusi sumber.

Perintah `.crypto`, `.koin`, dan `.coin` menggunakan CoinPaprika Public API tanpa API key untuk harga kripto serta konversi antar aset kripto dan IDR/USD.

Perintah `.steam` menggunakan endpoint publik Steam Store dan Steam Web API tanpa API key untuk mencari game, melihat detail AppID dan jumlah pemain aktif, serta memeriksa diskon di Steam Store Indonesia.

Perintah `.tcg`, `.card`, dan `.kartu` menggunakan API TCG untuk pencarian kartu, katalog game/set, detail produk, varian cetak, dan riwayat harga. Daftar API key gratis di [apitcg.com/register](https://apitcg.com/register), lalu isi `APITCG_API_KEY` di `.env`. Hasil disimpan dalam cache lokal selama enam jam.

Perintah `.tmdb`, `.film`, `.movie`, dan `.series` menggunakan TMDB API v3 untuk mencari film, serial, serta tokoh; melihat detail, rekomendasi, jadwal tayang, dan poster resolusi ringan. Buat API key gratis di [pengaturan API TMDB](https://www.themoviedb.org/settings/api), lalu isi `TMDB_API_KEY` di `.env`. Key v3 dan Read Access Token JWT didukung; hasil API disimpan dalam cache lokal selama tiga jam. Nilai keuangan film ditampilkan dalam USD dan estimasi IDR bila layanan kurs tersedia.

Fitur `.islam` dan shortcut-nya memakai [MyQuran API v3](https://api.myquran.com/v3/doc) tanpa API key. Modul yang tersedia meliputi jadwal sholat kabupaten/kota, Quran beserta tafsir/audio, hadis ensiklopedia dan Arbain Nawawi, Asmaul Husna, kalender Hijriah, serta arah kiblat. Data statis disimpan 24 jam dan data dinamis tiga jam; endpoint acak tidak di-cache.

Pengingat jadwal sholat otomatis dikonfigurasi per grup oleh admin grup atau owner: `.autosholat on <kota> [wib|wita|wit] [imsak]`, `.autosholat status`, `.autosholat test`, dan `.autosholat off` (alias `.autoadzan`). Owner dapat memakai `.autosholat list` di chat pribadi untuk melihat grup aktif. Pengingat memeriksa jadwal tiap 30 detik sesuai zona waktu grup; konfigurasi serta status pengiriman tersimpan lokal di `data/autosholat.json` dan tidak ikut di-commit.

Perintah `.libur`, `.harilibur`, `.tanggalmerah`, dan `.cuti` menggunakan API publik tanpa API key untuk melihat kalender libur nasional/cuti bersama Indonesia. Gunakan `.libur` untuk daftar terdekat, `.libur 2026` atau `.libur desember` untuk kalender, `.libur 2026-12-25` untuk memeriksa tanggal, `.libur cari idul fitri` untuk mencari perayaan, dan `.libur peringatan` untuk hari nasional non-libur. Respons bersumber dari SKB 3 Menteri (API Libur Indonesia); hasil disimpan dalam cache lokal selama 24 jam.

Perintah `.bmkg`, `.gempa`, `.cuaca`, dan `.nowcast` menggunakan Data Terbuka BMKG tanpa API key. Bot menampilkan gempa terbaru beserta peta guncangan, daftar gempa M 5.0+/dirasakan, prakiraan cuaca tiga hari berdasarkan nama wilayah atau kode `adm4`, dan peringatan dini cuaca aktif yang dapat difilter berdasarkan provinsi. Data wilayah disimpan selama 24 jam, prakiraan/peringatan selama 30 menit, dan data gempa selama 5 menit.

Perintah `.kodepos`, `.pos`, `.postal`, dan `.cekkodepos` menggunakan API Kode Pos Indonesia tanpa API key untuk mencari kode pos berdasarkan kode maupun nama desa/kecamatan/kabupaten, termasuk pencarian bertingkat dengan koma. Daftar provinsi dan kabupaten/kota juga tersedia; hasil disimpan dalam cache lokal selama 24 jam dan akan memakai API cadangan jika layanan utama bermasalah.

Perintah `.ump`, `.umk`, `.umr`, dan `.upah` menggunakan [Refnusa API](https://refnusa.dev) tanpa API key untuk melihat UMP terbaru atau tahun tertentu, daftar nasional, riwayat kenaikan provinsi, serta UMK kabupaten/kota. Jika UMK belum tersedia di dataset, bot menampilkan UMP provinsi induknya. Data wilayah dan upah disimpan dalam cache lokal selama 24 jam.

Fitur Ryzumi yang bergantung pada endpoint `api.ryzumi.net` tidak disertakan karena endpoint yang diperiksa menolak permintaan (`403`). Tema grup protokol khusus juga dilewati karena belum dapat diverifikasi. Aset visual dari repo sumber tidak digunakan.

---

## 🖼️ Tebak Gambar Berlevel (`.tebak` & `.petunjuk`)

Fitur `.tebak` memuat soal dari file terenkripsi (vault AES-256-GCM) di memori dan mengunduh gambar dari URL statis (misalnya GitHub Pages) dengan cache disk otomatis (`cache/tebak/`).

### 1. Variabel `.env` yang Dibutuhkan
```env
TEBAK_VAULT_FILE=data/pkg.dat
TEBAK_VAULT_PASSWORD=<isi_password_acak_anda>
TEBAK_IMAGE_URL_TEMPLATE=https://<akun>.github.io/<repo>/level/{level}/{file}.webp
TEBAK_IMAGE_CACHE_MB=50
TEBAK_ANSWER_WINDOW_SEC=120
```
- `{level}` otomatis diganti nomor level, dan `{file}` diganti nama file soal **tanpa ekstensi**.
- Template wajib diawali `https://` dan memuat `{file}`.

### 2. Format JSON Soal
Simpan file JSON asli di folder `secrets/` (yang sudah di-ignore Git). Format yang didukung:
```json
[
  {
    "level": 1,
    "file": "1",
    "jawaban": "Contoh Satu",
    "kategori": "Benda",
    "accept": ["contoh satu", "contoh 1"]
  },
  {
    "level": 2,
    "file": "2",
    "jawaban": "Contoh Dua",
    "kategori": "Kata",
    "accept": ["contoh dua"]
  }
]
```

### 3. Mengelola Vault (`npm run vault`)
```bash
# Enkripsi secrets/tebak.json menjadi data/pkg.dat (password diminta secara tersembunyi)
npm run vault -- encrypt secrets/tebak.json

# Cek password dan jumlah soal valid di vault
npm run vault -- check data/pkg.dat

# Dekripsi vault kembali ke secrets/tebak.json
npm run vault -- decrypt data/pkg.dat
```
> [!WARNING]
> **Keamanan Vault**: Selalu gunakan password acak minimal 12 karakter (disarankan **20+ karakter**) dan pastikan file JSON mentah di `secrets/` **tidak pernah di-commit** ke Git.

---

## 🔒 Membatasi Akses Bot (ALLOWED_CHATS)

Variabel `ALLOWED_CHATS` di `.env` membatasi bot hanya merespons chat/grup tertentu. Isi dengan JID chat dipisah koma — kosongkan untuk mengizinkan semua chat. Gunakan perintah `.id` di WhatsApp untuk mendapatkan ID chat yang ingin ditambahkan. Perintah `.id` selalu bisa digunakan dari mana saja meskipun chat tersebut belum ada di daftar.

---

## 🛠️ Pemecahan Masalah

### "Unrecognized option vsync"
Versi ffmpeg terbaru menolak opsi `-vsync`. Bug ini **sudah diperbaiki** di versi bot ini — opsi tersebut telah dihapus dari semua perintah konversi stiker.

### Memeriksa Encoder FFmpeg di Termux
Pastikan encoder yang dibutuhkan tersedia:
```bash
ffmpeg -encoders | grep -E 'libwebp|libopus|libmp3lame'
```
Jika kosong atau ada yang kurang, install ulang FFmpeg:
```bash
pkg install ffmpeg libwebp -y
```
Bot juga akan memeriksa encoder ini secara otomatis saat startup dan menampilkan pesan error yang jelas jika ada yang kurang.

### TypeScript dan `npm run typecheck`
TypeScript 7.x menggunakan binary native yang tidak tersedia untuk Android ARM64 (Termux). Proyek ini sudah menggunakan TypeScript 5.x yang kompatibel dengan Termux. Jalankan `npm run typecheck` di PC/laptop atau di Termux dengan TypeScript 5.x.

### Bot Tidak Merespons Perintah
1. Pastikan nomor di `.env` benar (format: `628xxx`, tanpa `+` atau spasi).
2. Periksa apakah ada pesan error encoder di log startup.
3. Cek log dengan `npm start` atau `pm2 logs bot-wa`.

---

## 🛠️ Skrip Pengembangan

- `npm run dev`: Menjalankan bot dengan fitur auto-reload (`tsx watch`).
- `npm start`: Menjalankan bot dalam mode produksi (menu interaktif multi-sesi).
- `npm run start:all`: Langsung menjalankan semua sesi tersimpan tanpa menu interaktif (`--all`).
- `npm run typecheck`: Memverifikasi seluruh tipe TypeScript tanpa kompilasi file (`tsc --noEmit`).

---

## 📄 Lisensi & Kredit

- Kode bot WhatsApp ini dirilis di bawah lisensi **MIT**.
- Fitur stiker bersuara (Sound Sticker wrapper, sidecar encoder, dan struktur protobuf) diadaptasi dari proyek sumber terbuka [coelhobugado/whatsapp-figurinhas-com-som](https://github.com/coelhobugado/whatsapp-figurinhas-com-som) yang dirilis di bawah lisensi MIT.
- Konsep command game (Tic-Tac-Toe, Hangman, Bomb, dan Trivia) diadaptasi secara implementasi ulang dari [CodeWithTayyab96/Optimus-Bot](https://github.com/CodeWithTayyab96/Optimus-Bot), yang dirilis di bawah lisensi ISC.
- Konsep persistensi konfigurasi bot terinspirasi dari [FantoX/Atlas-MD](https://github.com/FantoX/Atlas-MD) yang dirilis di bawah lisensi MIT.
- Konsep fitur grup, metadata stiker, dan profil publik diadaptasi secara implementasi ulang dari [ShirokamiRyzen/Ryzumi-WABot-V2](https://github.com/ShirokamiRyzen/Ryzumi-WABot-V2), yang dirilis di bawah lisensi MIT; artwork dan aset visual repo tersebut tidak disertakan.
