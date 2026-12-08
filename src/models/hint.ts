const isAlnum = (c: string): boolean => /[\p{L}\p{N}]/u.test(c);

/**
 * Petunjuk bertingkat untuk jawaban:
 *   level 1: hanya jumlah huruf        -> "_ _ _ _ _   _ _ _ _  (9 huruf)"
 *   level 2: huruf pertama tiap kata   -> "C _ _ _ _   B _ _ _  (9 huruf)"
 */
export function buildHint(answer: string, level: 1 | 2): string {
  const words = answer.trim().split(/\s+/).filter(Boolean);
  const masked = words
    .map((w) => {
      let revealed = false;
      return [...w]
        .map((c) => {
          if (!isAlnum(c)) return c;
          if (level === 2 && !revealed) { revealed = true; return c.toUpperCase(); }
          return '_';
        })
        .join(' ');
    })
    .join('   ');
  const total = [...answer].filter(isAlnum).length;
  return `${masked}  (${total} huruf)`;
}
