import { downloadMediaMessage, type WAMessage, type proto } from '@whiskeysockets/baileys';

export interface ParsedMedia {
  mimetype: string;
  fileLength?: number;
  seconds?: number;
  isAnimated?: boolean;
  fileName?: string;
  download: () => Promise<Buffer>;
}

export interface ParsedCommand {
  chatId: string;
  senderId: string;
  senderJid?: string;
  participantJid?: string;
  dmJid?: string;
  senderName?: string;
  messageId: string;
  command: string;
  args: string[];
  rawText: string;
  quotedParticipant?: string;
  quotedSenderJid?: string;
  quotedText?: string;
  quotedMessageId?: string;
  quotedMessageType?: string;
  alternateSenderId?: string;
  mentionedJids?: string[];
  isGroup?: boolean;
  isGroupAdmin?: boolean;
  isBotAdmin?: boolean;
  isOwner?: boolean;
  media?: ParsedMedia | null;
}

const EXT_MIME_MAP: Record<string, string> = {
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
  '.mkv': 'video/x-matroska',
  '.mov': 'video/quicktime',
  '.avi': 'video/x-msvideo',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
};

/**
 * Menentukan mimetype yang akurat dari header mimetype atau ekstensi nama file
 * (penting untuk file .webm / .webp yang dikirim sebagai dokumen)
 */
function resolveMimeType(
  rawMime?: string | null,
  fileName?: string | null,
  fallback = ''
): string {
  const mime = (rawMime || '').toLowerCase().trim();
  if (mime && mime !== 'application/octet-stream') {
    return mime;
  }

  if (fileName) {
    const dotIdx = fileName.lastIndexOf('.');
    if (dotIdx !== -1) {
      const ext = fileName.slice(dotIdx).toLowerCase();
      if (EXT_MIME_MAP[ext]) {
        return EXT_MIME_MAP[ext];
      }
    }
  }

  return mime || fallback;
}

/**
 * Mengambil documentMessage baik langsung maupun yang terbungkus documentWithCaptionMessage
 */
function unwrapDocumentMessage(
  msg: proto.IMessage | null | undefined
): proto.Message.IDocumentMessage | null | undefined {
  return msg?.documentMessage || msg?.documentWithCaptionMessage?.message?.documentMessage;
}

function extractContextInfo(message: proto.IMessage | null | undefined) {
  const document = unwrapDocumentMessage(message);
  return (
    message?.extendedTextMessage?.contextInfo ||
    message?.imageMessage?.contextInfo ||
    message?.videoMessage?.contextInfo ||
    message?.audioMessage?.contextInfo ||
    message?.stickerMessage?.contextInfo ||
    document?.contextInfo ||
    message?.documentWithCaptionMessage?.message?.extendedTextMessage?.contextInfo ||
    message?.documentWithCaptionMessage?.message?.imageMessage?.contextInfo ||
    message?.documentWithCaptionMessage?.message?.videoMessage?.contextInfo
  );
}

/**
 * Mengekstrak teks/caption dari berbagai tipe pesan WhatsApp (termasuk dokumen ber-caption)
 */
export function extractMessageText(message: proto.IMessage | null | undefined): string {
  if (!message) return '';

  const doc = unwrapDocumentMessage(message);

  return (
    message.conversation ||
    message.extendedTextMessage?.text ||
    message.imageMessage?.caption ||
    message.videoMessage?.caption ||
    doc?.caption ||
    ''
  ).trim();
}

/**
 * Mengekstrak JID pengirim pesan yang di-reply (jika ada)
 */
export function extractQuotedParticipant(
  message: proto.IMessage | null | undefined
): string | undefined {
  return extractContextInfo(message)?.participant || undefined;
}

export function extractQuotedMessageText(message: proto.IMessage | null | undefined): string {
  return extractMessageText(extractContextInfo(message)?.quotedMessage);
}

export function extractQuotedMessageId(
  message: proto.IMessage | null | undefined
): string | undefined {
  return extractContextInfo(message)?.stanzaId || undefined;
}

export function extractQuotedMessageType(
  message: proto.IMessage | null | undefined
): string | undefined {
  const quoted = extractContextInfo(message)?.quotedMessage;
  if (!quoted) return undefined;
  if (quoted.stickerMessage) return 'stickerMessage';
  if (quoted.imageMessage) return 'imageMessage';
  if (quoted.videoMessage) return 'videoMessage';
  if (quoted.audioMessage) return 'audioMessage';
  if (quoted.documentMessage || quoted.documentWithCaptionMessage) return 'documentMessage';
  if (quoted.extendedTextMessage) return 'extendedTextMessage';
  if (quoted.conversation) return 'conversation';
  return undefined;
}

export function extractMentionedJids(message: proto.IMessage | null | undefined): string[] {
  return extractContextInfo(message)?.mentionedJid || [];
}

/**
 * Mengekstrak ParsedMedia dari sebuah container proto.IMessage
 */
function extractFromContainer(
  container: proto.IMessage,
  buildDownloadMsg: (subMsg: proto.IMessage) => WAMessage
): ParsedMedia | null {
  if (container.imageMessage) {
    const img = container.imageMessage;
    return {
      mimetype: resolveMimeType(img.mimetype, null, 'image/jpeg'),
      fileLength: Number(img.fileLength || 0),
      isAnimated: false,
      download: async () =>
        (await downloadMediaMessage(buildDownloadMsg({ imageMessage: img }), 'buffer', {})) as Buffer,
    };
  }

  if (container.videoMessage) {
    const vid = container.videoMessage;
    return {
      mimetype: resolveMimeType(vid.mimetype, null, 'video/mp4'),
      fileLength: Number(vid.fileLength || 0),
      seconds: Number(vid.seconds || 0),
      isAnimated: Boolean(vid.gifPlayback),
      download: async () =>
        (await downloadMediaMessage(buildDownloadMsg({ videoMessage: vid }), 'buffer', {})) as Buffer,
    };
  }

  if (container.audioMessage) {
    const aud = container.audioMessage;
    return {
      mimetype: resolveMimeType(aud.mimetype, null, 'audio/mp4'),
      fileLength: Number(aud.fileLength || 0),
      seconds: Number(aud.seconds || 0),
      isAnimated: false,
      download: async () =>
        (await downloadMediaMessage(buildDownloadMsg({ audioMessage: aud }), 'buffer', {})) as Buffer,
    };
  }

  if (container.stickerMessage) {
    const stk = container.stickerMessage;
    return {
      mimetype: resolveMimeType(stk.mimetype, null, 'image/webp'),
      fileLength: Number(stk.fileLength || 0),
      isAnimated: Boolean(stk.isAnimated),
      download: async () =>
        (await downloadMediaMessage(buildDownloadMsg({ stickerMessage: stk }), 'buffer', {})) as Buffer,
    };
  }

  const doc = unwrapDocumentMessage(container);
  if (doc) {
    const fileName = doc.fileName || undefined;
    const mimetype = resolveMimeType(doc.mimetype, fileName, 'application/octet-stream');
    return {
      mimetype,
      fileLength: Number(doc.fileLength || 0),
      fileName,
      isAnimated: mimetype === 'image/gif',
      download: async () =>
        (await downloadMediaMessage(buildDownloadMsg({ documentMessage: doc }), 'buffer', {})) as Buffer,
    };
  }

  return null;
}

/**
 * Mengekstrak info media (langsung atau dari pesan yang dibalas / quoted)
 */
export function extractMediaInfo(fullMsg: WAMessage): ParsedMedia | null {
  const msg = fullMsg.message;
  if (!msg) return null;

  // 1. Cek media langsung di pesan
  const directMedia = extractFromContainer(msg, () => fullMsg);
  if (directMedia) return directMedia;

  // 2. Cek media dari pesan yang dibalas (quoted message)
  const quoted = msg.extendedTextMessage?.contextInfo?.quotedMessage;
  if (quoted) {
    return extractFromContainer(quoted, (subMsg) => ({
      key: {
        remoteJid: fullMsg.key.remoteJid,
        id: fullMsg.message?.extendedTextMessage?.contextInfo?.stanzaId || '',
        participant: fullMsg.message?.extendedTextMessage?.contextInfo?.participant || undefined,
      },
      message: subMsg,
    } as WAMessage));
  }

  return null;
}
