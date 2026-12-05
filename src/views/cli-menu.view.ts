import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { config } from '../config/index.js';
import { SESSION_ID_REGEX } from '../models/session.repository.js';
import { sessionStore, type SessionStateItem, type SessionStatus } from '../stores/session.store.js';
import { sessionManagerVM } from '../viewmodels/session-manager.vm.js';
import { renderBanner } from './banner.js';

/**
 * Menyamarkan sebagian digit nomor telepon agar aman ditampilkan di terminal
 */
function maskPhone(phone: string): string {
  if (!phone) return '-';
  if (phone.length <= 6) return `${phone.slice(0, 2)}****`;
  return `${phone.slice(0, 4)}${'*'.repeat(Math.max(3, phone.length - 8))}${phone.slice(-4)}`;
}

function formatTime(ts?: number): string {
  if (!ts) return 'belum pernah';
  return new Date(ts).toLocaleString('id-ID');
}

function formatStatusLabel(status: SessionStatus): string {
  switch (status) {
    case 'connected':
      return 'aktif (terhubung)';
    case 'connecting':
      return 'menyambung...';
    case 'pairing':
      return 'menunggu pairing';
    case 'logged-out':
      return 'keluar (logged-out)';
    case 'error':
      return 'error';
    default:
      return 'tidak aktif';
  }
}

export class CliMenuView {
  private rl: readline.Interface | null = null;
  private isRunning = false;
  private unsubLogger: (() => void) | null = null;

  constructor(private readonly onShutdown: () => Promise<void>) {}

  /**
   * Menutup readline interface dengan aman saat shutdown
   */
  close(): void {
    this.isRunning = false;
    if (this.unsubLogger) {
      this.unsubLogger();
      this.unsubLogger = null;
    }
    if (this.rl) {
      this.rl.close();
      this.rl = null;
    }
  }

  /**
   * Memulai loop menu interaktif berbasis angka (ramah Termux)
   */
  async start(): Promise<void> {
    this.rl = readline.createInterface({ input, output });
    this.isRunning = true;

    // Pantau perubahan status sesi untuk memberi notifikasi jika ada sesi yang logged-out
    this.unsubLogger = sessionStore.subscribe((state, prevState) => {
      for (const [id, item] of Object.entries(state.sessions)) {
        const prev = prevState.sessions[id];
        if (prev && prev.status !== 'logged-out' && item.status === 'logged-out') {
          console.log(
            `\n⚠️  Sesi "${item.name}" telah keluar (logged-out). Hapus dan tautkan ulang jika ingin memakai nomor ini lagi.`
          );
        }
      }
    });

    while (this.isRunning && this.rl) {
      console.log(renderBanner());
      this.printActiveSummary();
      console.log('=== MENU UTAMA BOT WHATSAPP ===');
      console.log('  1. Hubungkan perangkat WhatsApp baru');
      console.log('  2. Sesi tersimpan');
      console.log('  3. Keluar');

      let choice = '';
      try {
        choice = (await this.rl.question('\nPilih menu (1-3): ')).trim();
      } catch {
        break;
      }

      if (!this.isRunning) break;

      if (choice === '1') {
        await this.handleCreateAndPair();
      } else if (choice === '2') {
        await this.handleSavedSessions();
      } else if (choice === '3') {
        await this.onShutdown();
        break;
      } else {
        console.log('⚠️  Pilihan tidak valid. Masukkan angka 1, 2, atau 3.');
      }
    }
  }

  private printActiveSummary(): void {
    const all = Object.values(sessionStore.getState().sessions);
    const active = all.filter(
      (s) => s.status === 'connected' || s.status === 'connecting' || s.status === 'pairing'
    );

    console.log('\n------------------------------------------------------');
    if (active.length === 0) {
      console.log('📡 Sesi aktif saat ini: (belum ada sesi berjalan)');
    } else {
      console.log(`📡 Sesi aktif (${active.length}):`);
      for (const s of active) {
        console.log(`   • ${s.name} (${maskPhone(s.phone)}) — ${formatStatusLabel(s.status)}`);
      }
    }
    console.log('------------------------------------------------------');
  }

  private async handleCreateAndPair(): Promise<void> {
    if (!this.rl) return;

    console.log('\n--- Hubungkan Perangkat WhatsApp Baru (ketik "b" untuk batal) ---');

    let name = '';
    while (true) {
      const rawName = (
        await this.rl.question('Nama sesi (huruf kecil, angka, "-" atau "_", 1-32 kar): ')
      ).trim();

      if (rawName.toLowerCase() === 'b') {
        console.log('Dibatalkan.');
        return;
      }
      if (!SESSION_ID_REGEX.test(rawName)) {
        console.log('⚠️  Format nama tidak valid. Gunakan huruf kecil, angka, "-" atau "_".');
        continue;
      }
      if (sessionStore.getState().sessions[rawName]) {
        console.log(`⚠️  Nama sesi "${rawName}" sudah ada. Gunakan nama lain.`);
        continue;
      }
      name = rawName;
      break;
    }

    const defaultPhone = config.botPhoneNumber;
    const promptText = defaultPhone
      ? `Nomor WhatsApp (kode negara tanpa "+", Enter = ${maskPhone(defaultPhone)}): `
      : 'Nomor WhatsApp (kode negara tanpa "+", contoh 6281234567890): ';

    let phone = '';
    while (true) {
      const rawPhone = (await this.rl.question(promptText)).trim();
      if (rawPhone.toLowerCase() === 'b') {
        console.log('Dibatalkan.');
        return;
      }
      const digits = (rawPhone === '' && defaultPhone ? defaultPhone : rawPhone).replace(/[^0-9]/g, '');
      if (digits.length < 8) {
        console.log('⚠️  Nomor tidak valid. Masukkan digit nomor lengkap dengan kode negara.');
        continue;
      }
      phone = digits;
      break;
    }

    console.log(`\n⏳ Menyiapkan sesi "${name}" dan meminta kode pairing...`);
    console.log('(Ketik "b" lalu Enter kapan saja untuk membatalkan)\n');

    try {
      await sessionManagerVM.createAndPair(name, phone);
    } catch (err) {
      console.log(`❌ Gagal memulai sesi: ${(err as Error).message}`);
      return;
    }

    const outcome = await this.waitForPairingOutcome(name, config.pairingTimeoutSec * 1000);
    if (outcome === 'connected') {
      console.log(`\n✅ Sesi "${name}" berhasil terhubung dan berjalan di latar belakang!\n`);
    } else {
      const reason =
        outcome === 'cancelled'
          ? 'Dibatalkan oleh pengguna.'
          : outcome === 'timeout'
            ? `Melewati batas waktu (${config.pairingTimeoutSec} detik).`
            : 'Koneksi gagal atau ditolak.';
      console.log(`\n❌ Pairing sesi "${name}" gagal: ${reason} Membersihkan folder sesi...`);
      await sessionManagerVM.cancelPairingAndCleanup(name);
    }
  }

  private async waitForPairingOutcome(
    sessionId: string,
    timeoutMs: number
  ): Promise<'connected' | 'cancelled' | 'timeout' | 'error'> {
    return new Promise((resolve) => {
      let settled = false;
      let printedCode = '';
      const ac = new AbortController();

      const finish = (result: 'connected' | 'cancelled' | 'timeout' | 'error') => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        unsub();
        ac.abort();
        resolve(result);
      };

      const timer = setTimeout(() => finish('timeout'), timeoutMs);

      const handleState = (item?: SessionStateItem) => {
        if (!item) return;
        if (item.status === 'pairing' && item.pairingCode && item.pairingCode !== printedCode) {
          printedCode = item.pairingCode;
          console.log('\n======================================================');
          console.log(`🔑 KODE PAIRING (${item.name}):`);
          console.log(`\n       >>>  ${item.pairingCode}  <<<\n`);
          console.log('Langkah di WhatsApp:');
          console.log('1. Pengaturan > Perangkat Tertaut > Tautkan Perangkat');
          console.log('2. Ketuk "Tautkan dengan nomor telepon saja"');
          console.log('3. Masukkan kode di atas (ketik "b" + Enter untuk batal)');
          console.log('======================================================\n');
        } else if (item.status === 'connected') {
          finish('connected');
        } else if (item.status === 'error' || item.status === 'logged-out') {
          finish('error');
        }
      };

      const unsub = sessionStore.subscribe((state) => {
        handleState(state.sessions[sessionId]);
      });

      // Cek kondisi awal
      handleState(sessionStore.getState().sessions[sessionId]);

      // Dengarkan input "b" dari pengguna secara non-blocking
      const listenCancel = async () => {
        while (!settled && this.rl) {
          try {
            const ans = await this.rl.question('', { signal: ac.signal });
            if (ans.trim().toLowerCase() === 'b') {
              finish('cancelled');
              return;
            }
          } catch {
            return;
          }
        }
      };
      void listenCancel();
    });
  }

  private async handleSavedSessions(): Promise<void> {
    if (!this.rl) return;

    while (this.isRunning && this.rl) {
      const items = Object.values(sessionStore.getState().sessions);
      console.log('\n--- Daftar Sesi Tersimpan ---');
      if (items.length === 0) {
        console.log('  (Belum ada sesi tersimpan)');
        return;
      }

      const dupPhones = sessionManagerVM.findDuplicatePhones();
      if (dupPhones.length > 0) {
        console.log(
          `⚠️  Peringatan: Ada beberapa sesi memakai nomor yang sama (${dupPhones.map(maskPhone).join(', ')}). Menjalankan keduanya bersamaan akan saling memutus koneksi!`
        );
      }

      items.forEach((s, idx) => {
        console.log(
          `  ${idx + 1}. ${s.name} | ${maskPhone(s.phone)} | Terakhir: ${formatTime(s.lastConnectedAt)} | Status: ${formatStatusLabel(s.status)}`
        );
      });
      console.log(
        `\nKetik nomor (1-${items.length}) untuk login, "x<nomor>" untuk hentikan, "h<nomor>" untuk hapus, atau "b" untuk kembali.`
      );

      const ans = (await this.rl.question('Pilihan: ')).trim().toLowerCase();
      if (ans === 'b') {
        return;
      }

      // Hentikan sesi aktif tanpa menghapus data: x<nomor>
      if (ans.startsWith('x')) {
        const idx = Number(ans.slice(1)) - 1;
        const target = items[idx];
        if (!target) {
          console.log('⚠️  Nomor sesi tidak ditemukan.');
          continue;
        }
        if (!sessionManagerVM.isActive(target.id)) {
          console.log(`ℹ️  Sesi "${target.name}" sedang tidak aktif.`);
          continue;
        }
        const confirm = (
          await this.rl.question(`Yakin hentikan sesi "${target.name}"? (y/N): `)
        )
          .trim()
          .toLowerCase();
        if (confirm === 'y') {
          await sessionManagerVM.stop(target.id);
          console.log(`⏹️  Sesi "${target.name}" dihentikan (data sesi tetap tersimpan).`);
        } else {
          console.log('Penghentian dibatalkan.');
        }
        continue;
      }

      // Hapus sesi: h<nomor>
      if (ans.startsWith('h')) {
        const idx = Number(ans.slice(1)) - 1;
        const target = items[idx];
        if (!target) {
          console.log('⚠️  Nomor sesi tidak ditemukan.');
          continue;
        }
        const confirm = (
          await this.rl.question(`Yakin hapus sesi "${target.name}" secara permanen? (y/N): `)
        )
          .trim()
          .toLowerCase();
        if (confirm === 'y') {
          await sessionManagerVM.remove(target.id);
          console.log(`🗑️  Sesi "${target.name}" berhasil dihapus.`);
        } else {
          console.log('Penghapusan dibatalkan.');
        }
        continue;
      }

      // Login sesi tersimpan
      const idx = Number(ans) - 1;
      const target = items[idx];
      if (!target) {
        console.log('⚠️  Pilihan tidak valid.');
        continue;
      }
      if (sessionManagerVM.isActive(target.id)) {
        console.log(`ℹ️  Sesi "${target.name}" sudah aktif berjalan.`);
        continue;
      }
      if (target.status === 'logged-out') {
        console.log(
          `⚠️  Sesi "${target.name}" berstatus keluar (logged-out). Hapus dengan "h${idx + 1}" lalu tautkan ulang di menu 1.`
        );
        continue;
      }

      console.log(`⏳ Menjalankan sesi "${target.name}"...`);
      try {
        await sessionManagerVM.start(target.id);
        console.log(`✅ Sesi "${target.name}" dimulai di latar belakang.`);
      } catch (err) {
        console.log(`❌ Gagal menjalankan sesi "${target.name}": ${(err as Error).message}`);
      }
      return;
    }
  }
}
