import type makeWASocket from '@whiskeysockets/baileys';
import type { WAMessage } from '@whiskeysockets/baileys';
import { stickerStore, type StickerStore } from '../stores/sticker.store.js';
import { audioStore, type AudioStore } from '../stores/audio.store.js';
import {
  sendSoundSticker,
  type SoundStickerInput,
} from '../models/sound-sticker.service.js';
import { normalizeSettingsJid } from '../models/settings.repository.js';
import { logger as defaultLogger } from '../utils/logger.js';
import { OutboundThrottle } from '../utils/outbound-throttle.js';
import { autoSholatViewModel, type AutoSholatViewModel } from '../viewmodels/auto-sholat.vm.js';

export type WASocket = ReturnType<typeof makeWASocket>;

export class WhatsAppView {
  private sock: WASocket | null = null;
  private isSubscribed = false;
  private unsubscribes: (() => void)[] = [];
  private readonly outboundThrottle = new OutboundThrottle();
  private autoSholatInterval: ReturnType<typeof setInterval> | null = null;
  private autoSholatTickRunning = false;

  constructor(
    private readonly stStore: StickerStore = stickerStore,
    private readonly auStore: AudioStore = audioStore,
    private readonly log = defaultLogger,
    private readonly autoSholatVM: AutoSholatViewModel = autoSholatViewModel
  ) {}

  /**
   * Cache pesan asli WhatsApp untuk dikutip (quoted).
   * Kunci: `${chatId}:${messageId}`, kapasitas maksimal 100 pesan.
   */
  private messageCache = new Map<string, WAMessage>();

  /**
   * Mengikat socket Baileys yang aktif ke View
   */
  bindSocket(sock: WASocket): void {
    if (this.sock && this.sock !== sock) this.stopAutoSholatScheduler();
    this.sock = sock;

    if (!this.isSubscribed) {
      this.subscribeToStores();
      this.isSubscribed = true;
    }
  }

  startAutoSholatScheduler(): void {
    if (!this.sock || this.autoSholatInterval) return;
    const sock = this.sock;
    this.autoSholatInterval = setInterval(() => {
      void this.runAutoSholatTick(sock);
    }, 30_000);
    void this.runAutoSholatTick(sock);
  }

  stopAutoSholatScheduler(): void {
    if (this.autoSholatInterval) clearInterval(this.autoSholatInterval);
    this.autoSholatInterval = null;
  }

  private async runAutoSholatTick(sock: WASocket): Promise<void> {
    if (this.autoSholatTickRunning || this.sock !== sock || !this.autoSholatInterval) return;
    this.autoSholatTickRunning = true;
    try {
      const notifications = await this.autoSholatVM.checkDueNotifications();
      for (const notification of notifications) {
        if (this.sock !== sock || !this.autoSholatInterval) break;
        try {
          await sock.sendMessage(notification.jid, { text: notification.text });
        } catch (error) {
          this.log.error(
            { err: error, groupJid: notification.jid },
            'Gagal mengirim pengingat sholat otomatis ke grup'
          );
        }
      }
    } catch (error) {
      this.log.error({ err: error }, 'Gagal memeriksa pengingat sholat otomatis');
    } finally {
      this.autoSholatTickRunning = false;
    }
  }

  /**
   * Menyimpan referensi pesan asli ke cache agar bisa di-quote dengan benar
   */
  rememberMessage(msg: WAMessage): void {
    const chatId = msg.key.remoteJid;
    const messageId = msg.key.id;
    if (!chatId || !messageId) return;

    const key = `${chatId}:${messageId}`;
    if (this.messageCache.size >= 100) {
      const oldestKey = this.messageCache.keys().next().value;
      if (oldestKey) {
        this.messageCache.delete(oldestKey);
      }
    }
    this.messageCache.set(key, msg);
  }

  /**
   * Mengambil pesan asli dari cache untuk dijadikan quoted
   */
  private quotedFor(chatId: string, messageId: string): WAMessage | undefined {
    return this.messageCache.get(`${chatId}:${messageId}`);
  }

  private requireSocket(): WASocket {
    if (!this.sock) throw new Error('Socket WhatsApp belum terhubung.');
    return this.sock;
  }

  private async runOutbound<T>(
    chatId: string,
    text: string,
    operation: (sock: WASocket) => Promise<T>
  ): Promise<T> {
    return this.outboundThrottle.enqueue(async () => {
      const sock = this.requireSocket();
      const shouldType = text.trim().length > 0;
      if (shouldType) {
        await this.updatePresence(sock, 'composing', chatId);
        const typingMs = Math.max(350, Math.min(1600, text.length * 12));
        await new Promise<void>((resolve) => setTimeout(resolve, typingMs));
      }

      try {
        return await operation(sock);
      } finally {
        if (shouldType) await this.updatePresence(sock, 'paused', chatId);
      }
    });
  }

  private async updatePresence(
    sock: WASocket,
    presence: 'composing' | 'paused',
    chatId: string
  ): Promise<void> {
    try {
      await sock.sendPresenceUpdate(presence, chatId);
    } catch (error) {
      this.log.warn({ err: error, chatId, presence }, 'Gagal memperbarui status typing WhatsApp');
    }
  }

  private getOutboundText(content: Parameters<WASocket['sendMessage']>[1]): string {
    if ('text' in content && typeof content.text === 'string') return content.text;
    if ('caption' in content && typeof content.caption === 'string') return content.caption;
    return '';
  }

  private sendSoundStickerMessage(chatId: string, input: SoundStickerInput): Promise<string> {
    return this.runOutbound(chatId, '', (sock) => sendSoundSticker(sock, chatId, input));
  }

  isBotJid(jid: string): boolean {
    const candidate = normalizeSettingsJid(jid);
    return Boolean(candidate && normalizeSettingsJid(this.sock?.user?.id || '') === candidate);
  }

  getGroupMetadata(groupId: string) {
    return this.requireSocket().groupMetadata(groupId);
  }

  updateGroupSetting(
    groupId: string,
    setting: 'announcement' | 'not_announcement' | 'locked' | 'unlocked'
  ): Promise<void> {
    return this.requireSocket().groupSettingUpdate(groupId, setting);
  }

  updateGroupSubject(groupId: string, subject: string): Promise<void> {
    return this.requireSocket().groupUpdateSubject(groupId, subject);
  }

  updateGroupDescription(groupId: string, description: string): Promise<void> {
    return this.requireSocket().groupUpdateDescription(groupId, description);
  }

  getGroupInviteCode(groupId: string): Promise<string | undefined> {
    return this.requireSocket().groupInviteCode(groupId);
  }

  revokeGroupInvite(groupId: string): Promise<string | undefined> {
    return this.requireSocket().groupRevokeInvite(groupId);
  }

  acceptGroupInvite(code: string): Promise<string | undefined> {
    return this.requireSocket().groupAcceptInvite(code);
  }

  updateGroupParticipants(
    groupId: string,
    participants: string[],
    action: 'add' | 'remove' | 'promote' | 'demote'
  ): ReturnType<WASocket['groupParticipantsUpdate']> {
    return this.requireSocket().groupParticipantsUpdate(groupId, participants, action);
  }

  async deleteGroupMessage(
    groupId: string,
    messageId: string,
    participant?: string
  ): Promise<void> {
    const cachedKey = this.quotedFor(groupId, messageId)?.key;
    const key = {
      remoteJid: groupId,
      id: messageId,
      fromMe: cachedKey?.fromMe ?? this.isBotJid(participant || ''),
      participant,
    };
    await this.runOutbound(groupId, '', (sock) => sock.sendMessage(groupId, { delete: key }));
  }

  /**
   * Menghapus pesan dari cache setelah tugas selesai
   */
  private forgetMessage(chatId: string, messageId: string): void {
    this.messageCache.delete(`${chatId}:${messageId}`);
  }

  /**
   * Mengirim pesan dengan quoted asli jika tersedia.
   * Jika gagal dengan quoted, mencoba sekali lagi tanpa quoted sebagai fallback.
   */
  private async sendMessageWithQuotedFallback(
    chatId: string,
    content: Parameters<WASocket['sendMessage']>[1],
    messageId?: string
  ): Promise<void> {
    if (!this.sock) return;
    const quoted = messageId ? this.quotedFor(chatId, messageId) : undefined;

    try {
      await this.runOutbound(chatId, this.getOutboundText(content), async (sock) => {
        await sock.sendMessage(chatId, content, quoted ? { quoted } : undefined);
      });
    } catch (err) {
      if (quoted) {
        this.log.warn(
          { err, chatId, messageId },
          'Gagal mengirim pesan dengan quoted, mencoba ulang tanpa quoted'
        );
        await this.runOutbound(chatId, this.getOutboundText(content), async (sock) => {
          await sock.sendMessage(chatId, content);
        });
      } else {
        throw err;
      }
    }
  }

  /**
   * Berlangganan (subscribe) ke Zustand Store untuk stiker dan audio.
   * State dikunci per messageId; chatId diambil dari dalam job state untuk pengiriman.
   * Antrean ffmpeg tetap 1 per 1 (dikelola di MediaQueue).
   */
  private subscribeToStores(): void {
    // 1. Subscribe ke Store Stiker
    const unsubSticker = this.stStore.subscribe(async (state, prevState) => {
      const messageId = state.lastUpdatedMessageId;
      if (!messageId || !this.sock) return;

      const current = state.jobs[messageId];
      const prev = prevState?.jobs?.[messageId];

      if (!current) return;

      // Ambil chatId dari dalam job state (bukan dari kunci store)
      const { chatId } = current;

      // Status berubah ke 'processing'
      if (current.status === 'processing' && prev?.status !== 'processing') {
        await this.sendReaction(chatId, messageId, '⏳');
      }

      // Status berubah ke 'done'
      else if (current.status === 'done' && prev?.status !== 'done' && current.result) {
        try {
          if (current.audio) {
            const quoted = this.quotedFor(chatId, messageId);

            try {
              // Coba kirim stiker bersuara dengan quoted jika ada
              try {
                await this.sendSoundStickerMessage(chatId, {
                  sticker: current.result,
                  audio: current.audio,
                  durationMs: current.durationMs,
                  quoted,
                });
              } catch (quotedErr) {
                if (quoted) {
                  this.log.warn(
                    { err: quotedErr, chatId, messageId },
                    'Gagal mengirim stiker bersuara dengan quoted, mencoba tanpa quoted'
                  );
                  await this.sendSoundStickerMessage(chatId, {
                    sticker: current.result,
                    audio: current.audio,
                    durationMs: current.durationMs,
                    quoted: undefined,
                  });
                } else {
                  throw quotedErr;
                }
              }
            } catch (soundError) {
              this.log.error(
                { err: soundError, chatId, messageId },
                'Gagal mengirim stiker bersuara, fallback ke stiker biasa'
              );
              await this.sendMessageWithQuotedFallback(
                chatId,
                { sticker: current.result },
                messageId
              );
              await this.sendMessageWithQuotedFallback(
                chatId,
                { text: '⚠️ Gagal mengirim stiker bersuara, stiker dikirim dalam format biasa.' },
                messageId
              );
            }
          } else if (current.isImageResult) {
            // Kirim sebagai gambar PNG (.toimg)
            await this.sendMessageWithQuotedFallback(
              chatId,
              { image: current.result },
              messageId
            );
          } else {
            // Kirim stiker standar
            await this.sendMessageWithQuotedFallback(
              chatId,
              { sticker: current.result },
              messageId
            );
          }

          // Kirim pesan pemberitahuan/notice jika ada
          if (current.notice) {
            await this.sendMessageWithQuotedFallback(
              chatId,
              { text: current.notice },
              messageId
            );
          }

          await this.sendReaction(chatId, messageId, '✅');
        } catch (error) {
          this.log.error({ err: error, chatId, messageId }, 'Gagal mengirim stiker ke WhatsApp');
        } finally {
          this.forgetMessage(chatId, messageId);
          this.stStore.getState().reset(messageId);
        }
      }

      // Status berubah ke 'error'
      else if (current.status === 'error' && prev?.status !== 'error' && current.error) {
        try {
          await this.sendMessageWithQuotedFallback(
            chatId,
            { text: current.error },
            messageId
          );
          await this.sendReaction(chatId, messageId, '❌');
        } catch (error) {
          this.log.error({ err: error, chatId, messageId }, 'Gagal mengirim pesan error stiker');
        } finally {
          this.forgetMessage(chatId, messageId);
          this.stStore.getState().reset(messageId);
        }
      }
    });

    // 2. Subscribe ke Store Audio
    const unsubAudio = this.auStore.subscribe(async (state, prevState) => {
      const messageId = state.lastUpdatedMessageId;
      if (!messageId || !this.sock) return;

      const current = state.jobs[messageId];
      const prev = prevState?.jobs?.[messageId];

      if (!current) return;

      // Ambil chatId dari dalam job state (bukan dari kunci store)
      const { chatId } = current;

      // Status berubah ke 'processing'
      if (current.status === 'processing' && prev?.status !== 'processing') {
        await this.sendReaction(chatId, messageId, '⏳');
      }

      // Status berubah ke 'done'
      else if (current.status === 'done' && prev?.status !== 'done' && current.result) {
        try {
          if (current.isVoiceNote) {
            await this.sendMessageWithQuotedFallback(
              chatId,
              {
                audio: current.result,
                mimetype: 'audio/ogg; codecs=opus',
                ptt: true,
              },
              messageId
            );
          } else {
            await this.sendMessageWithQuotedFallback(
              chatId,
              {
                audio: current.result,
                mimetype: 'audio/mp4',
                ptt: false,
              },
              messageId
            );
          }
          await this.sendReaction(chatId, messageId, '✅');
        } catch (error) {
          this.log.error({ err: error, chatId, messageId }, 'Gagal mengirim audio ke WhatsApp');
        } finally {
          this.forgetMessage(chatId, messageId);
          this.auStore.getState().reset(messageId);
        }
      }

      // Status berubah ke 'error'
      else if (current.status === 'error' && prev?.status !== 'error' && current.error) {
        try {
          await this.sendMessageWithQuotedFallback(
            chatId,
            { text: current.error },
            messageId
          );
          await this.sendReaction(chatId, messageId, '❌');
        } catch (error) {
          this.log.error({ err: error, chatId, messageId }, 'Gagal mengirim pesan error audio');
        } finally {
          this.forgetMessage(chatId, messageId);
          this.auStore.getState().reset(messageId);
        }
      }
    });

    this.unsubscribes.push(unsubSticker, unsubAudio);
  }

  /**
   * Melepas langganan store dan membersihkan cache saat sesi dihentikan
   */
  dispose(): void {
    this.stopAutoSholatScheduler();
    for (const unsub of this.unsubscribes) {
      unsub();
    }
    this.unsubscribes = [];
    this.isSubscribed = false;
    this.sock = null;
    this.messageCache.clear();
  }

  /**
   * Mengirim reaksi emoji ke pesan WhatsApp tertentu
   */
  async sendReaction(chatId: string, messageId: string, emoji: string): Promise<void> {
    if (!this.sock) return;
    try {
      await this.runOutbound(chatId, '', async (sock) => {
        await sock.sendMessage(chatId, {
          react: {
            text: emoji,
            key: {
              remoteJid: chatId,
              id: messageId,
            },
          },
        });
      });
    } catch (error) {
      this.log.warn({ err: error, chatId, messageId, emoji }, 'Gagal mengirim reaksi WhatsApp');
    }
  }

  /**
   * Mengirim pesan teks menu bantuan / balasan teks ke WhatsApp (opsional dengan mentions)
   */
  async sendMenu(
    chatId: string,
    menuText: string,
    messageId?: string,
    mentions?: string[]
  ): Promise<void> {
    if (!this.sock) return;
    try {
      if (mentions && mentions.length > 0) {
        try {
          await this.sendMessageWithQuotedFallback(
            chatId,
            { text: menuText, mentions },
            messageId
          );
          return;
        } catch (mentionErr) {
          this.log.warn(
            { err: mentionErr, chatId, messageId },
            'Gagal mengirim pesan dengan mention, mencoba ulang sebagai teks biasa'
          );
        }
      }
      await this.sendMessageWithQuotedFallback(chatId, { text: menuText }, messageId);
    } catch (error) {
      this.log.error({ err: error, chatId }, 'Gagal mengirim menu bantuan');
    } finally {
      if (messageId) {
        this.forgetMessage(chatId, messageId);
      }
    }
  }

  async sendGroupMessage(
    groupJid: string,
    text: string,
    mentions?: string[]
  ): Promise<void> {
    await this.sendMenu(groupJid, text, undefined, mentions);
  }

  async sendDirectMessage(userJid: string, text: string): Promise<boolean> {
    if (!this.sock) return false;
    try {
      await this.runOutbound(userJid, text, async (sock) => {
        await sock.sendMessage(userJid, { text });
      });
      return true;
    } catch (error) {
      this.log.error({ err: error, userJid }, 'Gagal mengirim DM Among Us');
      return false;
    }
  }

  async sendMenuMessages(
    chatId: string,
    menuTexts: readonly string[],
    messageId?: string,
    mentions?: string[]
  ): Promise<void> {
    for (const [index, menuText] of menuTexts.entries()) {
      await this.sendMenu(
        chatId,
        menuText,
        index === 0 ? messageId : undefined,
        index === 0 ? mentions : undefined
      );
    }
  }

  /**
   * Mengirim pesan gambar dengan caption dan quoted asli dari cache
   */
  async sendImage(
    chatId: string,
    image: Buffer,
    caption: string,
    messageId?: string
  ): Promise<void> {
    if (!this.sock) return;
    try {
      await this.sendMessageWithQuotedFallback(chatId, { image, caption }, messageId);
    } catch (error) {
      this.log.error({ err: error, chatId }, 'Gagal mengirim gambar ke WhatsApp');
    } finally {
      if (messageId) {
        this.forgetMessage(chatId, messageId);
      }
    }
  }

  async sendImageUrl(
    chatId: string,
    imageUrl: string,
    caption: string,
    messageId?: string
  ): Promise<void> {
    if (!this.sock) return;
    try {
      await this.sendMessageWithQuotedFallback(
        chatId,
        { image: { url: imageUrl }, caption },
        messageId
      );
    } catch (error) {
      this.log.warn(
        { err: error, chatId, messageId, imageUrl },
        'Gagal mengirim gambar dari URL, mengirim caption sebagai teks'
      );
      await this.sendMenu(chatId, caption, messageId);
    } finally {
      if (messageId) this.forgetMessage(chatId, messageId);
    }
  }
}

export const whatsAppView = new WhatsAppView();
