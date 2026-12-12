export interface CekGilaContext {
  rawInput: string;
  mentionedJids?: string[];
  quotedSenderJid?: string;
  senderJid?: string;
  senderName?: string;
}

export interface CekGilaResult {
  text: string;
  mentions?: string[];
}

const COMMENTS = [
  { max: 15, text: 'Masih waras total, lurus jalan pikirannya.' },
  { max: 40, text: 'Mulai agak konslet dikit, masih bisa diselamatkan kopi.' },
  { max: 65, text: 'Setengah waras setengah halu, gejala mulai kelihatan.' },
  { max: 85, text: 'Level akut! Sering senyum-senyum sendiri lihat layar HP.' },
  { max: 100, text: 'Stadium akhir / Darurat RSJ! Jangan didekati tanpa pengawasan.' },
] as const;

function jidToNumber(jid: string): string {
  return jid.split('@')[0]?.replace(/:\d+$/, '') || jid;
}

function cleanInput(rawInput: string): string {
  return rawInput.trim().replace(/^\.(?:cekgila|gila)\b\s*/i, '').trim();
}

export class CekGilaViewModel {
  constructor(private readonly randomFn: () => number = Math.random) {}

  handleCommandResult(context: CekGilaContext): CekGilaResult {
    const mentionedJid = context.mentionedJids?.[0];
    const targetJid = mentionedJid || context.quotedSenderJid;
    const nameInput = cleanInput(context.rawInput);
    const selfJid = context.senderJid;
    const selfTarget = !targetJid && !nameInput && Boolean(selfJid);
    const target = targetJid || (selfTarget ? selfJid : undefined);
    const targetName = target
      ? `@${jidToNumber(target)}`
      : nameInput || context.senderName || 'Kamu';
    const percentage = Math.min(100, Math.max(0, Math.floor(this.randomFn() * 101)));
    const barLength = Math.floor(percentage / 10);
    const bar = `${'▓'.repeat(barLength)}${'░'.repeat(10 - barLength)}`;
    const comment = COMMENTS.find(({ max }) => percentage <= max)!.text;

    return {
      text:
        `🤪 *Cek Tingkat Kegilaan*\n\n` +
        `Target: ${targetName}\n` +
        `Persentase: *${percentage}%*\n` +
        `[${bar}]\n\n` +
        comment,
      ...(target ? { mentions: [target] } : {}),
    };
  }

  handleCommand(rawInput: string): string {
    return this.handleCommandResult({ rawInput }).text;
  }
}

export const cekGilaViewModel = new CekGilaViewModel();
