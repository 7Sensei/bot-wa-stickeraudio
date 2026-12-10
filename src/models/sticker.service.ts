import ffmpeg from 'fluent-ffmpeg';
import fs from 'fs/promises';
import webp from 'node-webpmux';
import { config } from '../config/index.js';
import { writeTempFile, createTempFilePath, deleteTempFile } from '../utils/temp-file.js';
import { logger } from '../utils/logger.js';
import type { StickerOptions, SoundStickerResult } from './types.js';
import { videoToStickerAudio } from './audio.service.js';

/**
 * Informasi struktur file WebP
 */
export interface WebpInfo {
  width: number;
  height: number;
  animated: boolean;
  frames: number;
  durationMs: number;
}

/**
 * Membaca blok RIFF WebP untuk mendapatkan dimensi, frame, dan durasi dalam milidetik
 */
export function inspectWebp(data: Buffer): WebpInfo {
  if (data.length < 20 || data.toString('ascii', 0, 4) !== 'RIFF' || data.toString('ascii', 8, 12) !== 'WEBP') {
    throw new Error('Bukan file WebP yang valid.');
  }

  let offset = 12;
  let width = 0;
  let height = 0;
  let animated = false;
  let frames = 0;
  let durationMs = 0;

  while (offset + 8 <= data.length) {
    const type = data.toString('ascii', offset, offset + 4);
    const size = data.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (body + size > data.length) break;

    if (type === 'VP8X') {
      animated = (data[body]! & 0x02) !== 0;
      width = data.readUIntLE(body + 4, 3) + 1;
      height = data.readUIntLE(body + 7, 3) + 1;
    } else if (type === 'ANMF') {
      frames++;
      durationMs += data.readUIntLE(body + 12, 3);
    } else if ((type === 'VP8 ' || type === 'VP8L') && !width) {
      if (type === 'VP8L') {
        const bits = data.readUInt32LE(body + 1);
        width = (bits & 0x3fff) + 1;
        height = ((bits >> 14) & 0x3fff) + 1;
      } else {
        width = data.readUInt16LE(body + 6) & 0x3fff;
        height = data.readUInt16LE(body + 8) & 0x3fff;
      }
      frames = 1;
    }
    offset = body + size + (size % 2);
  }

  if (!animated && !frames) frames = 1;
  return { width, height, animated, frames, durationMs };
}

/**
 * Mendapatkan durasi video dalam detik menggunakan ffprobe
 */
export async function getVideoDuration(filePath: string): Promise<number | null> {
  return new Promise((resolve) => {
    ffmpeg.ffprobe(filePath, (err, metadata) => {
      if (err || !metadata?.format?.duration) {
        resolve(null);
        return;
      }
      const dur = Number(metadata.format.duration);
      resolve(Number.isFinite(dur) && dur > 0 ? dur : null);
    });
  });
}

/**
 * Membuat buffer EXIF metadata untuk stiker WhatsApp
 * (Format TIFF LE dengan tag 0x5741 'WA')
 */
export function createStickerExif(packName: string, authorName: string, categories: string[] = ['✨']): Buffer {
  const json = {
    'sticker-pack-id': `bot-termux-${Date.now()}`,
    'sticker-pack-name': packName,
    'sticker-pack-publisher': authorName,
    'emojis': categories,
  };

  const jsonBuf = Buffer.from(JSON.stringify(json), 'utf-8');

  // Header TIFF Little-Endian (8 byte)
  const tiffHeader = Buffer.from([0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00]);
  // Jumlah entri tag IFD (1 tag)
  const ifdCount = Buffer.from([0x01, 0x00]);

  // Entri Tag (12 byte): Tag 0x5741, Tipe 7 (UNDEFINED), Panjang JSON, Offset (26 byte)
  const tag = Buffer.alloc(12);
  tag.writeUInt16LE(0x5741, 0); // Tag 'WA'
  tag.writeUInt16LE(0x0007, 2); // Tipe UNDEFINED
  tag.writeUInt32LE(jsonBuf.length, 4); // Panjang data
  tag.writeUInt32LE(26, 8); // Offset dari awal TIFF ke payload JSON

  // Offset ke IFD berikutnya (4 byte 0x00)
  const nextIfd = Buffer.alloc(4, 0);

  return Buffer.concat([tiffHeader, ifdCount, tag, nextIfd, jsonBuf]);
}

export interface StickerExifMetadata {
  packName?: string;
  publisher?: string;
  emojis?: string[];
}

export function parseStickerExifMetadata(exif: Uint8Array): StickerExifMetadata | null {
  const raw = Buffer.from(exif).toString('utf8');
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end < start) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;

  const metadata = parsed as Record<string, unknown>;
  const packName = typeof metadata['sticker-pack-name'] === 'string'
    ? metadata['sticker-pack-name']
    : undefined;
  const publisher = typeof metadata['sticker-pack-publisher'] === 'string'
    ? metadata['sticker-pack-publisher']
    : undefined;
  const emojis = Array.isArray(metadata.emojis)
    ? metadata.emojis.filter((emoji): emoji is string => typeof emoji === 'string')
    : undefined;
  if (!packName && !publisher && !emojis?.length) return null;
  return { packName, publisher, emojis };
}

export async function readStickerExifMetadata(input: Buffer): Promise<StickerExifMetadata | null> {
  const image = new webp.Image();
  await image.load(input);
  return image.exif ? parseStickerExifMetadata(image.exif) : null;
}

/**
 * Menyisipkan metadata EXIF (packname & author) ke dalam file WebP murni
 */
export async function embedStickerExif(
  webpBuffer: Buffer,
  packName: string = config.stickerPackName,
  authorName: string = config.stickerAuthorName,
  categories: string[] = ['✨']
): Promise<Buffer> {
  const exif = createStickerExif(packName, authorName, categories);
  const img = new webp.Image();
  await img.load(webpBuffer);
  img.exif = exif;
  return await img.save(null);
}

/**
 * Memeriksa apakah buffer merupakan file WebP yang valid (header RIFF....WEBP)
 */
function isWebpBuffer(data: Buffer): boolean {
  return (
    data.length >= 20 &&
    data.toString('ascii', 0, 4) === 'RIFF' &&
    data.toString('ascii', 8, 12) === 'WEBP'
  );
}

function buildStickerFilter(size: number, fps: number, crop?: boolean): string {
  const scalePart = crop
    ? `scale=${size}:${size}:force_original_aspect_ratio=increase,crop=${size}:${size}`
    : `scale=${size}:${size}:force_original_aspect_ratio=decrease,pad=${size}:${size}:(${size}-iw)/2:(${size}-ih)/2:color=0x00000000`;
  return `fps=${fps},${scalePart}`;
}

/**
 * Mengonversi stiker WebP statis menjadi gambar PNG
 */
export async function stickerToImage(input: Buffer | string): Promise<Buffer> {
  let inputPath = '';
  let needDeleteInput = false;
  const outputPath = createTempFilePath('png');

  try {
    if (Buffer.isBuffer(input)) {
      inputPath = await writeTempFile(input, 'sticker_in');
      needDeleteInput = true;
    } else {
      inputPath = input;
    }

    await new Promise<void>((resolve, reject) => {
      ffmpeg(inputPath)
        .outputOptions(['-frames:v', '1'])
        .output(outputPath)
        .on('end', () => resolve())
        .on('error', (err) => reject(err))
        .run();
    });

    return await fs.readFile(outputPath);
  } catch (error) {
    logger.error({ err: error }, 'Gagal mengonversi stiker ke gambar PNG');
    throw error;
  } finally {
    if (needDeleteInput) await deleteTempFile(inputPath);
    await deleteTempFile(outputPath);
  }
}

/**
 * Mengonversi gambar menjadi WebP Stiker 512x512 menggunakan ffmpeg
 */
export async function imageToSticker(
  input: Buffer | string,
  options?: StickerOptions
): Promise<Buffer> {
  // Jika input berupa WebP animasi (misal dikirim sebagai dokumen .webp), alihkan ke videoToSticker
  if (Buffer.isBuffer(input) && isWebpBuffer(input)) {
    try {
      const info = inspectWebp(input);
      if (info.animated) {
        return await videoToSticker(input, options);
      }
    } catch {
      // Lanjutkan ke konversi ffmpeg standar jika inspeksi gagal
    }
  }

  let inputPath = '';
  let needDeleteInput = false;
  const outputPath = createTempFilePath('webp');

  try {
    if (Buffer.isBuffer(input)) {
      inputPath = await writeTempFile(input, 'img_input');
      needDeleteInput = true;
    } else {
      inputPath = input;
    }

    await new Promise<void>((resolve, reject) => {
      ffmpeg(inputPath)
        .outputOptions([
          '-vcodec', 'libwebp',
          '-vf', buildStickerFilter(512, 15, options?.crop),
          '-lossless', '0',
          '-qscale', '75',
          '-preset', 'default',
          '-an',
        ])
        .output(outputPath)
        .on('end', () => resolve())
        .on('error', (err) => reject(err))
        .run();
    });

    const webpBuffer = await fs.readFile(outputPath);
    const finalBuffer = await embedStickerExif(
      webpBuffer,
      options?.packName || config.stickerPackName,
      options?.authorName || config.stickerAuthorName,
      options?.categories
    );

    return finalBuffer;
  } catch (error) {
    logger.error({ err: error }, 'Gagal mengonversi gambar ke stiker');
    throw error;
  } finally {
    if (needDeleteInput) await deleteTempFile(inputPath);
    await deleteTempFile(outputPath);
  }
}

interface AnimatedWebpStep {
  size: number;
  fps: number;
  qscale: number;
  compressionLevel: number;
}

const STICKER_LADDER: AnimatedWebpStep[] = [
  { size: 512, fps: 12, qscale: 45, compressionLevel: 4 },
  { size: 384, fps: 10, qscale: 35, compressionLevel: 5 },
  { size: 320, fps: 8, qscale: 28, compressionLevel: 5 },
  { size: 256, fps: 6, qscale: 20, compressionLevel: 6 },
];

const SOUND_STICKER_LADDER: AnimatedWebpStep[] = [
  { size: 512, fps: 15, qscale: 55, compressionLevel: 4 },
  { size: 512, fps: 12, qscale: 45, compressionLevel: 4 },
  { size: 384, fps: 10, qscale: 35, compressionLevel: 5 },
  { size: 320, fps: 8, qscale: 28, compressionLevel: 5 },
  { size: 256, fps: 6, qscale: 22, compressionLevel: 6 },
  { size: 224, fps: 5, qscale: 18, compressionLevel: 6 },
];

/**
 * Mengonversi video menjadi WebP animasi menggunakan ladder adaptif
 * (menurunkan resolusi, fps, qscale, serta menaikkan compression_level bertahap)
 * hingga ukuran akhir (termasuk EXIF) muat di bawah batas byte yang ditentukan.
 */
async function encodeAnimatedWebpWithLadder(
  inputPath: string,
  clipSeconds: number,
  maxFinalBytes: number,
  ladder: AnimatedWebpStep[],
  startIndex = 0,
  options?: StickerOptions
): Promise<Buffer | null> {
  const METADATA_RESERVE = 2_000;
  const targetLimit = maxFinalBytes - METADATA_RESERVE;
  const outputPath = createTempFilePath('webp');

  try {
    for (let i = startIndex; i < ladder.length; i++) {
      const step = ladder[i]!;
      await new Promise<void>((resolve, reject) => {
        const cmd = ffmpeg(inputPath);
        if (options?.startSec && options.startSec > 0) {
          cmd.setStartTime(options.startSec);
        }
        cmd
          .duration(clipSeconds)
          .outputOptions([
            '-vcodec', 'libwebp',
            '-vf', buildStickerFilter(step.size, step.fps, options?.crop),
            '-loop', '0',
            '-lossless', '0',
            '-qscale', String(step.qscale),
            '-compression_level', String(step.compressionLevel),
            '-preset', 'default',
            '-an',
          ])
          .output(outputPath)
          .on('end', () => resolve())
          .on('error', (err) => reject(err))
          .run();
      });

      const webpBuffer = await fs.readFile(outputPath);

      if (webpBuffer.length <= targetLimit) {
        const withExif = await embedStickerExif(
          webpBuffer,
          options?.packName || config.stickerPackName,
          options?.authorName || config.stickerAuthorName,
          options?.categories
        );

        if (withExif.length <= maxFinalBytes) {
          logger.debug(
            { size: step.size, fps: step.fps, qscale: step.qscale, bytes: withExif.length },
            'Berhasil mengompresi stiker animasi'
          );
          return withExif;
        }
      }
    }
    return null;
  } finally {
    await deleteTempFile(outputPath);
  }
}

/**
 * Mengonversi video atau GIF menjadi WebP Stiker animasi
 * Dibatasi maksimal 10 detik dan menggunakan ladder adaptif agar ukuran < 1MB untuk WhatsApp
 */
export async function videoToSticker(
  input: Buffer | string,
  options?: StickerOptions
): Promise<Buffer> {
  let inputPath = '';
  let needDeleteInput = false;

  try {
    if (Buffer.isBuffer(input)) {
      inputPath = await writeTempFile(input, 'vid_input');
      needDeleteInput = true;
    } else {
      inputPath = input;
    }

    const maxDuration = config.maxStickerVideoDurationSec;
    const videoDuration = await getVideoDuration(inputPath);
    const startSec = options?.startSec && options.startSec > 0 ? options.startSec : 0;
    const available = videoDuration ? Math.max(1, videoDuration - startSec) : maxDuration;
    const clipSeconds = Math.min(maxDuration, available);

    const finalBuffer = await encodeAnimatedWebpWithLadder(
      inputPath,
      clipSeconds,
      1024 * 1024,
      STICKER_LADDER,
      0,
      options
    );

    if (!finalBuffer) {
      throw new Error('Ukuran stiker animasi melebihi batas 1MB WhatsApp');
    }

    return finalBuffer;
  } catch (error) {
    // Beberapa build ffmpeg tidak mendukung decode animated WebP;
    // jika input sudah berupa WebP <= 1MB, sisipkan EXIF langsung sebagai fallback
    if (Buffer.isBuffer(input) && isWebpBuffer(input) && input.length <= 1024 * 1024) {
      logger.warn({ err: error }, 'FFmpeg gagal decode WebP animasi, menggunakan buffer WebP asli dengan EXIF baru');
      return await embedStickerExif(
        input,
        options?.packName || config.stickerPackName,
        options?.authorName || config.stickerAuthorName,
        options?.categories
      );
    }
    logger.error({ err: error }, 'Gagal mengonversi video ke stiker animasi');
    throw error;
  } finally {
    if (needDeleteInput) await deleteTempFile(inputPath);
  }
}

/**
 * Mengonversi video menjadi Stiker Bersuara (Sound Sticker):
 * - Menghasilkan WebP animasi yang ukurannya di bawah batas 500 KB
 * - Menerapkan ladder kualitas + resolusi adaptif (dimulai sesuai durasi video) hingga muat
 * - Mengekstrak audio Ogg Opus durasi sama persis
 * - Menghitung durationMs
 */
export async function videoToSoundSticker(
  input: Buffer | string,
  options?: StickerOptions
): Promise<SoundStickerResult> {
  let inputPath = '';
  let needDeleteInput = false;

  try {
    if (Buffer.isBuffer(input)) {
      inputPath = await writeTempFile(input, 'sound_sticker_in');
      needDeleteInput = true;
    } else {
      inputPath = input;
    }

    // 1. Tentukan durasi klip maksimal (sesuai config, default maks 10 detik)
    const videoDuration = await getVideoDuration(inputPath);
    const maxAllowed = config.maxStickerVideoDurationSec;
    const startSec = options?.startSec && options.startSec > 0 ? options.startSec : 0;
    const available = videoDuration ? Math.max(1, videoDuration - startSec) : maxAllowed;
    const clipSeconds = Math.min(maxAllowed, available);

    // 2. Ekstrak audio terlebih dahulu secara bersamaan
    const audio = await videoToStickerAudio(inputPath, clipSeconds, startSec);
    const hasAudio = audio !== null;

    // 3. Pilih titik awal ladder berdasarkan durasi agar tidak membuang waktu di Termux
    //    > 7 detik: langsung mulai di 384px; > 4 detik: mulai di 512px fps 12; <= 4 detik: mulai dari atas
    let startIndex = 0;
    if (clipSeconds > 7) {
      startIndex = 2;
    } else if (clipSeconds > 4) {
      startIndex = 1;
    }

    const finalSticker = await encodeAnimatedWebpWithLadder(
      inputPath,
      clipSeconds,
      500_000,
      SOUND_STICKER_LADDER,
      startIndex,
      options
    );

    if (!finalSticker) {
      throw new Error('Tidak dapat mengompresi stiker animasi di bawah batas 500 KB. Coba gunakan video dengan durasi lebih singkat.');
    }

    // 4. Hitung durationMs dari WebP hasil inspeksi
    let durationMs = 0;
    try {
      const info = inspectWebp(finalSticker);
      durationMs = info.durationMs;
    } catch {
      durationMs = Math.round(clipSeconds * 1000);
    }
    if (!durationMs) {
      durationMs = Math.round(clipSeconds * 1000);
    }

    return {
      sticker: finalSticker,
      audio,
      durationMs,
      hasAudio,
    };
  } catch (error) {
    logger.error({ err: error }, 'Gagal memproses video ke stiker bersuara');
    throw error;
  } finally {
    if (needDeleteInput) await deleteTempFile(inputPath);
  }
}
