import type { AnswerSpec } from './answer-matcher.js';

export interface TebakItem {
  id: string;
  level: number;
  /** Nama file TANPA ekstensi (mis. "21"). Ekstensi ditentukan oleh TEBAK_IMAGE_URL_TEMPLATE. */
  file: string;
  answer: string;
  category?: string;
  spec: AnswerSpec;
}

const SAFE_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/; // huruf/angka di awal: menolak ".", "..", ".tersembunyi"
const IMAGE_EXT = /\.(webp|jpe?g|png|gif|bmp)$/i;

const pick = (o: Record<string, unknown>, keys: string[]): unknown => {
  for (const k of keys) {
    const v = o[k];
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return undefined;
};

/**
 * Membaca JSON soal. Menerima array langsung atau { items: [...] }.
 * Nama field yang dikenali (pertama yang ada dipakai):
 *   id (opsional): id | id_soal | no   -> jika kosong dibuat otomatis "<level>-<file>"
 *   file: file | gambar | image | img | filename (teks atau angka; path folder dan ekstensi dibuang,
 *         mis. 21, "21.jpg", "level/2/21.jpg" semuanya menjadi "21")
 *   jawaban: jawaban | answer | kunci      kategori: kategori | category
 *   level (opsional, bilangan bulat >= 1, default 1): level | tingkat | lvl
 *   variasi jawaban (opsional): accept | alternatif | variasi (array string)
 * Entri yang tidak valid dilewati dan dihitung di "skipped".
 */
export function parseManifest(raw: unknown): { items: TebakItem[]; skipped: number } {
  const list: unknown[] = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { items?: unknown }).items)
      ? (raw as { items: unknown[] }).items
      : [];
  const items: TebakItem[] = [];
  const seen = new Set<string>();
  let skipped = 0;

  for (const entry of list) {
    if (!entry || typeof entry !== 'object') { skipped++; continue; }
    const o = entry as Record<string, unknown>;
    const rawId = pick(o, ['id', 'id_soal', 'no']);
    const fileRaw = pick(o, ['file', 'gambar', 'image', 'img', 'filename']);
    const answer = pick(o, ['jawaban', 'answer', 'kunci']);
    const rawLevel = pick(o, ['level', 'tingkat', 'lvl']);
    const level = rawLevel === undefined ? 1 : Number(rawLevel);
    if (
      (rawId !== undefined && typeof rawId !== 'string' && typeof rawId !== 'number') ||
      (typeof fileRaw !== 'string' && typeof fileRaw !== 'number') ||
      typeof answer !== 'string' ||
      !Number.isInteger(level) ||
      level < 1
    ) {
      skipped++;
      continue;
    }
    const base = (String(fileRaw).split('/').pop() ?? '').trim(); // buang folder jika ada
    const fileName = base.replace(IMAGE_EXT, ''); // buang ekstensi gambar
    const answerText = answer.trim();
    const idStr = rawId === undefined ? `${level}-${fileName}` : String(rawId);
    if (!SAFE_FILE.test(fileName) || answerText === '' || seen.has(idStr)) { skipped++; continue; }
    seen.add(idStr);

    const extra = pick(o, ['accept', 'alternatif', 'variasi']);
    const variants = Array.isArray(extra)
      ? extra.filter((x): x is string => typeof x === 'string' && x.trim() !== '')
      : [];
    const category = pick(o, ['kategori', 'category']);
    items.push({
      id: idStr,
      level,
      file: fileName,
      answer: answerText,
      category: typeof category === 'string' ? category : undefined,
      spec: { accept: [answerText, ...variants] },
    });
  }
  return { items, skipped };
}
