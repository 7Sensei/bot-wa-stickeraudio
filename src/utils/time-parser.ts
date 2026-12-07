/**
 * Mengubah token waktu (contoh: "10", "10s", "0:10", "1:20:05") menjadi jumlah detik.
 * Mengembalikan undefined jika token bukan format waktu yang valid.
 */
export function parseTimeToken(token: string): number | undefined {
  const clean = token.trim().toLowerCase();
  if (!clean) return undefined;

  // Format angka atau angka + "s": 10, 10.5, 10s
  const secMatch = /^(\d+(?:\.\d+)?)s?$/.exec(clean);
  if (secMatch) {
    const val = Number(secMatch[1]);
    return Number.isFinite(val) && val >= 0 ? val : undefined;
  }

  // Format mm:ss atau hh:mm:ss
  if (/^\d{1,2}(:\d{1,2}){1,2}$/.test(clean)) {
    const parts = clean.split(':').map(Number);
    if (parts.some((n) => !Number.isFinite(n) || n < 0)) return undefined;
    if (parts.length === 2) {
      return parts[0]! * 60 + parts[1]!;
    }
    if (parts.length === 3) {
      return parts[0]! * 3600 + parts[1]! * 60 + parts[2]!;
    }
  }

  return undefined;
}
