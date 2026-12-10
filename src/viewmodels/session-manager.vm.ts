import {
  SESSION_ID_REGEX,
  createSessionFolder,
  deleteSessionFolder,
  listSessions,
  migrateLegacyRootSession,
  readSessionMeta,
  writeSessionMeta,
} from '../models/session.repository.js';
import {
  createWhatsAppConnection,
  type WhatsAppConnectionHandle,
} from '../models/whatsapp-connection.js';
import {
  sessionStore,
  type SessionStateItem,
  type SessionStatus,
} from '../stores/session.store.js';
import { logger } from '../utils/logger.js';

export class SessionManagerViewModel {
  private connections = new Map<string, WhatsAppConnectionHandle>();

  /**
   * Inisialisasi sesi: migrasi sesi lama jika ada, lalu muat semua sesi tersimpan ke store
   */
  async init(): Promise<void> {
    await migrateLegacyRootSession();
    const metas = await listSessions();
    const items: SessionStateItem[] = metas.map((meta) => ({
      id: meta.id,
      name: meta.name,
      phone: meta.phone,
      status: meta.loggedOut ? 'logged-out' : 'idle',
      lastConnectedAt: meta.lastConnectedAt,
    }));
    sessionStore.getState().setAllSessions(items);
  }

  /**
   * Memeriksa apakah sesi sedang aktif berjalan (connecting / pairing / connected)
   */
  isActive(id: string): boolean {
    const item = sessionStore.getState().sessions[id];
    if (!item || !this.connections.has(id)) return false;
    return (
      item.status === 'connecting' ||
      item.status === 'pairing' ||
      item.status === 'connected'
    );
  }

  /**
   * Memulai koneksi sesi tersimpan (tanpa pairing code)
   */
  async start(id: string): Promise<void> {
    const item = sessionStore.getState().sessions[id];
    if (!item) {
      throw new Error(`Sesi "${id}" tidak ditemukan.`);
    }
    if (this.isActive(id)) {
      throw new Error(`Sesi "${id}" sudah aktif berjalan.`);
    }

    // Jika ada handle lama yang tersisa, hentikan dulu
    const oldHandle = this.connections.get(id);
    if (oldHandle) {
      await oldHandle.stop();
      this.connections.delete(id);
    }

    await this.launchConnection(id, item.phone, false);
  }

  /**
   * Membuat folder sesi baru dan memulai alur pairing code
   */
  async createAndPair(name: string, phone: string): Promise<string> {
    if (!SESSION_ID_REGEX.test(name)) {
      throw new Error(
        'Nama sesi hanya boleh huruf kecil, angka, "-" atau "_" (1–32 karakter).'
      );
    }
    if (sessionStore.getState().sessions[name]) {
      throw new Error(`Nama sesi "${name}" sudah digunakan.`);
    }

    const meta = await createSessionFolder(name, name, phone);
    sessionStore.getState().upsertSession({
      id: meta.id,
      name: meta.name,
      phone: meta.phone,
      status: 'connecting',
    });

    await this.launchConnection(meta.id, phone, true);
    return meta.id;
  }

  /**
   * Menghentikan sesi yang sedang berjalan
   */
  async stop(id: string): Promise<void> {
    const handle = this.connections.get(id);
    if (handle) {
      this.connections.delete(id);
      await handle.stop();
    }
  }

  /**
   * Membatalkan pairing yang belum pernah terhubung dan menghapus foldernya
   */
  async cancelPairingAndCleanup(id: string): Promise<void> {
    await this.stop(id);
    await deleteSessionFolder(id);
    sessionStore.getState().removeSession(id);
  }

  /**
   * Menghapus sesi tersimpan secara permanen (hentikan socket dulu lalu hapus folder)
   */
  async remove(id: string): Promise<void> {
    await this.stop(id);
    await deleteSessionFolder(id);
    sessionStore.getState().removeSession(id);
  }

  /**
   * Menghentikan seluruh sesi aktif secara rapi
   */
  async stopAll(): Promise<void> {
    const ids = Array.from(this.connections.keys());
    await Promise.allSettled(ids.map((id) => this.stop(id)));
  }

  /**
   * Menjalankan semua sesi tersimpan yang tidak berstatus logged-out
   */
  async startAllSaved(): Promise<void> {
    const items = Object.values(sessionStore.getState().sessions)
      .filter((session) => session.status !== 'logged-out' && !this.isActive(session.id));
    await Promise.allSettled(
      items.map(async (session, index) => {
        if (index > 0) {
          await new Promise<void>((resolve) => setTimeout(resolve, index * 1000));
        }
        try {
          await this.start(session.id);
        } catch (err) {
          logger.error({ err, session: session.id }, 'Gagal menjalankan sesi tersimpan');
        }
      })
    );
  }

  /**
   * Mencari nomor telepon yang dipakai oleh lebih dari satu sesi tersimpan
   */
  findDuplicatePhones(): string[] {
    const counts = new Map<string, number>();
    for (const s of Object.values(sessionStore.getState().sessions)) {
      if (!s.phone) continue;
      counts.set(s.phone, (counts.get(s.phone) || 0) + 1);
    }
    return Array.from(counts.entries())
      .filter(([, count]) => count > 1)
      .map(([phone]) => phone);
  }

  private async launchConnection(
    id: string,
    phone: string,
    requestPairing: boolean
  ): Promise<void> {
    const handle = createWhatsAppConnection({
      sessionId: id,
      phone,
      requestPairing,
      onStatusChange: (status: SessionStatus, extra) => {
        sessionStore.getState().updateStatus(id, status, extra);
        this.syncMetaStatus(id, status, extra?.lastConnectedAt).catch((err) => {
          logger.warn({ err, session: id }, 'Gagal memperbarui meta.json sesi');
        });
      },
    });

    this.connections.set(id, handle);
    await handle.start();
  }

  private async syncMetaStatus(
    id: string,
    status: SessionStatus,
    lastConnectedAt?: number
  ): Promise<void> {
    if (status !== 'connected' && status !== 'logged-out') return;
    const meta = await readSessionMeta(id);
    if (!meta) return;

    if (status === 'connected') {
      meta.lastConnectedAt = lastConnectedAt ?? Date.now();
      meta.loggedOut = false;
    } else if (status === 'logged-out') {
      meta.loggedOut = true;
    }
    await writeSessionMeta(meta);
  }
}

export const sessionManagerVM = new SessionManagerViewModel();
