import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestWaWebVersion,
  fetchLatestBaileysVersion,
  type WAMessage,
} from '@whiskeysockets/baileys';
import pino from 'pino';
import { config } from '../config/index.js';
import { logger as rootLogger } from '../utils/logger.js';
import {
  extractMessageText,
  extractMediaInfo,
  extractQuotedParticipant,
  extractQuotedMessageText,
  extractQuotedMessageId,
  extractQuotedMessageType,
  extractMentionedJids,
  type ParsedCommand,
} from '../utils/message-extractor.js';
import { createSessionRuntime, type SessionRuntime } from '../views/session-runtime.js';
import { resolveSessionDir } from './session.repository.js';
import type { SessionStatus } from '../stores/session.store.js';
import { normalizeSettingsJid } from './settings.repository.js';
import { FastPathQueue } from '../utils/fast-path-queue.js';
import { commandPluginManager } from '../plugins/plugin-manager.js';

export interface WhatsAppConnectionOptions {
  sessionId: string;
  phone?: string;
  requestPairing?: boolean;
  onStatusChange: (
    status: SessionStatus,
    extra?: { pairingCode?: string; lastConnectedAt?: number; error?: string }
  ) => void;
}

export interface WhatsAppConnectionHandle {
  sessionId: string;
  start: () => Promise<void>;
  stop: () => Promise<void>;
}

/**
 * Mengambil versi WhatsApp Web terbaru secara dinamis untuk mencegah error 405
 */
async function resolveWaVersion(log: typeof rootLogger): Promise<[number, number, number] | undefined> {
  try {
    const waWeb = await fetchLatestWaWebVersion({});
    if (waWeb?.version) {
      log.info({ version: waWeb.version, source: 'wa-web' }, 'Menggunakan versi WhatsApp Web terbaru');
      return waWeb.version;
    }
  } catch (err) {
    log.warn({ err }, 'Gagal mengambil versi WA Web langsung, mencoba fallback ke Baileys');
  }

  try {
    const baileysVer = await fetchLatestBaileysVersion();
    if (baileysVer?.version) {
      log.info({ version: baileysVer.version, source: 'baileys' }, 'Menggunakan versi Baileys terbaru');
      return baileysVer.version;
    }
  } catch (err) {
    log.warn({ err }, 'Gagal mengambil versi terbaru Baileys, memakai versi bawaan');
  }

  return undefined;
}

/**
 * Pembungkus koneksi Baileys per sesi.
 * Menangani pairing code, reconnect otomatis dengan backoff, dan pipeline pesan terisolasi.
 */
export function createWhatsAppConnection(
  options: WhatsAppConnectionOptions
): WhatsAppConnectionHandle {
  const { sessionId, phone, requestPairing, onStatusChange } = options;
  const log = rootLogger.child({ session: sessionId });
  const authDir = resolveSessionDir(sessionId);

  let sock: ReturnType<typeof makeWASocket> | null = null;
  let runtime: SessionRuntime | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let pairingTimer: ReturnType<typeof setTimeout> | null = null;
  const inboundQueue = new FastPathQueue(4, 1000);
  let stopped = false;
  let recentCloseTimestamps: number[] = [];

  const clearTimers = () => {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (pairingTimer) {
      clearTimeout(pairingTimer);
      pairingTimer = null;
    }
  };

  const connect = async (): Promise<void> => {
    if (stopped) return;

    await commandPluginManager.start();
    onStatusChange('connecting');
    log.info('Memulai koneksi sesi WhatsApp...');

    const { state, saveCreds } = await useMultiFileAuthState(authDir);
    const version = await resolveWaVersion(log as unknown as typeof rootLogger);

    if (stopped) return;

    // Pastikan runtime lama dilepas sebelum membuat socket baru (saat reconnect)
    if (runtime) {
      runtime.dispose();
    }
    runtime = createSessionRuntime(sessionId, log as unknown as typeof rootLogger);

    sock = makeWASocket({
      auth: state,
      version,
      logger: pino({ level: 'silent' }),
      printQRInTerminal: false,
      browser: ['Ubuntu', 'Chrome', '20.0.04'],
      syncFullHistory: false,
      generateHighQualityLinkPreview: false,
    });

    sock.ev.on('creds.update', saveCreds);
    runtime.bindSocket(sock);
    const connectionSock = sock;
    const connectionRuntime = runtime;

    connectionSock.ev.on('group-participants.update', async (update) => {
      if (
        stopped ||
        runtime !== connectionRuntime ||
        (update.action !== 'add' && update.action !== 'remove')
      ) return;
      try {
        if (!await connectionRuntime.settingsVM.isWelcomeEnabled(update.id)) return;
        const metadata = await connectionSock.groupMetadata(update.id);
        for (const participant of update.participants) {
          const number = participant.id;
          const text = update.action === 'add'
            ? `👋 Selamat datang @${number.split('@')[0]} di *${metadata.subject}*!`
            : `👋 @${number.split('@')[0]} telah meninggalkan *${metadata.subject}*.`;
          await connectionRuntime.whatsAppView.sendMenu(update.id, text, undefined, [number]);
        }
      } catch (err) {
        log.error({ err, groupId: update.id, action: update.action }, 'Gagal mengirim pesan welcome/goodbye');
      }
    });

    // Alur Pairing Code jika belum terdaftar
    if (!sock.authState.creds.registered) {
      if (!requestPairing || !phone) {
        onStatusChange('error', {
          error: 'Sesi belum tertaut atau kredensial tidak lengkap.',
        });
        log.error('Sesi belum memiliki kredensial terdaftar');
        return;
      }

      pairingTimer = setTimeout(async () => {
        if (stopped || !sock) return;
        try {
          const code = await sock.requestPairingCode(phone);
          const formattedCode = code?.match(/.{1,4}/g)?.join('-') || code;
          onStatusChange('pairing', { pairingCode: formattedCode });
          log.info('Kode pairing berhasil dibuat');
        } catch (err) {
          log.error({ err }, 'Gagal meminta kode pairing dari WhatsApp');
          onStatusChange('error', { error: 'Gagal meminta kode pairing dari WhatsApp' });
        }
      }, 3000);
    }

    // Pembaruan status koneksi & reconnect otomatis
    sock.ev.on('connection.update', (update) => {
      if (stopped) return;
      const { connection, lastDisconnect } = update;

      if (connection === 'close') {
        connectionRuntime.whatsAppView.stopAutoSholatScheduler();
        clearTimers();
        const statusCode = (lastDisconnect?.error as any)?.output?.statusCode;

        if (statusCode === DisconnectReason.connectionReplaced) {
          log.warn({ statusCode }, 'Sesi digantikan oleh perangkat atau proses lain dengan nomor yang sama');
          onStatusChange('error', {
            error: 'Sesi digantikan: nomor ini sedang terhubung di perangkat/proses lain',
          });
          runtime?.dispose();
          runtime = null;
          return;
        }

        if (statusCode === DisconnectReason.loggedOut) {
          log.error('Perangkat telah Keluar (Logged Out).');
          onStatusChange('logged-out');
          runtime?.dispose();
          runtime = null;
          return;
        }

        const now = Date.now();
        recentCloseTimestamps = recentCloseTimestamps.filter((t) => now - t <= 60_000);
        recentCloseTimestamps.push(now);

        if (recentCloseTimestamps.length > 5) {
          log.error(
            { statusCode, failures: recentCloseTimestamps.length },
            'Koneksi gagal berulang kali (>5 kali dalam 60 detik), menghentikan reconnect otomatis'
          );
          onStatusChange('error', {
            error: 'Koneksi gagal berulang kali (>5 kali dalam 60 detik)',
          });
          runtime?.dispose();
          runtime = null;
          return;
        }

        log.warn({ statusCode, shouldReconnect: true }, 'Koneksi WhatsApp tertutup');
        onStatusChange('connecting');
        if (statusCode === 405) {
          log.warn(
            'Error 405: Koneksi ditolak server WhatsApp (sesi/versi WA Web kedaluwarsa).'
          );
        }
        const delayMs = (statusCode === 405 ? 10000 : 3000) + Math.floor(Math.random() * 1500);
        log.info(`Menyambung ulang ke WhatsApp dalam ${delayMs / 1000} detik...`);
        reconnectTimer = setTimeout(() => {
          connect().catch((err) => {
            log.error({ err }, 'Gagal menyambung ulang sesi WhatsApp');
            onStatusChange('error', { error: 'Gagal menyambung ulang sesi' });
          });
        }, delayMs);
      } else if (connection === 'open') {
        connectionRuntime.whatsAppView.startAutoSholatScheduler();
        recentCloseTimestamps = [];
        const now = Date.now();
        onStatusChange('connected', { lastConnectedAt: now });
        log.info('✅ SESI WHATSAPP BERHASIL TERHUBUNG!');
      }
    });

    const processIncomingMessage = async (msg: WAMessage, rawText: string): Promise<void> => {
      if (stopped || runtime !== connectionRuntime || !msg.message) return;

      const chatId = msg.key.remoteJid || '';
      const senderId = msg.key.participantAlt ?? msg.key.participant ?? msg.key.remoteJid ?? '';
      const participantJid = msg.key.participant ?? msg.key.remoteJid ?? '';
      const dmCandidate = participantJid.endsWith('@lid')
        ? msg.key.participantAlt
        : participantJid;
      const dmJid = dmCandidate?.endsWith('@s.whatsapp.net') ? dmCandidate : undefined;
      const alternateSenderId = msg.key.participantAlt
        ? msg.key.participant ?? undefined
        : undefined;
      const messageId = msg.key.id || '';

      try {
        if (!rawText.startsWith(config.prefix)) {
          if (config.allowedChats.length > 0 && !config.allowedChats.includes(chatId)) return;
          if (chatId.endsWith('@g.us') && /^(ikut|join)$/i.test(rawText.trim())) {
            const joinResult = await connectionRuntime.router.route({
              chatId,
              senderId,
              senderJid: senderId,
              participantJid,
              dmJid,
              senderName: msg.pushName || undefined,
              messageId,
              command: '',
              args: [],
              rawText,
              isGroup: true,
            });
            if (joinResult.handled) {
              connectionRuntime.whatsAppView.rememberMessage(msg);
              if (joinResult.isMenu && joinResult.menuText) {
                await connectionRuntime.whatsAppView.sendMenu(
                  chatId,
                  joinResult.menuText,
                  messageId,
                  joinResult.mentions
                );
              }
              return;
            }
          }
          const gameJudgement = connectionRuntime.gameVM.judgeText({
            chatId,
            senderJid: senderId,
            text: rawText,
          });
          if (gameJudgement) {
            connectionRuntime.whatsAppView.rememberMessage(msg);
            await connectionRuntime.whatsAppView.sendMenu(
              chatId,
              gameJudgement.text,
              messageId,
              gameJudgement.mentions
            );
            return;
          }
          const judgement = connectionRuntime.ivanVM.judge({
            chatId,
            senderJid: senderId,
            text: rawText,
          });
          if (!judgement) return;

          connectionRuntime.whatsAppView.rememberMessage(msg);
          await connectionRuntime.whatsAppView.sendMenu(
            chatId,
            judgement.text,
            messageId,
            judgement.mentions
          );
          return;
        }

        const rawCommand =
          rawText.slice(config.prefix.length).trim().split(/\s+/)[0]?.toLowerCase() || '';
        if (
          config.allowedChats.length > 0 &&
          rawCommand !== 'id' &&
          !config.allowedChats.includes(chatId)
        ) {
          log.debug({ chatId, rawCommand }, 'Pesan dari chat tidak terotorisasi, diabaikan');
          return;
        }

        let access;
        try {
          access = await connectionRuntime.settingsVM.canUseCommands(
            senderId,
            alternateSenderId,
            rawCommand
          );
        } catch (err) {
          log.error({ err, chatId, senderId, command: rawCommand }, 'Gagal memeriksa izin command dari database');
          await connectionRuntime.whatsAppView.sendMenu(
            chatId,
            '❌ Pengaturan bot tidak dapat dibaca dari database. Perintah tidak dijalankan.',
            messageId
          );
          return;
        }
        if (!access.allowed) {
          log.debug({ chatId, senderId, command: rawCommand, reason: access.reason }, 'Perintah diabaikan oleh kebijakan akses');
          let denialMessage: string;
          switch (access.reason) {
            case 'banned':
              denialMessage = '❌ Anda tidak diizinkan menggunakan perintah bot.';
              break;
            case 'private':
              denialMessage = '🔒 Bot sedang dalam mode private; hanya owner dan moderator yang dapat menggunakan perintah.';
              break;
            case 'self':
              denialMessage = '🔒 Bot sedang dalam mode self; hanya owner yang dapat menggunakan perintah.';
              break;
            default:
              denialMessage = '';
          }
          if (denialMessage) {
            await connectionRuntime.whatsAppView.sendMenu(chatId, denialMessage, messageId);
          }
          return;
        }

        const isGroup = chatId.endsWith('@g.us');
        let isGroupAdmin = false;
        let isBotAdmin = false;
        if (
          isGroup &&
          (rawCommand === 'welcome' || commandPluginManager.requiresGroupMetadata(rawCommand))
        ) {
          try {
            const metadata = await connectionSock.groupMetadata(chatId);
            const senderIds = [senderId, alternateSenderId]
              .filter((jid): jid is string => Boolean(jid))
              .map(normalizeSettingsJid);
            const botIds = [connectionSock.user?.id]
              .filter((jid): jid is string => Boolean(jid))
              .map(normalizeSettingsJid);
            isGroupAdmin = metadata.participants.some((participant) =>
              (participant.admin === 'admin' || participant.admin === 'superadmin') &&
              senderIds.includes(normalizeSettingsJid(participant.id))
            );
            isBotAdmin = metadata.participants.some((participant) =>
              (participant.admin === 'admin' || participant.admin === 'superadmin') &&
              botIds.includes(normalizeSettingsJid(participant.id))
            );
          } catch (err) {
            log.error({ err, chatId, senderId }, 'Gagal memverifikasi admin grup');
            await connectionRuntime.whatsAppView.sendMenu(
              chatId,
              '❌ Admin grup tidak dapat diverifikasi. Coba perintah ini lagi.',
              messageId
            );
            return;
          }
        }

        connectionRuntime.whatsAppView.rememberMessage(msg);
        const media = extractMediaInfo(msg);
        const quotedParticipant = extractQuotedParticipant(msg.message);
        const quotedText = extractQuotedMessageText(msg.message);
        const quotedMessageId = extractQuotedMessageId(msg.message);
        const quotedMessageType = extractQuotedMessageType(msg.message);
        const mentionedJids = extractMentionedJids(msg.message);
        const context: ParsedCommand = {
          chatId,
          senderId,
          messageId,
          command: '',
          args: [],
          rawText,
          quotedParticipant,
          quotedSenderJid: quotedParticipant,
          quotedText,
          quotedMessageId,
          quotedMessageType,
          mentionedJids,
          senderJid: senderId,
          participantJid,
          dmJid,
          senderName: msg.pushName || undefined,
          alternateSenderId,
          isGroup,
          isGroupAdmin,
          isBotAdmin,
          isOwner: connectionRuntime.settingsVM.isOwnerUser(senderId, alternateSenderId),
          media,
        };

        const result = await connectionRuntime.router.route(context);
        if (result.image) {
          await connectionRuntime.whatsAppView.sendImage(
            chatId,
            result.image,
            result.menuText || '',
            messageId
          );
        } else if (result.imageUrl && result.menuText) {
          await connectionRuntime.whatsAppView.sendImageUrl(
            chatId,
            result.imageUrl,
            result.menuText,
            messageId
          );
        } else if (result.menuMessages?.length) {
          await connectionRuntime.whatsAppView.sendMenuMessages(
            chatId,
            result.menuMessages,
            messageId,
            result.mentions
          );
        } else if (result.isMenu && result.menuText) {
          await connectionRuntime.whatsAppView.sendMenu(
            chatId,
            result.menuText,
            messageId,
            result.mentions
          );
        }
      } catch (err) {
        log.error({ err, msgId: msg.key.id }, 'Error saat menangani pesan masuk');
      }
    };

    connectionSock.ev.on('messages.upsert', ({ messages, type }) => {
      log.debug({ type, count: messages.length }, 'Event pesan WhatsApp diterima');
      if (stopped || runtime !== connectionRuntime) {
        log.debug(
          { type, stopped, activeRuntime: runtime === connectionRuntime },
          'Event pesan WhatsApp dilewati'
        );
        return;
      }

      for (const msg of messages) {
        const chatId = msg.key.remoteJid || '';
        if (!msg.message || msg.key.fromMe) {
          log.debug(
            { chatId, hasMessage: Boolean(msg.message), fromMe: Boolean(msg.key.fromMe) },
            'Pesan WhatsApp dilewati'
          );
          continue;
        }

        const rawText = extractMessageText(msg.message);
        if (!rawText) {
          log.debug({ chatId }, 'Pesan WhatsApp tidak memiliki teks yang dikenali');
          continue;
        }

        log.debug({ chatId, textLength: rawText.length }, 'Pesan WhatsApp berisi teks');
        void inboundQueue.enqueue(chatId, () => processIncomingMessage(msg, rawText)).catch((err) => {
          log.error({ err, chatId, msgId: msg.key.id }, 'Pesan masuk tidak dapat masuk ke antrean fast-path');
        });
      }
    });
  };

  return {
    sessionId,
    start: async () => {
      stopped = false;
      await connect();
    },
    stop: async () => {
      stopped = true;
      clearTimers();
      try {
        sock?.end(undefined);
      } catch (err) {
        log.warn({ err }, 'Error saat menutup socket WhatsApp');
      }
      sock = null;
      runtime?.dispose();
      runtime = null;
      onStatusChange('idle');
    },
  };
}
