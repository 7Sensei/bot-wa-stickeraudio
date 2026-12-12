import { autoSholatStore, type AutoSholatStore, type AutoSholatSubscription, type PrayerTimezone } from '../models/auto-sholat.store.js';
import { islamService, type IslamService } from '../models/islam.service.js';
import type { ParsedCommand } from '../utils/message-extractor.js';
import { logger as defaultLogger } from '../utils/logger.js';

type AutoSholatIslamService = Pick<IslamService, 'searchCities' | 'getSholatToday'>;

const SOURCE = 'Sumber: MyQuran API v3 (Bimas Islam Kemenag RI)';
const PRAYERS = [
  ['subuh', 'Subuh'],
  ['dzuhur', 'Dzuhur'],
  ['ashar', 'Ashar'],
  ['maghrib', 'Maghrib'],
  ['isya', 'Isya'],
] as const;
const TIMEZONE_ALIASES: Record<string, PrayerTimezone> = {
  wib: 'Asia/Jakarta',
  wita: 'Asia/Makassar',
  wit: 'Asia/Jayapura',
};
const TIMEZONE_LABELS: Record<PrayerTimezone, string> = {
  'Asia/Jakarta': 'WIB',
  'Asia/Makassar': 'WITA',
  'Asia/Jayapura': 'WIT',
};

interface ZonedParts {
  date: string;
  time: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function record(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

function stringValue(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

function getZonedParts(date: Date, timezone: PrayerTimezone): ZonedParts {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return {
    date: `${values.year}-${values.month}-${values.day}`,
    time: `${values.hour}:${values.minute}`,
  };
}

function getPrayerTimes(
  response: Record<string, unknown>,
  date: string
): Record<string, unknown> {
  const jadwal = record(response.jadwal);
  const prayerKeys = ['imsak', 'subuh', 'dzuhur', 'ashar', 'maghrib', 'isya'];
  if (prayerKeys.some((key) => jadwal[key] !== undefined)) return jadwal;
  const datedSchedule = record(jadwal[date] ?? Object.values(jadwal)[0]);
  return Object.keys(datedSchedule).length > 0 ? datedSchedule : response;
}

function formatTime(value: unknown): string {
  const match = /^(\d{1,2}:\d{2})/.exec(stringValue(value).trim());
  return match?.[1] || '';
}

function prayerEntries(schedule: Record<string, unknown>, includeImsak: boolean) {
  return [
    ...(includeImsak ? [['imsak', 'Imsak'] as const] : []),
    ...PRAYERS,
  ]
    .map(([key, label]) => ({ key, label, time: formatTime(schedule[key]) }))
    .filter((entry) => entry.time);
}

export class AutoSholatViewModel {
  constructor(
    private readonly service: AutoSholatIslamService = islamService,
    private readonly store: AutoSholatStore = autoSholatStore,
    private readonly log = defaultLogger,
    private readonly now: () => Date = () => new Date()
  ) {}

  async handleCommand(context: ParsedCommand): Promise<string> {
    const [subcommand = 'help', ...args] = context.args;
    try {
      switch (subcommand.toLowerCase()) {
        case 'help':
          return this.help();
        case 'on':
          return await this.enable(context, args);
        case 'off':
          return await this.disable(context);
        case 'status':
          return await this.status(context);
        case 'test':
          return await this.testReminder(context);
        case 'list':
          return await this.list(context);
        default:
          return `${this.help()}\n\nSub-perintah "${subcommand}" tidak dikenal.`;
      }
    } catch (error) {
      const message = error instanceof Error
        ? error.message
        : 'Terjadi kesalahan saat mengatur pengingat sholat.';
      return `❌ ${message}\n${SOURCE}`;
    }
  }

  async checkDueNotifications(
    now: Date = new Date()
  ): Promise<Array<{ jid: string; text: string }>> {
    const subscriptions = await this.store.listEnabledSubscriptions();
    const notifications: Array<{ jid: string; text: string }> = [];
    for (const subscription of subscriptions) {
      try {
        const zoned = getZonedParts(now, subscription.timezone);
        const response = await this.service.getSholatToday(
          subscription.cityId,
          subscription.timezone
        );
        const schedule = getPrayerTimes(response, zoned.date);
        const slots = prayerEntries(schedule, subscription.includeImsak === true);
        const due = slots.find((slot) => slot.time === zoned.time);
        if (!due) continue;

        const slotKey = `${zoned.date}:${due.key}`;
        if (subscription.lastNotifiedSlot === slotKey) continue;
        const marked = await this.store.markNotified(subscription.groupJid, slotKey);
        if (!marked) continue;
        notifications.push({
          jid: subscription.groupJid,
          text: this.reminderText(subscription, schedule, due.key, due.label, due.time, zoned.date),
        });
      } catch (error) {
        this.log.error(
          { err: error, groupJid: subscription.groupJid },
          'Gagal memeriksa pengingat jadwal sholat grup'
        );
      }
    }
    return notifications;
  }

  private async enable(context: ParsedCommand, args: string[]): Promise<string> {
    const groupJid = this.requireGroup(context);
    if (!this.isManager(context)) return 'Hanya admin grup atau owner bot yang dapat mengatur pengingat.';

    let includeImsak = false;
    let timezone: PrayerTimezone = 'Asia/Jakarta';
    const cityTokens = [...args];
    for (let index = cityTokens.length - 1; index >= 0; index -= 1) {
      const token = cityTokens[index]!.toLowerCase();
      if (token === 'imsak') {
        includeImsak = true;
        cityTokens.splice(index, 1);
      } else if (TIMEZONE_ALIASES[token]) {
        timezone = TIMEZONE_ALIASES[token]!;
        cityTokens.splice(index, 1);
      }
    }
    const cityQuery = cityTokens.join(' ').trim();
    if (!cityQuery) {
      return 'Gunakan .autosholat on <nama kota> [wib|wita|wit] [imsak]. Contoh: .autosholat on Kudus wib imsak.';
    }

    const cities = await this.service.searchCities(cityQuery);
    const normalizedQuery = cityQuery.toLocaleLowerCase('id-ID');
    const city = cities.find((candidate) =>
      candidate.name.toLocaleLowerCase('id-ID') === normalizedQuery
    ) || cities[0];
    if (!city) return `Kota/kabupaten "${cityQuery}" tidak ditemukan di MyQuran API.`;

    const response = await this.service.getSholatToday(city.id, timezone);
    const zoned = getZonedParts(this.now(), timezone);
    const schedule = getPrayerTimes(response, zoned.date);
    const missingPrayers = PRAYERS
      .filter(([key]) => !formatTime(schedule[key]))
      .map(([, label]) => label);
    if (missingPrayers.length > 0) {
      throw new Error(`Jadwal hari ini belum lengkap untuk ${city.name} (${missingPrayers.join(', ')}).`);
    }
    const cityName = stringValue(response.kabko) || city.name;
    const province = stringValue(response.prov);
    const subscription = await this.store.upsertSubscription({
      groupJid,
      cityId: city.id,
      cityName,
      ...(province ? { province } : {}),
      timezone,
      enabled: true,
      includeImsak,
    });

    const place = [subscription.cityName, subscription.province].filter(Boolean).join(', ');
    return [
      `✅ Pengingat sholat aktif untuk *${place}*.`,
      `Zona waktu: ${TIMEZONE_LABELS[timezone]}${includeImsak ? ' (termasuk Imsak)' : ''}.`,
      '*Jadwal hari ini:*',
      this.scheduleLines(schedule, includeImsak),
      SOURCE,
    ].join('\n');
  }

  private async disable(context: ParsedCommand): Promise<string> {
    const groupJid = this.requireGroup(context);
    if (!this.isManager(context)) return 'Hanya admin grup atau owner bot yang dapat mengatur pengingat.';
    const disabled = await this.store.removeOrDisableSubscription(groupJid);
    return disabled
      ? '⏸️ Pengingat sholat otomatis dinonaktifkan untuk grup ini.'
      : 'Belum ada pengingat sholat yang terdaftar untuk grup ini.';
  }

  private async status(context: ParsedCommand): Promise<string> {
    const groupJid = this.requireGroup(context);
    const subscription = await this.store.getSubscription(groupJid);
    if (!subscription) {
      return `⏸️ Pengingat sholat: nonaktif (belum dikonfigurasi untuk grup ini).\n${SOURCE}`;
    }
    const zoned = getZonedParts(this.now(), subscription.timezone);
    const response = await this.service.getSholatToday(subscription.cityId, subscription.timezone);
    const schedule = getPrayerTimes(response, zoned.date);
    const entries = prayerEntries(schedule, subscription.includeImsak === true);
    const next = entries.find((entry) => entry.time > zoned.time);
    const nextLine = next
      ? `Waktu berikutnya: ${next.label} pukul ${next.time}.`
      : 'Waktu berikutnya: Subuh besok.';
    const place = [subscription.cityName, subscription.province].filter(Boolean).join(', ');
    return [
      `${subscription.enabled ? '✅ Aktif' : '⏸️ Nonaktif'} — *${place}* (${TIMEZONE_LABELS[subscription.timezone]}).`,
      nextLine,
      '*Jadwal hari ini:*',
      this.scheduleLines(schedule, subscription.includeImsak === true),
      SOURCE,
    ].join('\n');
  }

  private async testReminder(context: ParsedCommand): Promise<string> {
    const groupJid = this.requireGroup(context);
    if (!this.isManager(context)) return 'Hanya admin grup atau owner bot yang dapat mengirim simulasi.';
    const subscription = await this.store.getSubscription(groupJid);
    if (!subscription) return 'Atur pengingat terlebih dahulu dengan .autosholat on <nama kota>.';
    const zoned = getZonedParts(this.now(), subscription.timezone);
    const response = await this.service.getSholatToday(subscription.cityId, subscription.timezone);
    const schedule = getPrayerTimes(response, zoned.date);
    const next = prayerEntries(schedule, subscription.includeImsak === true)
      .find((entry) => entry.time > zoned.time);
    const simulatedPrayer = next || { key: 'subuh', label: 'Subuh', time: formatTime(schedule.subuh) };
    return `🧪 *Simulasi pengingat jadwal sholat*\n${this.reminderText(
      subscription,
      schedule,
      simulatedPrayer.key,
      simulatedPrayer.label,
      simulatedPrayer.time,
      zoned.date
    )}`;
  }

  private async list(context: ParsedCommand): Promise<string> {
    if (!context.chatId.endsWith('@g.us') && !context.isOwner) {
      return 'Daftar seluruh grup hanya dapat dilihat oleh owner bot dari chat pribadi.';
    }
    const subscriptions = await this.store.listEnabledSubscriptions();
    if (context.chatId.endsWith('@g.us') && !context.isOwner) {
      return `Ada ${subscriptions.length} grup dengan pengingat sholat aktif.\n${SOURCE}`;
    }
    if (subscriptions.length === 0) return `Belum ada grup dengan pengingat sholat aktif.\n${SOURCE}`;
    return [
      '📋 *Grup dengan pengingat sholat aktif*',
      ...subscriptions.map((subscription) =>
        `• ${subscription.cityName}${subscription.province ? `, ${subscription.province}` : ''} — ${TIMEZONE_LABELS[subscription.timezone]} — ${subscription.groupJid}`
      ),
      SOURCE,
    ].join('\n');
  }

  private reminderText(
    subscription: AutoSholatSubscription,
    schedule: Record<string, unknown>,
    slot: string,
    label: string,
    time: string,
    date: string
  ): string {
    const place = [subscription.cityName, subscription.province].filter(Boolean).join(', ');
    const lines = [
      `🕌 *Waktunya ${label === 'Imsak' ? 'Imsak' : `sholat ${label}`}*`,
      `📍 ${place}`,
      `🕒 ${time} ${TIMEZONE_LABELS[subscription.timezone]}`,
      `📅 ${date}`,
    ];
    if (slot === 'subuh') {
      lines.push('', '*Jadwal sholat hari ini:*', this.scheduleLines(schedule, subscription.includeImsak === true));
    }
    lines.push(SOURCE);
    return lines.join('\n');
  }

  private scheduleLines(schedule: Record<string, unknown>, includeImsak: boolean): string {
    return prayerEntries(schedule, includeImsak)
      .map(({ label, time }) => `• ${label}: ${time}`)
      .join('\n') || 'Jadwal belum tersedia.';
  }

  private requireGroup(context: ParsedCommand): string {
    if (!context.chatId.endsWith('@g.us')) {
      throw new Error('Perintah pengingat sholat hanya dapat digunakan di dalam grup WhatsApp.');
    }
    return context.chatId;
  }

  private isManager(context: ParsedCommand): boolean {
    return context.isGroupAdmin === true || context.isOwner === true;
  }

  private help(): string {
    return [
      '🕌 *Pengingat Sholat Otomatis*',
      '• Aktifkan: .autosholat on <kota> [wib|wita|wit] [imsak]',
      '• Status: .autosholat status',
      '• Nonaktifkan: .autosholat off',
      '• Uji kirim: .autosholat test',
      '• Daftar grup aktif: .autosholat list (owner untuk daftar lengkap)',
      'Contoh: .autosholat on Kudus wib imsak',
      SOURCE,
    ].join('\n');
  }
}

export const autoSholatViewModel = new AutoSholatViewModel();
