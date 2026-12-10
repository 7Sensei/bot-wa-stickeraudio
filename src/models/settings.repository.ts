import fs from 'node:fs';
import path from 'node:path';
import initSqlJs, { type Database as SqlJsDatabase } from 'sql.js';

export type BotMode = 'public' | 'private' | 'self';

export interface SettingsRepository {
  isBanned(jid: string): Promise<boolean>;
  setBanned(jid: string, banned: boolean): Promise<void>;
  isModerator(jid: string): Promise<boolean>;
  setModerator(jid: string, moderator: boolean): Promise<void>;
  getMode(): Promise<BotMode>;
  setMode(mode: BotMode): Promise<void>;
  isWelcomeEnabled(groupId: string): Promise<boolean>;
  setWelcomeEnabled(groupId: string, enabled: boolean): Promise<void>;
}

export function normalizeSettingsJid(value: string): string {
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) return '';
  if (trimmed.includes('@')) {
    const [user, server, ...rest] = trimmed.split('@');
    if (!user || !server || rest.length > 0) return '';
    return `${user!.split(':')[0]}@${server}`;
  }
  const digits = trimmed.replace(/[^0-9]/g, '');
  return digits ? `${digits}@s.whatsapp.net` : '';
}

export class SQLiteSettingsRepository implements SettingsRepository {
  private database: SqlJsDatabase | null = null;
  private databasePath = '';

  async connect(databasePath: string): Promise<void> {
    if (this.database) throw new Error('SQLite settings repository sudah terhubung.');

    const resolvedPath = path.resolve(databasePath);
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });

    const SQL = await initSqlJs();
    const database = fs.existsSync(resolvedPath)
      ? new SQL.Database(fs.readFileSync(resolvedPath))
      : new SQL.Database();

    try {
      database.run(`
        CREATE TABLE IF NOT EXISTS users (
          jid TEXT PRIMARY KEY,
          banned INTEGER NOT NULL DEFAULT 0,
          moderator INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS groups (
          group_id TEXT PRIMARY KEY,
          welcome_enabled INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS system_settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );
      `);

      this.persist(database, resolvedPath);
      this.database = database;
      this.databasePath = resolvedPath;
    } catch (error) {
      this.database = null;
      this.databasePath = '';
      database.close();
      throw error;
    }
  }

  async close(): Promise<void> {
    const database = this.database;
    this.database = null;
    this.databasePath = '';
    database?.close();
  }

  private get db(): SqlJsDatabase {
    if (!this.database) throw new Error('SQLite settings repository belum terhubung.');
    return this.database;
  }

  private persist(
    database: SqlJsDatabase = this.db,
    destinationPath: string = this.databasePath
  ): void {
    const temporaryPath = `${destinationPath}.${process.pid}.tmp`;
    fs.writeFileSync(temporaryPath, Buffer.from(database.export()));
    try {
      fs.renameSync(temporaryPath, destinationPath);
    } finally {
      if (fs.existsSync(temporaryPath)) fs.unlinkSync(temporaryPath);
    }
  }

  async isBanned(jid: string): Promise<boolean> {
    const normalized = normalizeSettingsJid(jid);
    if (!normalized) return false;
    const result = this.db.exec('SELECT banned FROM users WHERE jid = ?', [normalized]);
    return result[0]?.values[0]?.[0] === 1;
  }

  async setBanned(jid: string, banned: boolean): Promise<void> {
    const normalized = normalizeSettingsJid(jid);
    if (!normalized) throw new Error('JID pengguna tidak valid.');
    this.db.run(
      `INSERT INTO users (jid, banned) VALUES (?, ?)
       ON CONFLICT(jid) DO UPDATE SET banned = excluded.banned`,
      [normalized, banned ? 1 : 0]
    );
    this.persist();
  }

  async isModerator(jid: string): Promise<boolean> {
    const normalized = normalizeSettingsJid(jid);
    if (!normalized) return false;
    const result = this.db.exec('SELECT moderator FROM users WHERE jid = ?', [normalized]);
    return result[0]?.values[0]?.[0] === 1;
  }

  async setModerator(jid: string, moderator: boolean): Promise<void> {
    const normalized = normalizeSettingsJid(jid);
    if (!normalized) throw new Error('JID pengguna tidak valid.');
    this.db.run(
      `INSERT INTO users (jid, moderator) VALUES (?, ?)
       ON CONFLICT(jid) DO UPDATE SET moderator = excluded.moderator`,
      [normalized, moderator ? 1 : 0]
    );
    this.persist();
  }

  async getMode(): Promise<BotMode> {
    const result = this.db.exec("SELECT value FROM system_settings WHERE key = 'mode'");
    const mode = result[0]?.values[0]?.[0];
    if (mode === 'public' || mode === 'private' || mode === 'self') return mode;
    if (mode === undefined) return 'public';
    throw new Error('Mode bot di database SQLite tidak valid.');
  }

  async setMode(mode: BotMode): Promise<void> {
    this.db.run(
      `INSERT INTO system_settings (key, value) VALUES ('mode', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      [mode]
    );
    this.persist();
  }

  async isWelcomeEnabled(groupId: string): Promise<boolean> {
    const result = this.db.exec('SELECT welcome_enabled FROM groups WHERE group_id = ?', [groupId]);
    return result[0]?.values[0]?.[0] === 1;
  }

  async setWelcomeEnabled(groupId: string, enabled: boolean): Promise<void> {
    if (!groupId.endsWith('@g.us')) throw new Error('Pengaturan welcome hanya berlaku di grup.');
    this.db.run(
      `INSERT INTO groups (group_id, welcome_enabled) VALUES (?, ?)
       ON CONFLICT(group_id) DO UPDATE SET welcome_enabled = excluded.welcome_enabled`,
      [groupId, enabled ? 1 : 0]
    );
    this.persist();
  }
}

export const settingsRepository = new SQLiteSettingsRepository();
