#!/bin/bash
set -e

echo "=================================================="
echo "🚀 Memulai Setup Bot WhatsApp Stiker & Audio di Termux"
echo "=================================================="

# 1. Update paket Termux
echo "📦 Memperbarui repository Termux..."
pkg update && pkg upgrade -y

# 2. Install dependensi sistem yang dibutuhkan
echo "📦 Menginstal Node.js LTS, Git, FFmpeg, LibWebP, dan alat build SQLite..."
pkg install nodejs-lts git ffmpeg libwebp python make clang pkg-config -y

# 3. Install dependensi proyek Node.js
echo "📦 Menginstal dependensi Node.js..."
npm install

# SQLite memakai addon native; bangun khusus untuk perangkat Termux ini.
echo "🔧 Membangun driver SQLite untuk Android/Termux..."
NPM_MAJOR="$(npm --version | cut -d. -f1)"
if [ "$NPM_MAJOR" -ge 11 ]; then
  npm install-scripts approve sqlite3
fi
npm rebuild sqlite3
node -e "require('sqlite3'); console.log('✅ Binding native sqlite3 siap.')"

# 4. Salin .env.example jika .env belum ada
if [ ! -f .env ]; then
  echo "⚙️ Menyalin .env.example ke .env..."
  cp .env.example .env
  echo "✅ File .env berhasil dibuat."
else
  echo "ℹ️ File .env sudah ada, melewati penyalinan."
fi

# 5. Cetak petunjuk langkah berikutnya
echo ""
echo "=================================================="
echo "🎉 SETUP TERMUX SELESAI!"
echo "=================================================="
echo "Langkah selanjutnya:"
echo "1. Buka dan edit file .env:"
echo "   nano .env"
echo "2. Masukkan nomor WhatsApp bot pada BOT_PHONE_NUMBER (contoh: 6281234567890)"
echo "   Simpan dengan: Ctrl+O, Enter, lalu Ctrl+X"
echo "3. Jalankan bot dengan perintah:"
echo "   npm start"
echo "=================================================="
