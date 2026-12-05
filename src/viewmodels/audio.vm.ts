import { config } from '../config/index.js';
import { audioStore, type AudioStore } from '../stores/audio.store.js';
import { videoToMp3, audioToVoiceNote } from '../models/audio.service.js';
import { mediaQueue } from '../utils/queue.js';
import { logger as defaultLogger } from '../utils/logger.js';
import type { ParsedCommand } from '../utils/message-extractor.js';

export class AudioViewModel {
  constructor(
    private readonly store: AudioStore = audioStore,
    private readonly log = defaultLogger
  ) {}
  /**
   * Menangani perintah .audio (konversi ke MP3) dan .vn (konversi ke Voice Note OGG Opus)
   * State dikunci per messageId sehingga banyak perintah dari chat/grup yang sama
   * tidak saling menimpa. Balasan tetap dikirim ke chatId yang benar via store.
   */
  async handleAudio(context: ParsedCommand, isVoiceNote: boolean): Promise<void> {
    const { chatId, senderId, messageId, media } = context;

    // 1. Validasi keberadaan media
    if (!media) {
      this.store.getState().setProcessing(chatId, senderId, messageId, isVoiceNote);
      this.store.getState().setError(
        messageId,
        isVoiceNote
          ? '⚠️ Kirim audio/video atau balas pesan audio dengan perintah *.vn* untuk mengubahnya ke Voice Note!'
          : '⚠️ Kirim video atau balas video dengan perintah *.audio* untuk mengubahnya menjadi MP3!'
      );
      return;
    }

    const mimetype = media.mimetype.toLowerCase();
    const isAudio = mimetype.startsWith('audio/');
    const isVideo = mimetype.startsWith('video/');

    // 2. Validasi tipe media
    if (!isAudio && !isVideo) {
      this.store.getState().setProcessing(chatId, senderId, messageId, isVoiceNote);
      this.store.getState().setError(
        messageId,
        '⚠️ Format media tidak didukung! Harap kirim atau balas file video atau audio.'
      );
      return;
    }

    // 3. Validasi ukuran file
    const maxAllowedMB = isVoiceNote ? config.maxAudioSizeMB : config.maxVideoSizeMB;
    if (media.fileLength && media.fileLength > maxAllowedMB * 1024 * 1024) {
      this.store.getState().setProcessing(chatId, senderId, messageId, isVoiceNote);
      this.store.getState().setError(
        messageId,
        `⚠️ Ukuran file terlalu besar! Maksimal ukuran yang diizinkan adalah ${maxAllowedMB}MB.`
      );
      return;
    }

    // 4. Update store ke status processing (kunci: messageId)
    this.store.getState().setProcessing(chatId, senderId, messageId, isVoiceNote);

    // 5. Masukkan tugas ke antrean media tunggal
    mediaQueue.enqueue(async () => {
      try {
        this.log.info({ chatId, messageId, isVoiceNote }, 'Mulai mendownload dan memproses audio...');
        const mediaBuffer = await media.download();

        let resultBuffer: Buffer;
        if (isVoiceNote) {
          resultBuffer = await audioToVoiceNote(mediaBuffer);
        } else {
          resultBuffer = await videoToMp3(mediaBuffer);
        }

        // 6. Update store ke status done (kunci: messageId)
        this.store.getState().setDone(messageId, resultBuffer);
        this.log.info({ chatId, messageId, isVoiceNote }, 'Berhasil memproses audio');
      } catch (error: any) {
        this.log.error({ err: error, chatId, messageId }, 'Gagal memproses konversi audio');
        this.store.getState().setError(
          messageId,
          '❌ Terjadi kesalahan saat memproses audio. Pastikan file media tidak rusak.'
        );
      }
    });
  }
}

export const audioViewModel = new AudioViewModel();
