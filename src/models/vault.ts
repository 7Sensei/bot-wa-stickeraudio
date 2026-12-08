import { scryptSync, randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';

// Format file (tanpa header/penanda apa pun, sehingga terlihat seperti data acak):
//   [salt 16 byte][iv 12 byte][ciphertext][tag GCM 16 byte]
// Isi = gzip(JSON) dienkripsi AES-256-GCM. Kunci diturunkan dari password dengan scrypt.
const SALT_LEN = 16;
const IV_LEN = 12;
const TAG_LEN = 16;
const KEY_LEN = 32;
const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };
const MAX_PLAIN_BYTES = 20 * 1024 * 1024;

export const MIN_PASSWORD_LENGTH = 12;

function deriveKey(password: string, salt: Buffer): Buffer {
  return scryptSync(password.normalize('NFKC'), salt, KEY_LEN, SCRYPT);
}

/** Mengenkripsi data (mis. isi JSON) menjadi blob biner. */
export function sealVault(plain: Buffer, password: string): Buffer {
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Password minimal ${MIN_PASSWORD_LENGTH} karakter.`);
  }
  const salt = randomBytes(SALT_LEN);
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv('aes-256-gcm', deriveKey(password, salt), iv);
  const body = Buffer.concat([cipher.update(gzipSync(plain)), cipher.final()]);
  return Buffer.concat([salt, iv, body, cipher.getAuthTag()]);
}

/** Membuka blob hasil sealVault. Gagal dengan pesan yang sama untuk password salah maupun file rusak. */
export function openVault(blob: Buffer, password: string): Buffer {
  if (blob.length < SALT_LEN + IV_LEN + TAG_LEN + 1) throw new Error('File vault tidak valid.');
  const salt = blob.subarray(0, SALT_LEN);
  const iv = blob.subarray(SALT_LEN, SALT_LEN + IV_LEN);
  const tag = blob.subarray(blob.length - TAG_LEN);
  const body = blob.subarray(SALT_LEN + IV_LEN, blob.length - TAG_LEN);
  try {
    const decipher = createDecipheriv('aes-256-gcm', deriveKey(password, salt), iv);
    decipher.setAuthTag(tag);
    const compressed = Buffer.concat([decipher.update(body), decipher.final()]);
    return gunzipSync(compressed, { maxOutputLength: MAX_PLAIN_BYTES });
  } catch {
    throw new Error('Password salah atau file rusak.');
  }
}
