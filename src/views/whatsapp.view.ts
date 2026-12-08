import type makeWASocket from '@whiskeysockets/baileys';
import type { WAMessage } from '@whiskeysockets/baileys';
import { stickerStore, type StickerStore } from '../stores/sticker.store.js';
import { audioStore, type AudioStore } from '../stores/audio.store.js';
import { sendSoundSticker } from '../models/sound-sticker.service.js';
import { logger as defaultLogger } from '../utils/logger.js';

export type WASocket = ReturnType<typeof makeWASocket>;

export class WhatsAppView {
  private sock: WASocket | null = null;
  private isSubscribed = false;
  private unsubscribes: (() => void)[] = [];

  constructor(
    private readonly stStore: StickerStore = stickerStore,
    private readonly auStore: AudioStore = audioStore,
    private readonly log = defaultLogger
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
    this.sock = sock;

    if (!this.isSubscribed) {
      this.subscribeToStores();
      this.isSubscribed = true;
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
      await this.sock.sendMessage(chatId, content, quoted ? { quoted } : undefined);
    } catch (err) {
      if (quoted) {
        this.log.warn(
          { err, chatId, messageId },
          'Gagal mengirim pesan dengan quoted, mencoba ulang tanpa quoted'
        );
        await this.sock.sendMessage(chatId, content);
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
                await sendSoundSticker(this.sock, chatId, {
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
                  await sendSoundSticker(this.sock, chatId, {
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
      await this.sock.sendMessage(chatId, {
        react: {
          text: emoji,
          key: {
            remoteJid: chatId,
            id: messageId,
          },
        },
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
}

export const whatsAppView = new WhatsAppView();
