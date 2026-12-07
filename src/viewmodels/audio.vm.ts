import { config } from '../config/index.js';
import { audioStore, type AudioStore } from '../stores/audio.store.js';
import { videoToMp3, audioToVoiceNote } from '../models/audio.service.js';
import type { AudioEffect, AudioOptions } from '../models/types.js';
import { mediaQueue } from '../utils/queue.js';
import { parseTimeToken } from '../utils/time-parser.js';
import { logger as defaultLogger } from '../utils/logger.js';
import type { ParsedCommand } from '../utils/message-extractor.js';

const VALID_EFFECTS = new Set<AudioEffect>(['bass', 'chipmunk', 'lambat', 'robot']);

function parseAudioArgs(args: string[]): AudioOptions {
  let effect: AudioEffect | undefined;
  let startSec: number | undefined;
  let durationSec: number | undefined;

  for (const raw of args) {
    const token = raw.trim().toLowerCase();
    if (!token) continue;
    if (VALID_EFFECTS.has(token as AudioEffect)) {
      effect = token as AudioEffect;
      continue;
    }
    const parsedTime = parseTimeToken(token);
    if (parsedTime !== undefined) {
      if (startSec === undefined) {
        startSec = parsedTime;
      } else if (durationSec === undefined) {
        durationSec = parsedTime;
      }
    }
  }

  return { effect, startSec, durationSec };
}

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

    // 4. Parse opsi efek/potong dan update store ke status processing
    const audioOpts = parseAudioArgs(context.args);
    this.store.getState().setProcessing(chatId, senderId, messageId, isVoiceNote);

    // 5. Masukkan tugas ke antrean media tunggal
    mediaQueue.enqueue(async () => {
      try {
        this.log.info({ chatId, messageId, isVoiceNote, ...audioOpts }, 'Mulai mendownload dan memproses audio...');
        const mediaBuffer = await media.download();

        let resultBuffer: Buffer;
        if (isVoiceNote) {
          resultBuffer = await audioToVoiceNote(mediaBuffer, audioOpts);
        } else {
          resultBuffer = await videoToMp3(mediaBuffer, audioOpts);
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
