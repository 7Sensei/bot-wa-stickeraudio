import { config } from '../config/index.js';
import { stickerStore, type StickerStore } from '../stores/sticker.store.js';
import {
  imageToSticker,
  videoToSticker,
  videoToSoundSticker,
  stickerToImage,
  readStickerExifMetadata,
} from '../models/sticker.service.js';
import { mediaQueue } from '../utils/queue.js';
import { parseTimeToken } from '../utils/time-parser.js';
import { logger as defaultLogger } from '../utils/logger.js';
import type { ParsedCommand } from '../utils/message-extractor.js';

function parseStickerArgs(args: string[]): {
  startSec?: number;
  packName: string;
  authorName: string;
} {
  let packName = config.stickerPackName;
  let authorName = config.stickerAuthorName;
  let startSec: number | undefined;
  let metaArgs = args;

  if (args.length > 0) {
    const parsedTime = parseTimeToken(args[0]!);
    if (parsedTime !== undefined) {
      startSec = parsedTime;
      metaArgs = args.slice(1);
    }
  }

  if (metaArgs.length > 0) {
    const fullArg = metaArgs.join(' ');
    if (fullArg.includes('|')) {
      const parts = fullArg.split('|');
      packName = parts[0]?.trim() || packName;
      authorName = parts[1]?.trim() || authorName;
    } else {
      packName = fullArg.trim();
    }
  }

  return { startSec, packName, authorName };
}

export class StickerViewModel {
  constructor(
    private readonly store: StickerStore = stickerStore,
    private readonly log = defaultLogger
  ) {}

  async handleStickerExif(context: ParsedCommand): Promise<string> {
    const { media, quotedMessageType } = context;
    if (quotedMessageType !== 'stickerMessage' || !media) {
      return 'Balas stiker dengan perintah *.exif* untuk melihat pack dan pembuatnya.';
    }
    if (media.fileLength && media.fileLength > 1024 * 1024) {
      return 'Ukuran stiker melebihi batas 1 MB.';
    }

    const buffer = await media.download();
    if (buffer.length > 1024 * 1024) {
      return 'Ukuran stiker melebihi batas 1 MB.';
    }
    const metadata = await readStickerExifMetadata(buffer);
    if (!metadata || (!metadata.packName && !metadata.publisher && !metadata.emojis?.length)) {
      return 'Metadata EXIF pack tidak ditemukan pada stiker ini.';
    }

    const safeText = (value: string | undefined) =>
      value?.replace(/\s+/g, ' ').trim().slice(0, 100) || '-';
    const emojis = metadata.emojis
      ?.slice(0, 20)
      .map((emoji) => emoji.slice(0, 8))
      .join(' ')
      .slice(0, 100) || '-';
    return `📦 *Pack:* ${safeText(metadata.packName)}\n👤 *Pembuat:* ${safeText(metadata.publisher)}\n✨ *Emoji:* ${emojis}`;
  }

  /**
   * Menangani perintah .s, .stiker, atau .scrop (crop=true)
   * State dikunci per messageId sehingga banyak perintah dari chat/grup yang sama
   * tidak saling menimpa. Balasan tetap dikirim ke chatId yang benar via store.
   */
  async handleSticker(context: ParsedCommand, crop = false): Promise<void> {
    const { chatId, senderId, messageId, media, args } = context;

    // 1. Validasi keberadaan media
    if (!media) {
      this.store.getState().setProcessing(chatId, senderId, messageId);
      this.store.getState().setError(
        messageId,
        '⚠️ Kirim gambar/video/GIF/WebM/WebP dengan caption *.s* atau balas (reply) media tersebut dengan *.s*!'
      );
      return;
    }

    const mimetype = media.mimetype.toLowerCase();
    const isImage = mimetype.startsWith('image/');
    const isVideo = mimetype.startsWith('video/') || Boolean(media.isAnimated);

    // 2. Validasi tipe media
    if (!isImage && !isVideo) {
      this.store.getState().setProcessing(chatId, senderId, messageId);
      this.store.getState().setError(
        messageId,
        '⚠️ Format media tidak didukung! Harap gunakan file gambar (JPG/PNG/WebP) atau video/GIF/WebM.'
      );
      return;
    }

    // 3. Validasi durasi video/GIF
    if (isVideo && media.seconds && media.seconds > config.maxStickerVideoDurationSec) {
      this.store.getState().setProcessing(chatId, senderId, messageId);
      this.store.getState().setError(
        messageId,
        `⚠️ Durasi video terlalu panjang (${media.seconds} detik)! Maksimal ${config.maxStickerVideoDurationSec} detik untuk stiker bergerak.`
      );
      return;
    }

    // 4. Validasi ukuran file
    const maxAllowedMB = isVideo ? config.maxVideoSizeMB : config.maxImageSizeMB;
    if (media.fileLength && media.fileLength > maxAllowedMB * 1024 * 1024) {
      this.store.getState().setProcessing(chatId, senderId, messageId);
      this.store.getState().setError(
        messageId,
        `⚠️ Ukuran file terlalu besar! Maksimal ukuran yang diizinkan adalah ${maxAllowedMB}MB.`
      );
      return;
    }

    // 5. Ekstraksi startSec dan metadata stiker kustom (.s [0:05] PackName | AuthorName)
    const { startSec, packName, authorName } = parseStickerArgs(args);

    // 6. Update store ke status processing (kunci: messageId)
    this.store.getState().setProcessing(chatId, senderId, messageId);

    // 7. Masukkan tugas ke antrean media tunggal (mencegah Termux OOM)
    mediaQueue.enqueue(async () => {
      try {
        this.log.info({ chatId, messageId, isVideo, crop, startSec }, 'Mulai mendownload dan memproses stiker...');
        const mediaBuffer = await media.download();

        let resultBuffer: Buffer;
        if (isVideo) {
          resultBuffer = await videoToSticker(mediaBuffer, { packName, authorName, crop, startSec });
        } else {
          resultBuffer = await imageToSticker(mediaBuffer, { packName, authorName, crop });
        }

        // 8. Update store ke status done (kunci: messageId)
        this.store.getState().setDone(messageId, resultBuffer);
        this.log.info({ chatId, messageId }, 'Berhasil membuat stiker');
      } catch (error: any) {
        this.log.error({ err: error, chatId, messageId }, 'Gagal memproses stiker');

        let friendlyMsg = '❌ Terjadi kesalahan saat membuat stiker. Pastikan format media valid dan coba lagi.';
        if (error?.message?.includes('melebihi batas 1MB')) {
          friendlyMsg = '⚠️ Ukuran stiker animasi melebihi batas 1MB WhatsApp. Silakan gunakan video dengan durasi lebih singkat.';
        }

        this.store.getState().setError(messageId, friendlyMsg);
      }
    });
  }

  /**
   * Menangani perintah .som, .ss, atau .soundsticker (Stiker Bersuara)
   * Hanya menerima video/GIF bersuara, mengompresi stiker WebP animasi di bawah 500 KB,
   * dan menyematkan audio Ogg Opus. Jika tidak bersuara, fallback ke stiker animasi biasa.
   */
  async handleSoundSticker(context: ParsedCommand): Promise<void> {
    const { chatId, senderId, messageId, media, args } = context;

    // 1. Validasi keberadaan media
    if (!media) {
      this.store.getState().setProcessing(chatId, senderId, messageId);
      this.store.getState().setError(
        messageId,
        '⚠️ Kirim video/GIF/WebM dengan caption *.som* atau balas (reply) video tersebut dengan *.som*!'
      );
      return;
    }

    const mimetype = media.mimetype.toLowerCase();
    const isVideo = mimetype.startsWith('video/') || Boolean(media.isAnimated);

    // 2. Validasi tipe media (hanya video, WebM, atau GIF, bukan gambar diam)
    if (!isVideo) {
      this.store.getState().setProcessing(chatId, senderId, messageId);
      this.store.getState().setError(
        messageId,
        '⚠️ Fitur stiker bersuara hanya mendukung video, WebM, atau GIF bersuara, bukan gambar diam.'
      );
      return;
    }

    // 3. Validasi durasi video/GIF
    if (media.seconds && media.seconds > config.maxStickerVideoDurationSec) {
      this.store.getState().setProcessing(chatId, senderId, messageId);
      this.store.getState().setError(
        messageId,
        `⚠️ Durasi video terlalu panjang (${media.seconds} detik)! Maksimal ${config.maxStickerVideoDurationSec} detik untuk stiker bersuara.`
      );
      return;
    }

    // 4. Validasi ukuran file
    if (media.fileLength && media.fileLength > config.maxVideoSizeMB * 1024 * 1024) {
      this.store.getState().setProcessing(chatId, senderId, messageId);
      this.store.getState().setError(
        messageId,
        `⚠️ Ukuran file terlalu besar! Maksimal ukuran yang diizinkan adalah ${config.maxVideoSizeMB}MB.`
      );
      return;
    }

    // 5. Ekstraksi startSec dan metadata stiker kustom (.som [0:05] PackName | AuthorName)
    const { startSec, packName, authorName } = parseStickerArgs(args);

    // 6. Update store ke status processing (kunci: messageId)
    this.store.getState().setProcessing(chatId, senderId, messageId);

    // 7. Masukkan tugas ke antrean media tunggal
    mediaQueue.enqueue(async () => {
      try {
        this.log.info({ chatId, messageId, startSec }, 'Mulai mendownload dan memproses stiker bersuara...');
        const mediaBuffer = await media.download();

        try {
          const soundResult = await videoToSoundSticker(mediaBuffer, { packName, authorName, startSec });

          if (soundResult.hasAudio && soundResult.audio) {
            this.store.getState().setDone(messageId, soundResult.sticker, {
              audio: soundResult.audio,
              durationMs: soundResult.durationMs,
            });
            this.log.info({ chatId, messageId }, 'Berhasil membuat stiker bersuara');
          } else {
            // Video tidak punya stream audio atau audio senyap -> fallback ke stiker biasa
            this.store.getState().setDone(messageId, soundResult.sticker, {
              audio: null,
              durationMs: soundResult.durationMs,
              notice: 'ℹ️ Video tidak memiliki suara atau suara terlalu senyap, dikirim sebagai stiker biasa.',
            });
            this.log.info({ chatId, messageId }, 'Stiker dibuat tanpa audio (suara senyap/tidak ada)');
          }
        } catch (soundError) {
          this.log.warn({ soundError, chatId, messageId }, 'Gagal membuat stiker bersuara, mencoba fallback ke stiker animasi biasa');
          const fallbackSticker = await videoToSticker(mediaBuffer, { packName, authorName, startSec });
          this.store.getState().setDone(messageId, fallbackSticker, {
            audio: null,
            durationMs: 0,
            notice: 'ℹ️ Gagal membuat stiker bersuara, dikirim sebagai stiker animasi biasa.',
          });
        }
      } catch (error: any) {
        this.log.error({ err: error, chatId, messageId }, 'Gagal memproses stiker bersuara');

        let friendlyMsg = '❌ Terjadi kesalahan saat membuat stiker bersuara. Pastikan format media valid dan coba lagi.';
        if (error?.message?.includes('500 KB') || error?.message?.includes('1MB')) {
          friendlyMsg = '⚠️ Ukuran stiker melebihi batas WhatsApp. Silakan gunakan video dengan durasi lebih singkat.';
        }

        this.store.getState().setError(messageId, friendlyMsg);
      }
    });
  }

  /**
   * Menangani perintah .toimg (mengubah stiker statis WebP kembali ke gambar PNG)
   */
  async handleStickerToImage(context: ParsedCommand): Promise<void> {
    const { chatId, senderId, messageId, media } = context;

    if (!media) {
      this.store.getState().setProcessing(chatId, senderId, messageId);
      this.store.getState().setError(
        messageId,
        '⚠️ Balas stiker statis dengan perintah *.toimg* untuk mengubahnya menjadi gambar!'
      );
      return;
    }

    if (media.isAnimated) {
      this.store.getState().setProcessing(chatId, senderId, messageId);
      this.store.getState().setError(
        messageId,
        '⚠️ Perintah *.toimg* hanya mendukung stiker statis (bukan stiker bergerak).'
      );
      return;
    }

    const mimetype = media.mimetype.toLowerCase();
    if (!mimetype.startsWith('image/')) {
      this.store.getState().setProcessing(chatId, senderId, messageId);
      this.store.getState().setError(
        messageId,
        '⚠️ Harap balas stiker statis atau gambar dengan perintah *.toimg*.'
      );
      return;
    }

    this.store.getState().setProcessing(chatId, senderId, messageId);

    mediaQueue.enqueue(async () => {
      try {
        this.log.info({ chatId, messageId }, 'Mulai mengonversi stiker ke gambar PNG...');
        const mediaBuffer = await media.download();
        const pngBuffer = await stickerToImage(mediaBuffer);
        this.store.getState().setDone(messageId, pngBuffer, { isImageResult: true });
        this.log.info({ chatId, messageId }, 'Berhasil mengonversi stiker ke PNG');
      } catch (error: any) {
        this.log.error({ err: error, chatId, messageId }, 'Gagal mengonversi stiker ke gambar');
        this.store.getState().setError(
          messageId,
          '❌ Gagal mengubah stiker menjadi gambar. Pastikan stiker tidak rusak.'
        );
      }
    });
  }
}

export const stickerViewModel = new StickerViewModel();
