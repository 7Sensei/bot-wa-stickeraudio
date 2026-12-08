// Alat untuk mengenkripsi dan membuka file data tebak gambar (vault).
//
//   npm run vault -- encrypt secrets/tebak.json            -> data/pkg.dat
//   npm run vault -- encrypt secrets/tebak.json data/x.dat -> lokasi lain
//   npm run vault -- decrypt data/pkg.dat                  -> secrets/tebak.json
//   npm run vault -- decrypt data/pkg.dat --stdout         -> tampil di terminal
//   npm run vault -- check data/pkg.dat                    -> hanya cek password + jumlah soal
//
// Password dibaca dari environment TEBAK_VAULT_PASSWORD, atau diminta tanpa tampil di layar.
// Jangan pernah menaruh password di argumen perintah (tersimpan di riwayat shell).
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { openVault, sealVault, MIN_PASSWORD_LENGTH } from '../src/models/vault.js';
import { parseManifest } from '../src/models/tebak-manifest.js';

const DEFAULT_VAULT = process.env.TEBAK_VAULT_FILE || 'data/pkg.dat';
const DEFAULT_PLAIN = 'secrets/tebak.json';

function fail(message: string): never {
  console.error(`Error: ${message}`);
  process.exit(1);
}

function askHidden(question: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    if (!stdin.isTTY) {
      reject(new Error('Butuh terminal interaktif, atau set TEBAK_VAULT_PASSWORD.'));
      return;
    }
    process.stdout.write(question);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let value = '';
    const cleanup = (): void => {
      stdin.off('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
      process.stdout.write('\n');
    };
    const onData = (chunk: string): void => {
      for (const c of chunk) {
        if (c === '\r' || c === '\n') { cleanup(); resolve(value); return; }
        if (c === '\u0003') { cleanup(); reject(new Error('Dibatalkan.')); return; }
        if (c === '\u007f' || c === '\b') { value = value.slice(0, -1); continue; }
        value += c;
      }
    };
    stdin.on('data', onData);
  });
}

async function getPassword(confirm: boolean): Promise<string> {
  const fromEnv = process.env.TEBAK_VAULT_PASSWORD;
  if (fromEnv) return fromEnv;
  const first = await askHidden('Password vault: ');
  if (confirm) {
    const second = await askHidden('Ulangi password: ');
    if (first !== second) fail('Password tidak sama.');
  }
  return first;
}

function summarize(json: unknown): string {
  const { items, skipped } = parseManifest(json);
  return `${items.length} soal valid, ${skipped} dilewati`;
}

async function main(): Promise<void> {
  const [cmd, a, b] = process.argv.slice(2).filter((x) => !x.startsWith('--'));
  const flags = new Set(process.argv.slice(2).filter((x) => x.startsWith('--')));

  if (cmd === 'encrypt') {
    const input = a ?? DEFAULT_PLAIN;
    const output = b ?? DEFAULT_VAULT;
    if (!existsSync(input)) fail(`file tidak ditemukan: ${input}`);
    let parsed: unknown;
    try { parsed = JSON.parse(readFileSync(input, 'utf8')); } catch { fail('isi file bukan JSON yang valid.'); }
    if (parseManifest(parsed).items.length === 0) fail('tidak ada soal valid di JSON itu. Periksa nama field.');
    const password = await getPassword(true);
    if (password.length < MIN_PASSWORD_LENGTH) fail(`password minimal ${MIN_PASSWORD_LENGTH} karakter (disarankan 20+ acak).`);
    const blob = sealVault(readFileSync(input), password);
    mkdirSync(path.dirname(output), { recursive: true });
    writeFileSync(output, blob);
    console.log(`Selesai: ${output} (${blob.length} byte) - ${summarize(parsed)}.`);
    console.log('Pastikan file JSON asli TIDAK ikut ter-commit (taruh di folder secrets/ yang di-ignore Git).');
    return;
  }

  if (cmd === 'decrypt' || cmd === 'check') {
    const input = a ?? DEFAULT_VAULT;
    if (!existsSync(input)) fail(`file tidak ditemukan: ${input}`);
    const password = await getPassword(false);
    let plain: Buffer;
    try { plain = openVault(readFileSync(input), password); } catch (e) { fail((e as Error).message); }
    let parsed: unknown;
    try { parsed = JSON.parse(plain.toString('utf8')); } catch { fail('hasil dekripsi bukan JSON.'); }
    if (cmd === 'check') { console.log(`OK: password benar - ${summarize(parsed)}.`); return; }
    if (flags.has('--stdout')) { process.stdout.write(plain.toString('utf8') + '\n'); return; }
    const output = b ?? DEFAULT_PLAIN;
    mkdirSync(path.dirname(output), { recursive: true });
    writeFileSync(output, plain);
    console.log(`Dibuka ke ${output} - ${summarize(parsed)}. Jangan di-commit.`);
    return;
  }

  fail('perintah: encrypt | decrypt | check (lihat komentar di bagian atas file).');
}

main().catch((e: unknown) => fail((e as Error).message));
