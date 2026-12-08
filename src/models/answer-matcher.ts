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

/** Jarak edit (Levenshtein) antar dua teks pendek. */
function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const curr = [i];
    for (let j = 1; j <= b.length; j++) {
      curr[j] = Math.min(
        (prev[j] ?? 0) + 1,
        (curr[j - 1] ?? 0) + 1,
        (prev[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = curr;
  }
  return prev[b.length] ?? 0;
}

/**
 * Toleransi salah ketik: seluruh pesan (setelah dinormalisasi) dibandingkan dengan tiap jawaban.
 * Selisih yang diizinkan bergantung panjang jawaban: < 8 karakter = 0, 8-15 = 1, >= 16 = 2.
 * Hanya untuk pesan yang isinya hampir persis jawaban (bukan kalimat panjang yang memuat jawaban).
 */
export function isNearMatch(userText: string, spec: AnswerSpec): boolean {
  const text = normalize(userText);
  if (text === '') return false;
  return spec.accept.some((a) => {
    const n = normalize(a);
    if (n === '') return false;
    const allowed = n.length >= 16 ? 2 : n.length >= 8 ? 1 : 0;
    return editDistance(text, n) <= allowed;
  });
}
