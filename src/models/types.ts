export type JobStatus = 'idle' | 'processing' | 'done' | 'error';

export interface StickerOptions {
  packName?: string;
  authorName?: string;
  categories?: string[];
  crop?: boolean;
  startSec?: number;
}

export type AudioEffect = 'bass' | 'chipmunk' | 'lambat' | 'robot';

export interface AudioOptions {
  effect?: AudioEffect;
  startSec?: number;
  durationSec?: number;
}

export interface SoundStickerResult {
  sticker: Buffer;
  audio: Buffer | null;
  durationMs: number;
  hasAudio: boolean;
}

export interface MediaJob {
  id: string;
  chatId: string;
  senderId: string;
  messageId: string;
  type: 'sticker' | 'audio' | 'vn';
  status: JobStatus;
  inputBuffer?: Buffer;
  inputMime?: string;
  result?: Buffer;
  error?: string;
  createdAt: number;
}

export interface FeatureState {
  status: JobStatus;
  currentJobId: string | null;
  result: Buffer | null;
  error: string | null;
}
