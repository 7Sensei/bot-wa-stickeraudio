export interface AnswerSpec {
  /** Salah satu frasa ini cukup (cocok per kata utuh). */
  accept: string[];
  /** Jika diisi: SEMUA kata kunci ini harus muncul (untuk jawaban majemuk). */
  allOf?: string[];
}

/** Huruf kecil, buang aksen dan tanda baca, rapikan spasi. */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function wordCount(text: string): number {
  const n = normalize(text);
  return n === '' ? 0 : n.split(' ').length;
}

/** Cocokkan per kata utuh: "5" cocok untuk "jawabnya 5", tetapi tidak untuk "15". */
export function isCorrect(userText: string, spec: AnswerSpec): boolean {
  const padded = ` ${normalize(userText)} `;
  if (padded.trim() === '') return false;
  if (spec.allOf && spec.allOf.length > 0) {
    return spec.allOf.every((k) => padded.includes(` ${normalize(k)} `));
  }
  return spec.accept.some((a) => {
    const n = normalize(a);
    return n !== '' && padded.includes(` ${n} `);
  });
}

const YES = new Set(['y', 'ya']);
const NO = new Set(['n', 't', 'tidak']);

/** Membaca balasan konfirmasi menyerah. Hanya cocok jika seluruh pesan berupa satu kata itu. */
export function parseConfirm(text: string): 'yes' | 'no' | null {
  const n = normalize(text);
  if (YES.has(n)) return 'yes';
  if (NO.has(n)) return 'no';
  return null;
}
