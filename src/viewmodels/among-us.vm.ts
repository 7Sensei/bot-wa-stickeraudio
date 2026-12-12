import { logger as defaultLogger } from '../utils/logger.js';

export type AmongUsPhase = 'lobby' | 'starting' | 'discussion' | 'voting';

export interface AmongUsPlayer {
  userJid: string;
  dmJid?: string;
  displayName: string;
}

export interface AmongUsContext {
  chatId: string;
  command: string;
  args: readonly string[];
  senderId: string;
  senderJid?: string;
  participantJid?: string;
  dmJid?: string;
  senderName?: string;
  mentionedJids?: string[];
  isGroup?: boolean;
}

export interface AmongUsCommandResult {
  text: string;
  mentions?: string[];
}

interface SecretWord {
  category: string;
  word: string;
}

interface AmongUsSession {
  groupJid: string;
  phase: AmongUsPhase;
  players: AmongUsPlayer[];
  secret: SecretWord;
  impostorJids: Set<string>;
  votes: Map<string, string>;
  timers: Set<ReturnType<typeof setTimeout>>;
}

type SendGroupMessage = (
  groupJid: string,
  text: string,
  mentions?: string[]
) => Promise<void>;
type SendDirectMessage = (userJid: string, text: string) => Promise<boolean>;
type SetTimeoutFunction = (
  callback: () => void,
  delayMs: number
) => ReturnType<typeof setTimeout>;
type ClearTimeoutFunction = (timer: ReturnType<typeof setTimeout>) => void;

export const AMONG_US_SECRET_WORDS: Readonly<Record<string, readonly string[]>> = {
  'Makanan & Minuman': [
    'Nasi goreng', 'Rendang', 'Sate ayam', 'Soto ayam', 'Bakso', 'Es cendol',
  ],
  'Tempat Umum': [
    'Bandara', 'Pasar tradisional', 'Rumah sakit', 'Perpustakaan', 'Stasiun', 'Pantai',
  ],
  'Benda Sehari-hari': [
    'Payung', 'Sikat gigi', 'Kulkas', 'Kipas angin', 'Panci', 'Jam dinding',
  ],
  Profesi: [
    'Dokter', 'Nelayan', 'Pemadam kebakaran', 'Koki', 'Guru', 'Pilot',
  ],
  Transportasi: [
    'Sepeda motor', 'Angkot', 'Kapal feri', 'Kereta api', 'Becak', 'Balon udara',
  ],
  Hewan: [
    'Komodo', 'Orangutan', 'Kucing', 'Penyu', 'Burung cenderawasih', 'Kuda laut',
  ],
  'Game & Teknologi': [
    'Telepon pintar', 'Mesin arcade', 'Konsol gim', 'Robot', 'Kamera digital', 'Drone',
  ],
};

const MAX_PLAYERS = 10;
const MIN_PLAYERS = 3;
const MAX_IMPOSTORS = 2;

function normalizedJid(jid: string): string {
  return jid.trim().toLowerCase();
}

function jidNumber(jid: string): string {
  return jid.split('@')[0]?.replace(/:\d+$/, '') || jid;
}

function isPhoneJid(jid: string | undefined): jid is string {
  return Boolean(jid && jid.endsWith('@s.whatsapp.net'));
}

export class AmongUsViewModel {
  private readonly sessions = new Map<string, AmongUsSession>();

  constructor(
    private readonly randomFn: () => number = Math.random,
    private readonly sendGroupMessage?: SendGroupMessage,
    private readonly sendDirectMessage?: SendDirectMessage,
    private readonly lobbyDurationMs = 60_000,
    private readonly discussionDurationMs = 90_000,
    private readonly votingDurationMs = 45_000,
    private readonly setTimeoutFn: SetTimeoutFunction = setTimeout,
    private readonly clearTimeoutFn: ClearTimeoutFunction = clearTimeout
  ) {}

  hasOpenLobby(groupJid: string): boolean {
    return this.sessions.get(groupJid)?.phase === 'lobby';
  }

  async handleNonPrefixJoin(context: AmongUsContext): Promise<AmongUsCommandResult | null> {
    if (!context.isGroup || !/^(ikut|join)$/i.test(context.command.trim())) return null;
    return this.joinLobby(context);
  }

  async handleCommand(context: AmongUsContext): Promise<AmongUsCommandResult> {
    if (!context.isGroup) {
      return { text: 'Among Us hanya bisa dimainkan di chat grup.' };
    }

    const command = context.command.toLowerCase();
    if (command === 'vote' || command === 'tuduh') return this.castVote(context);

    const subcommand = context.args[0]?.toLowerCase();
    if (subcommand === 'ikut' || subcommand === 'join') return this.joinLobby(context);
    if (subcommand === 'mulai') return this.startEarly(context.chatId);
    if (subcommand === 'batal') return this.cancelLobby(context.chatId);
    if (subcommand === 'vote') return this.startVotingEarly(context.chatId);
    if (subcommand === 'help') return { text: this.helpText() };
    return this.openLobby(context);
  }

  dispose(): void {
    for (const session of this.sessions.values()) this.clearTimers(session);
    this.sessions.clear();
  }

  private openLobby(context: AmongUsContext): AmongUsCommandResult {
    const existing = this.sessions.get(context.chatId);
    if (existing) {
      return {
        text: `Sudah ada room Among Us aktif di fase *${this.phaseLabel(existing.phase)}*.`,
      };
    }

    const player = this.playerFromContext(context);
    const session: AmongUsSession = {
      groupJid: context.chatId,
      phase: 'lobby',
      players: [player],
      secret: this.pickSecret(),
      impostorJids: new Set(),
      votes: new Map(),
      timers: new Set(),
    };
    this.sessions.set(context.chatId, session);
    this.schedule(session, this.lobbyDurationMs, async () => {
      if (session.players.length < MIN_PLAYERS) {
        this.closeSession(session);
        await this.sendGroup(
          session.groupJid,
          `⏰ Lobi dibatalkan karena pemain kurang dari ${MIN_PLAYERS}.`
        );
        return;
      }
      const result = await this.beginRound(session);
      if (result) await this.sendGroup(session.groupJid, result.text, result.mentions);
    });

    return {
      text:
        `🛸 *Lobi Among Us dibuka!*\n` +
        `Pemain: 1/${MAX_PLAYERS} (minimal ${MIN_PLAYERS}).\n` +
        `Ketik *ikut* atau *.amongus ikut* untuk bergabung.\n` +
        `Host dapat memakai *.amongus mulai* atau *.amongus batal*.\n` +
        `Lobi ditutup dalam ${Math.ceil(this.lobbyDurationMs / 1000)} detik.`,
    };
  }

  private joinLobby(context: AmongUsContext): AmongUsCommandResult {
    const session = this.sessions.get(context.chatId);
    if (!session || session.phase !== 'lobby') {
      return { text: 'Belum ada lobi Among Us yang terbuka di grup ini.' };
    }

    const player = this.playerFromContext(context);
    if (session.players.some((existing) => this.samePlayer(existing, player))) {
      return { text: `${player.displayName}, kamu sudah terdaftar di lobi.` };
    }
    if (session.players.length >= MAX_PLAYERS) {
      return { text: `Lobi sudah penuh (${MAX_PLAYERS} pemain).` };
    }
    session.players.push(player);
    return {
      text: `✅ ${player.displayName} bergabung! Pemain: ${session.players.length}/${MAX_PLAYERS}.`,
    };
  }

  private async startEarly(groupJid: string): Promise<AmongUsCommandResult> {
    const session = this.sessions.get(groupJid);
    if (!session || session.phase !== 'lobby') {
      return { text: 'Tidak ada lobi yang bisa dimulai.' };
    }
    if (session.players.length < MIN_PLAYERS) {
      return {
        text: `Belum cukup pemain. Minimal ${MIN_PLAYERS}, saat ini ${session.players.length}.`,
      };
    }
    return (await this.beginRound(session)) || { text: 'Ronde tidak dapat dimulai.' };
  }

  private cancelLobby(groupJid: string): AmongUsCommandResult {
    const session = this.sessions.get(groupJid);
    if (!session || session.phase !== 'lobby') {
      return { text: 'Tidak ada lobi yang bisa dibatalkan.' };
    }
    this.closeSession(session);
    return { text: '🚫 Lobi Among Us dibatalkan.' };
  }

  private async beginRound(session: AmongUsSession): Promise<AmongUsCommandResult | null> {
    if (this.sessions.get(session.groupJid) !== session || session.phase !== 'lobby') {
      return null;
    }
    if (session.players.length < MIN_PLAYERS) {
      this.closeSession(session);
      return { text: `Ronde dibatalkan karena pemain kurang dari ${MIN_PLAYERS}.` };
    }

    this.clearTimers(session);
    session.phase = 'starting';
    const secret = this.pickSecret();
    session.secret = secret;
    const impostorCount = session.players.length >= 7 ? MAX_IMPOSTORS : 1;
    const shuffled = this.shuffle([...session.players]);
    session.impostorJids = new Set(
      shuffled.slice(0, impostorCount).map(({ userJid }) => normalizedJid(userJid))
    );

    const failedPlayers: AmongUsPlayer[] = [];
    for (const userJid of [...session.impostorJids]) {
      const impostor = session.players.find(
        (player) => normalizedJid(player.userJid) === userJid
      )!;
      const message =
        `🕵️ *Peran: IMPOSTOR*\nKategori rahasia: *${secret.category}*.\n` +
        `Jangan ungkap peranmu. Simak petunjuk pemain lain agar tidak ketahuan!`;
      if (!(await this.deliverRole(impostor, message))) failedPlayers.push(impostor);
    }
    if (this.sessions.get(session.groupJid) !== session) return null;

    if (failedPlayers.length > 0) {
      const failedIds = new Set(failedPlayers.map(({ userJid }) => normalizedJid(userJid)));
      session.players = session.players.filter(
        ({ userJid }) => !failedIds.has(normalizedJid(userJid))
      );
      session.impostorJids = new Set(
        [...session.impostorJids].filter((userJid) => !failedIds.has(userJid))
      );
    }

    while (session.players.length >= MIN_PLAYERS && session.impostorJids.size === 0) {
      const replacement = session.players[
        Math.floor(this.randomUnit() * session.players.length)
      ]!;
      const replacementMessage =
        `🕵️ *Peran: IMPOSTOR*\nKategori rahasia: *${secret.category}*.\n` +
        `Jangan ungkap peranmu. Simak petunjuk pemain lain agar tidak ketahuan!`;
      if (await this.deliverRole(replacement, replacementMessage)) {
        session.impostorJids.add(normalizedJid(replacement.userJid));
      } else {
        session.players = session.players.filter(
          ({ userJid }) => normalizedJid(userJid) !== normalizedJid(replacement.userJid)
        );
        failedPlayers.push(replacement);
      }
    }
    if (this.sessions.get(session.groupJid) !== session) return null;

    if (session.players.length < MIN_PLAYERS) {
      this.closeSession(session);
      return {
        text:
          `⚠️ DM gagal; dikeluarkan: ${failedPlayers.map((player) => this.mention(player)).join(', ')}.\n\n` +
          `Ronde dibatalkan karena tersisa kurang dari ${MIN_PLAYERS} pemain setelah pengiriman peran.`,
        mentions: failedPlayers.map(({ userJid }) => userJid),
      };
    }

    const failedCrewmates: AmongUsPlayer[] = [];
    for (const player of [...session.players]) {
      if (session.impostorJids.has(normalizedJid(player.userJid))) continue;
      const message =
        `🧑‍🚀 *Peran: CREWMATE*\nKategori: *${secret.category}*\n` +
        `Kata Rahasia: *${secret.word}*\nJaga kata ini dan berikan petunjuk tanpa menyebutkannya.`;
      if (!(await this.deliverRole(player, message))) failedCrewmates.push(player);
    }
    if (this.sessions.get(session.groupJid) !== session) return null;
    if (failedCrewmates.length > 0) {
      const failedIds = new Set(failedCrewmates.map(({ userJid }) => normalizedJid(userJid)));
      session.players = session.players.filter(
        ({ userJid }) => !failedIds.has(normalizedJid(userJid))
      );
      failedPlayers.push(...failedCrewmates);
    }

    const failedNotice = failedPlayers.length
      ? `⚠️ DM gagal; dikeluarkan: ${failedPlayers.map((player) => this.mention(player)).join(', ')}.\n\n`
      : '';
    if (session.players.length < MIN_PLAYERS) {
      this.closeSession(session);
      return {
        text: `${failedNotice}Ronde dibatalkan karena tersisa kurang dari ${MIN_PLAYERS} pemain setelah pengiriman peran.`,
        mentions: failedPlayers.map(({ userJid }) => userJid),
      };
    }

    session.phase = 'discussion';
    const roster = session.players.map(
      (player, index) => `${index + 1}. ${this.mention(player)}`
    );
    const mentions = [
      ...session.players.map(({ userJid }) => userJid),
      ...failedPlayers.map(({ userJid }) => userJid),
    ];
    this.scheduleDiscussion(session);
    return {
      text:
        `${failedNotice}🛸 *Ronde dimulai — Fase Diskusi!*\n` +
        `Berikan satu kalimat petunjuk tentang kata rahasia di grup.\n\n` +
        `*Daftar pemain:*\n${roster.join('\n')}\n\n` +
        `Diskusi berlangsung ${Math.ceil(this.discussionDurationMs / 1000)} detik. ` +
        `Gunakan *.amongus vote* untuk mulai voting lebih awal.`,
      mentions,
    };
  }

  private async startVotingEarly(groupJid: string): Promise<AmongUsCommandResult> {
    const session = this.sessions.get(groupJid);
    if (!session || session.phase !== 'discussion') {
      return { text: 'Voting hanya bisa dimulai saat fase diskusi.' };
    }
    return this.beginVoting(session);
  }

  private beginVoting(session: AmongUsSession): AmongUsCommandResult {
    this.clearTimers(session);
    session.phase = 'voting';
    session.votes.clear();
    this.schedule(session, this.votingDurationMs, async () => {
      const result = this.finishVoting(session);
      await this.sendGroup(session.groupJid, result.text, result.mentions);
    });
    const roster = session.players.map(
      (player, index) => `${index + 1}. ${this.mention(player)}`
    );
    return {
      text:
        `🗳️ *Fase Voting dimulai!*\n` +
        `Pilih tersangka dengan *.vote <nomor>* atau *.vote @tag*.\n\n` +
        `${roster.join('\n')}\n\n` +
        `Voting ditutup dalam ${Math.ceil(this.votingDurationMs / 1000)} detik.`,
      mentions: session.players.map(({ userJid }) => userJid),
    };
  }

  private castVote(context: AmongUsContext): AmongUsCommandResult {
    const session = this.sessions.get(context.chatId);
    if (!session || session.phase !== 'voting') {
      return { text: 'Belum ada voting Among Us yang aktif.' };
    }
    const voter = this.findPlayer(session, this.contextJids(context));
    if (!voter) return { text: 'Hanya pemain aktif yang dapat memberikan suara.' };
    const voterKey = normalizedJid(voter.userJid);
    if (session.votes.has(voterKey)) {
      return { text: 'Suaramu sudah tercatat; setiap pemain hanya dapat memilih satu kali.' };
    }

    const target = this.resolveVoteTarget(session, context);
    if (!target) {
      return {
        text: 'Tersangka tidak ditemukan. Gunakan *.vote <nomor>* atau *.vote @tag*.',
      };
    }
    session.votes.set(voterKey, normalizedJid(target.userJid));
    if (session.votes.size >= session.players.length) {
      return this.finishVoting(session);
    }
    return {
      text: `✅ Suara tercatat untuk ${this.mention(target)} (${session.votes.size}/${session.players.length}).`,
      mentions: [target.userJid],
    };
  }

  private resolveVoteTarget(
    session: AmongUsSession,
    context: AmongUsContext
  ): AmongUsPlayer | undefined {
    const mentionedJid = context.mentionedJids?.[0];
    if (mentionedJid) {
      const key = normalizedJid(mentionedJid);
      return session.players.find(
        (player) =>
          normalizedJid(player.userJid) === key ||
          (player.dmJid !== undefined && normalizedJid(player.dmJid) === key)
      );
    }

    const selection = context.args[0]?.trim();
    if (!selection || !/^\d+$/.test(selection)) return undefined;
    const index = Number(selection) - 1;
    return index >= 0 && index < session.players.length ? session.players[index] : undefined;
  }

  private finishVoting(session: AmongUsSession): AmongUsCommandResult {
    if (this.sessions.get(session.groupJid) !== session) {
      return { text: 'Ronde Among Us ini sudah berakhir.' };
    }
    this.clearTimers(session);
    const voteCounts = new Map<string, number>();
    for (const target of session.votes.values()) {
      voteCounts.set(target, (voteCounts.get(target) || 0) + 1);
    }
    const highestVotes = Math.max(0, ...voteCounts.values());
    const leaders = [...voteCounts.entries()]
      .filter(([, count]) => count === highestVotes && highestVotes > 0)
      .map(([userJid]) => userJid);
    const eliminated = leaders.length === 1
      ? session.players.find(({ userJid }) => normalizedJid(userJid) === leaders[0])
      : undefined;
    const crewWon = Boolean(
      eliminated &&
      session.impostorJids.has(normalizedJid(eliminated.userJid))
    );
    const identities = session.players.map((player) => {
      const role = session.impostorJids.has(normalizedJid(player.userJid))
        ? 'IMPOSTOR 🔪'
        : 'CREWMATE 🧑‍🚀';
      return `• ${this.mention(player)} — *${role}*`;
    });
    const voteResult = eliminated
      ? `Pemain yang mendapat suara terbanyak: ${this.mention(eliminated)} (${highestVotes} suara).`
      : leaders.length > 1
        ? 'Voting berakhir seri. Tidak ada pemain yang tereliminasi.'
        : 'Tidak ada suara yang masuk. Tidak ada pemain yang tereliminasi.';
    this.closeSession(session);
    return {
      text:
        `🗳️ *Hasil Voting*\n${voteResult}\n\n` +
        `${crewWon ? '*Crewmate Menang! 🎉*' : '*Impostor Menang! 🔪*'}\n\n` +
        `Kata Rahasia: *${session.secret.word}* (${session.secret.category})\n\n` +
        `*Identitas pemain:*\n${identities.join('\n')}`,
      mentions: session.players.map(({ userJid }) => userJid),
    };
  }

  private scheduleDiscussion(session: AmongUsSession): void {
    if (this.discussionDurationMs > 30_000) {
      this.schedule(session, this.discussionDurationMs - 30_000, async () => {
        if (session.phase !== 'discussion') return;
        await this.sendGroup(
          session.groupJid,
          '⏰ Diskusi tersisa 30 detik. Siapkan pilihanmu atau ketik *.amongus vote*.'
        );
      });
    }
    this.schedule(session, this.discussionDurationMs, async () => {
      if (session.phase !== 'discussion') return;
      const result = this.beginVoting(session);
      await this.sendGroup(session.groupJid, result.text, result.mentions);
    });
  }

  private schedule(
    session: AmongUsSession,
    delayMs: number,
    callback: () => Promise<void>
  ): void {
    let timer: ReturnType<typeof setTimeout>;
    timer = this.setTimeoutFn(() => {
      session.timers.delete(timer);
      if (this.sessions.get(session.groupJid) !== session) return;
      void callback().catch((error: unknown) => {
        defaultLogger.error(
          { err: error, groupJid: session.groupJid },
          'Gagal menjalankan timer Among Us'
        );
      });
    }, Math.max(0, delayMs));
    session.timers.add(timer);
  }

  private async deliverRole(player: AmongUsPlayer, message: string): Promise<boolean> {
    if (!player.dmJid || !this.sendDirectMessage) return false;
    try {
      return await this.sendDirectMessage(player.dmJid, message);
    } catch (error) {
      defaultLogger.warn(
        { err: error, userJid: player.dmJid },
        'Pengiriman peran Among Us gagal'
      );
      return false;
    }
  }

  private async sendGroup(
    groupJid: string,
    text: string,
    mentions?: string[]
  ): Promise<void> {
    await this.sendGroupMessage?.(groupJid, text, mentions);
  }

  private playerFromContext(context: AmongUsContext): AmongUsPlayer {
    const userJid = context.participantJid || context.senderJid || context.senderId;
    const dmJid = isPhoneJid(context.dmJid)
      ? context.dmJid
      : isPhoneJid(userJid)
        ? userJid
        : undefined;
    return {
      userJid,
      ...(dmJid ? { dmJid } : {}),
      displayName: context.senderName?.trim() || jidNumber(userJid),
    };
  }

  private contextJids(context: AmongUsContext): string[] {
    return [
      context.participantJid,
      context.senderJid,
      context.senderId,
      context.dmJid,
    ].filter((jid): jid is string => Boolean(jid)).map(normalizedJid);
  }

  private findPlayer(
    session: AmongUsSession,
    candidates: readonly string[]
  ): AmongUsPlayer | undefined {
    const candidateSet = new Set(candidates);
    return session.players.find(
      (player) =>
        candidateSet.has(normalizedJid(player.userJid)) ||
        (player.dmJid !== undefined && candidateSet.has(normalizedJid(player.dmJid)))
    );
  }

  private samePlayer(left: AmongUsPlayer, right: AmongUsPlayer): boolean {
    return normalizedJid(left.userJid) === normalizedJid(right.userJid) ||
      Boolean(
        left.dmJid &&
        right.dmJid &&
        normalizedJid(left.dmJid) === normalizedJid(right.dmJid)
      ) ||
      Boolean(left.dmJid && normalizedJid(left.dmJid) === normalizedJid(right.userJid)) ||
      Boolean(right.dmJid && normalizedJid(right.dmJid) === normalizedJid(left.userJid));
  }

  private mention(player: AmongUsPlayer): string {
    return `@${jidNumber(player.userJid)}`;
  }

  private pickSecret(): SecretWord {
    const categories = Object.keys(AMONG_US_SECRET_WORDS);
    const category = categories[Math.floor(this.randomUnit() * categories.length)]!;
    const words = AMONG_US_SECRET_WORDS[category]!;
    return { category, word: words[Math.floor(this.randomUnit() * words.length)]! };
  }

  private shuffle<T>(values: T[]): T[] {
    for (let index = values.length - 1; index > 0; index--) {
      const swap = Math.floor(this.randomUnit() * (index + 1));
      [values[index], values[swap]] = [values[swap]!, values[index]!];
    }
    return values;
  }

  private randomUnit(): number {
    const value = this.randomFn();
    if (!Number.isFinite(value)) throw new Error('Sumber angka acak Among Us tidak valid.');
    return Math.min(0.9999999999999999, Math.max(0, value));
  }

  private phaseLabel(phase: AmongUsPhase): string {
    switch (phase) {
      case 'lobby': return 'lobi';
      case 'starting': return 'pembagian peran';
      case 'discussion': return 'diskusi';
      case 'voting': return 'voting';
    }
  }

  private clearTimers(session: AmongUsSession): void {
    for (const timer of session.timers) this.clearTimeoutFn(timer);
    session.timers.clear();
  }

  private closeSession(session: AmongUsSession): void {
    this.clearTimers(session);
    if (this.sessions.get(session.groupJid) === session) {
      this.sessions.delete(session.groupJid);
    }
  }

  private helpText(): string {
    return (
      `🛸 *Among Us — Panduan*\n\n` +
      `• *.amongus* — buka lobi grup; pemain lain ketik *ikut* atau *join*\n` +
      `• *.amongus mulai* — mulai lebih awal (minimal ${MIN_PLAYERS} pemain)\n` +
      `• *.amongus batal* — batalkan lobi\n` +
      `• *.amongus vote* — mulai voting saat diskusi\n` +
      `• *.vote <nomor>* / *.vote @tag* — pilih tersangka\n` +
      `• *.tuduh <nomor>* — alias perintah voting`
    );
  }
}

export const amongUsViewModel = new AmongUsViewModel();
