import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export type PrayerTimezone = 'Asia/Jakarta' | 'Asia/Makassar' | 'Asia/Jayapura';

export interface AutoSholatSubscription {
  groupJid: string;
  cityId: string;
  cityName: string;
  province?: string;
  timezone: PrayerTimezone;
  enabled: boolean;
  includeImsak?: boolean;
  lastNotifiedSlot?: string;
  updatedAt: string;
}

export type AutoSholatSubscriptionInput =
  Omit<AutoSholatSubscription, 'updatedAt'> & { updatedAt?: string };

const TIMEZONES = new Set<PrayerTimezone>([
  'Asia/Jakarta',
  'Asia/Makassar',
  'Asia/Jayapura',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSubscription(value: unknown): value is AutoSholatSubscription {
  if (!isRecord(value)) return false;
  return typeof value.groupJid === 'string' &&
    value.groupJid.endsWith('@g.us') &&
    typeof value.cityId === 'string' &&
    typeof value.cityName === 'string' &&
    TIMEZONES.has(value.timezone as PrayerTimezone) &&
    typeof value.enabled === 'boolean' &&
    typeof value.updatedAt === 'string' &&
    (value.province === undefined || typeof value.province === 'string') &&
    (value.includeImsak === undefined || typeof value.includeImsak === 'boolean') &&
    (value.lastNotifiedSlot === undefined || typeof value.lastNotifiedSlot === 'string');
}

export class AutoSholatStore {
  private readonly filePath: string;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(filePath = path.resolve(process.cwd(), 'data', 'autosholat.json')) {
    this.filePath = path.resolve(filePath);
  }

  async listSubscriptions(): Promise<AutoSholatSubscription[]> {
    return (await this.readAll()).map((subscription) => ({ ...subscription }));
  }

  async listEnabledSubscriptions(): Promise<AutoSholatSubscription[]> {
    return (await this.readAll())
      .filter((subscription) => subscription.enabled)
      .map((subscription) => ({ ...subscription }));
  }

  async getSubscription(groupJid: string): Promise<AutoSholatSubscription | null> {
    const subscription = (await this.readAll())
      .find((entry) => entry.groupJid === groupJid);
    return subscription ? { ...subscription } : null;
  }

  async upsertSubscription(
    input: AutoSholatSubscriptionInput
  ): Promise<AutoSholatSubscription> {
    return this.serialize(async () => {
      const subscriptions = await this.readAll();
      const previous = subscriptions.find((entry) => entry.groupJid === input.groupJid);
      const subscription: AutoSholatSubscription = {
        ...input,
        includeImsak: input.includeImsak ?? false,
        ...(input.lastNotifiedSlot || previous?.lastNotifiedSlot
          ? { lastNotifiedSlot: input.lastNotifiedSlot || previous?.lastNotifiedSlot }
          : {}),
        updatedAt: input.updatedAt || new Date().toISOString(),
      };
      if (!isSubscription(subscription)) {
        throw new Error('Konfigurasi pengingat sholat tidak valid.');
      }
      const index = subscriptions.findIndex((entry) => entry.groupJid === input.groupJid);
      if (index >= 0) subscriptions[index] = subscription;
      else subscriptions.push(subscription);
      await this.writeAll(subscriptions);
      return { ...subscription };
    });
  }

  async removeOrDisableSubscription(groupJid: string): Promise<boolean> {
    return this.serialize(async () => {
      const subscriptions = await this.readAll();
      const subscription = subscriptions.find((entry) => entry.groupJid === groupJid);
      if (!subscription) return false;
      subscription.enabled = false;
      subscription.updatedAt = new Date().toISOString();
      await this.writeAll(subscriptions);
      return true;
    });
  }

  async markNotified(groupJid: string, slotKey: string): Promise<boolean> {
    return this.serialize(async () => {
      const subscriptions = await this.readAll();
      const subscription = subscriptions.find((entry) => entry.groupJid === groupJid);
      if (!subscription) return false;
      if (subscription.lastNotifiedSlot === slotKey) return false;
      subscription.lastNotifiedSlot = slotKey;
      subscription.updatedAt = new Date().toISOString();
      await this.writeAll(subscriptions);
      return true;
    });
  }

  private async readAll(): Promise<AutoSholatSubscription[]> {
    let content: string;
    try {
      content = await readFile(this.filePath, 'utf8');
    } catch (error) {
      if (isRecord(error) && error.code === 'ENOENT') return [];
      throw error;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(content);
    } catch (error) {
      throw new Error(`File pengingat sholat bukan JSON yang valid: ${this.filePath}`, {
        cause: error,
      });
    }
    if (!Array.isArray(parsed) || !parsed.every(isSubscription)) {
      throw new Error(`Struktur file pengingat sholat tidak valid: ${this.filePath}`);
    }
    return parsed;
  }

  private async writeAll(subscriptions: AutoSholatSubscription[]): Promise<void> {
    const directory = path.dirname(this.filePath);
    const temporaryPath = `${this.filePath}.tmp`;
    await mkdir(directory, { recursive: true });
    try {
      await writeFile(temporaryPath, `${JSON.stringify(subscriptions, null, 2)}\n`, 'utf8');
      await rename(temporaryPath, this.filePath);
    } catch (error) {
      await rm(temporaryPath, { force: true });
      throw error;
    }
  }

  private async serialize<T>(operation: () => Promise<T>): Promise<T> {
    const previous = this.writeQueue;
    let release!: () => void;
    this.writeQueue = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await operation();
    } finally {
      release();
    }
  }
}

export const autoSholatStore = new AutoSholatStore();
