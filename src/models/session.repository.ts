import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { config } from '../config/index.js';
import { logger } from '../utils/logger.js';

export const SESSION_ID_REGEX = /^[a-z0-9_-]{1,32}$/;

export interface SessionMeta {
  id: string;
  name: string;
  phone: string;
  createdAt: number;
  lastConnectedAt?: number;
  loggedOut?: boolean;
}

/**
 * Memastikan ID sesi valid dan path-nya aman berada di dalam AUTH_DIR (cegah path traversal)
 */
export function validateSessionId(id: string): void {
  if (!SESSION_ID_REGEX.test(id)) {
    throw new Error(
      `ID sesi tidak valid ("${id}"). Gunakan huruf kecil, angka, "-" atau "_" (1–32 karakter).`
    );
  }
}

export function resolveSessionDir(id: string): string {
  validateSessionId(id);
  const root = path.resolve(config.authDir);
  const resolved = path.resolve(root, id);
  if (!resolved.startsWith(root + path.sep)) {
    throw new Error(`Path sesi tidak valid di luar AUTH_DIR: "${id}"`);
  }
  return resolved;
}

export async function ensureAuthRoot(): Promise<void> {
  if (!fsSync.existsSync(config.authDir)) {
    await fs.mkdir(config.authDir, { recursive: true });
  }
}

export function hasCredentials(id: string): boolean {
  const dir = resolveSessionDir(id);
  return fsSync.existsSync(path.join(dir, 'creds.json'));
}

export async function readSessionMeta(id: string): Promise<SessionMeta | null> {
  const dir = resolveSessionDir(id);
  const metaPath = path.join(dir, 'meta.json');
  if (!fsSync.existsSync(metaPath)) {
    return null;
  }
  const raw = await fs.readFile(metaPath, 'utf-8');
  return JSON.parse(raw) as SessionMeta;
}

export async function writeSessionMeta(meta: SessionMeta): Promise<void> {
  const dir = resolveSessionDir(meta.id);
  await fs.mkdir(dir, { recursive: true });
  const metaPath = path.join(dir, 'meta.json');
  await fs.writeFile(metaPath, JSON.stringify(meta, null, 2), 'utf-8');
}

export async function createSessionFolder(
  id: string,
  name: string,
  phone: string
): Promise<SessionMeta> {
  await ensureAuthRoot();
  const dir = resolveSessionDir(id);
  if (fsSync.existsSync(dir)) {
    throw new Error(`Sesi dengan nama "${id}" sudah ada.`);
  }
  await fs.mkdir(dir, { recursive: true });
  const meta: SessionMeta = {
    id,
    name,
    phone,
    createdAt: Date.now(),
  };
  await writeSessionMeta(meta);
  return meta;
}

export async function deleteSessionFolder(id: string): Promise<void> {
  const dir = resolveSessionDir(id);
  if (fsSync.existsSync(dir)) {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

/**
 * Daftar semua sesi tersimpan di dalam AUTH_DIR
 */
export async function listSessions(): Promise<SessionMeta[]> {
  await ensureAuthRoot();
  const entries = await fs.readdir(config.authDir, { withFileTypes: true });
  const sessions: SessionMeta[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (!SESSION_ID_REGEX.test(entry.name)) continue;

    try {
      const meta = await readSessionMeta(entry.name);
      if (meta) {
        sessions.push(meta);
      } else if (hasCredentials(entry.name)) {
        const fallback: SessionMeta = {
          id: entry.name,
          name: entry.name,
          phone: '',
          createdAt: Date.now(),
        };
        await writeSessionMeta(fallback);
        sessions.push(fallback);
      }
    } catch (err) {
      logger.warn({ err, session: entry.name }, 'Gagal membaca metadata sesi, dilewati');
    }
  }

  return sessions.sort((a, b) => a.createdAt - b.createdAt);
}

/**
 * Migrasi sesi lama (single-session) dari root AUTH_DIR ke AUTH_DIR/default/.
 * Idempoten dan tidak boleh gagal diam-diam.
 */
export async function migrateLegacyRootSession(): Promise<boolean> {
  await ensureAuthRoot();
  const root = path.resolve(config.authDir);
  const legacyCredsPath = path.join(root, 'creds.json');

  if (!fsSync.existsSync(legacyCredsPath)) {
    return false;
  }

  const defaultDir = resolveSessionDir('default');
  const defaultCredsPath = path.join(defaultDir, 'creds.json');

  if (fsSync.existsSync(defaultCredsPath)) {
    throw new Error(
      `Migrasi gagal: ditemukan creds.json di root "${root}" sekaligus di "${defaultDir}". Harap periksa folder auth/ secara manual.`
    );
  }

  await fs.mkdir(defaultDir, { recursive: true });

  const entries = await fs.readdir(root, { withFileTypes: true });
  for (const entry of entries) {
    // Hanya pindahkan file kredensial di root; jangan sentuh sub-folder sesi lain
    if (!entry.isFile()) continue;
    const src = path.join(root, entry.name);
    const dest = path.join(defaultDir, entry.name);
    await fs.rename(src, dest);
  }

  const now = Date.now();
  const meta: SessionMeta = {
    id: 'default',
    name: 'default',
    phone: config.botPhoneNumber || '',
    createdAt: now,
    lastConnectedAt: now,
  };
  await writeSessionMeta(meta);

  logger.info(
    { session: 'default', authDir: defaultDir },
    'Migrasi sesi lama dari root auth/ ke auth/default/ berhasil dilakukan'
  );
  return true;
}
