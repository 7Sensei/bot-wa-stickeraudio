import fs from 'node:fs';
import path from 'node:path';
import {
  DataTypes,
  Model,
  Sequelize,
  type Optional,
} from 'sequelize';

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

interface UserAttributes {
  jid: string;
  banned: boolean;
  moderator: boolean;
}

class User extends Model<UserAttributes, Optional<UserAttributes, 'banned' | 'moderator'>>
  implements UserAttributes {
  declare jid: string;
  declare banned: boolean;
  declare moderator: boolean;
}

interface GroupAttributes {
  group_id: string;
  welcome_enabled: boolean;
}

class Group extends Model<GroupAttributes, Optional<GroupAttributes, 'welcome_enabled'>>
  implements GroupAttributes {
  declare group_id: string;
  declare welcome_enabled: boolean;
}

interface SystemSettingAttributes {
  key: string;
  value: string;
}

class SystemSetting extends Model<SystemSettingAttributes, SystemSettingAttributes>
  implements SystemSettingAttributes {
  declare key: string;
  declare value: string;
}

function initializeModels(sequelize: Sequelize): void {
  User.init({
    jid: { type: DataTypes.TEXT, primaryKey: true },
    banned: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    moderator: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  }, { sequelize, tableName: 'users', timestamps: false });

  Group.init({
    group_id: { type: DataTypes.TEXT, primaryKey: true },
    welcome_enabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  }, { sequelize, tableName: 'groups', timestamps: false });

  SystemSetting.init({
    key: { type: DataTypes.TEXT, primaryKey: true },
    value: { type: DataTypes.TEXT, allowNull: false },
  }, { sequelize, tableName: 'system_settings', timestamps: false });
}

export class SequelizeSettingsRepository implements SettingsRepository {
  private database: Sequelize | null = null;

  async connect(databasePath: string): Promise<void> {
    if (this.database) throw new Error('Sequelize settings repository sudah terhubung.');

    const resolvedPath = path.resolve(databasePath);
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
    const database = new Sequelize({
      dialect: 'sqlite',
      storage: resolvedPath,
      logging: false,
      pool: { max: 1, min: 0, idle: 10_000 },
    });

    try {
      initializeModels(database);
      await database.authenticate();
      await database.query('PRAGMA busy_timeout = 5000');
      await database.sync();
      this.database = database;
    } catch (error) {
      await database.close();
      throw error;
    }
  }

  async close(): Promise<void> {
    const database = this.database;
    this.database = null;
    if (database) await database.close();
  }

  private get db(): Sequelize {
    if (!this.database) throw new Error('Sequelize settings repository belum terhubung.');
    return this.database;
  }

  private assertConnected(): void {
    void this.db;
  }

  async isBanned(jid: string): Promise<boolean> {
    this.assertConnected();
    const normalized = normalizeSettingsJid(jid);
    if (!normalized) return false;
    const user = await User.findByPk(normalized, { attributes: ['banned'] });
    return user?.banned === true;
  }

  async setBanned(jid: string, banned: boolean): Promise<void> {
    this.assertConnected();
    const normalized = normalizeSettingsJid(jid);
    if (!normalized) throw new Error('JID pengguna tidak valid.');
    const [user] = await User.findOrCreate({
      where: { jid: normalized },
      defaults: { jid: normalized, banned: false, moderator: false },
    });
    await user.update({ banned });
  }

  async isModerator(jid: string): Promise<boolean> {
    this.assertConnected();
    const normalized = normalizeSettingsJid(jid);
    if (!normalized) return false;
    const user = await User.findByPk(normalized, { attributes: ['moderator'] });
    return user?.moderator === true;
  }

  async setModerator(jid: string, moderator: boolean): Promise<void> {
    this.assertConnected();
    const normalized = normalizeSettingsJid(jid);
    if (!normalized) throw new Error('JID pengguna tidak valid.');
    const [user] = await User.findOrCreate({
      where: { jid: normalized },
      defaults: { jid: normalized, banned: false, moderator: false },
    });
    await user.update({ moderator });
  }

  async getMode(): Promise<BotMode> {
    this.assertConnected();
    const setting = await SystemSetting.findByPk('mode');
    const mode = setting?.value;
    if (mode === 'public' || mode === 'private' || mode === 'self') return mode;
    if (mode === null || mode === undefined) return 'public';
    throw new Error('Mode bot di database SQLite tidak valid.');
  }

  async setMode(mode: BotMode): Promise<void> {
    this.assertConnected();
    const [setting] = await SystemSetting.findOrCreate({
      where: { key: 'mode' },
      defaults: { key: 'mode', value: mode },
    });
    await setting.update({ value: mode });
  }

  async isWelcomeEnabled(groupId: string): Promise<boolean> {
    this.assertConnected();
    const group = await Group.findByPk(groupId, { attributes: ['welcome_enabled'] });
    return group?.welcome_enabled === true;
  }

  async setWelcomeEnabled(groupId: string, enabled: boolean): Promise<void> {
    this.assertConnected();
    if (!groupId.endsWith('@g.us')) throw new Error('Pengaturan welcome hanya berlaku di grup.');
    const [group] = await Group.findOrCreate({
      where: { group_id: groupId },
      defaults: { group_id: groupId, welcome_enabled: false },
    });
    await group.update({ welcome_enabled: enabled });
  }
}

export const settingsRepository = new SequelizeSettingsRepository();
