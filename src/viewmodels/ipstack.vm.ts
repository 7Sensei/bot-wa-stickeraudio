import { isIP } from 'node:net';
import { config } from '../config/index.js';

interface IpstackLocation {
  ip: string;
  country_name: string | null;
  region_name: string | null;
  city: string | null;
  zip: string | null;
  latitude: number | null;
  longitude: number | null;
}

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 200;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNullableString(value: unknown): value is string | null {
  return typeof value === 'string' || value === null;
}

function isNullableNumber(value: unknown): value is number | null {
  return typeof value === 'number' || value === null;
}

function isIpstackLocation(value: unknown): value is IpstackLocation {
  if (!isRecord(value)) return false;
  return typeof value.ip === 'string' &&
    isNullableString(value.country_name) &&
    isNullableString(value.region_name) &&
    isNullableString(value.city) &&
    isNullableString(value.zip) &&
    isNullableNumber(value.latitude) &&
    isNullableNumber(value.longitude);
}

function getApiErrorCode(value: unknown): number | undefined {
  if (!isRecord(value) || !isRecord(value.error)) return undefined;
  return typeof value.error.code === 'number' ? value.error.code : undefined;
}

function display(value: string | null): string {
  return value?.replace(/\s+/g, ' ').trim().slice(0, 100) || '-';
}

export class IpstackViewModel {
  private readonly cache = new Map<string, { expiresAt: number; text: string }>();

  constructor(
    private readonly accessKey: string,
    private readonly fetcher: typeof fetch = fetch,
    private readonly now: () => number = Date.now
  ) {}

  async lookup(input: string): Promise<string> {
    const ip = input.trim().toLowerCase();
    if (isIP(ip) === 0) {
      return 'Alamat IP tidak valid. Gunakan .ip <alamat IPv4 atau IPv6>.';
    }

    if (!this.accessKey.trim()) {
      return 'Fitur lookup IP belum dikonfigurasi. Isi IPSTACK_ACCESS_KEY di file .env.';
    }

    const cached = this.cache.get(ip);
    if (cached && cached.expiresAt > this.now()) return cached.text;
    if (cached) this.cache.delete(ip);

    const url = new URL(`https://api.ipstack.com/${encodeURIComponent(ip)}`);
    url.searchParams.set('access_key', this.accessKey);
    url.searchParams.set(
      'fields',
      'ip,country_name,region_name,city,zip,latitude,longitude'
    );

    const response = await this.fetcher(url, { signal: AbortSignal.timeout(10_000) });
    const payload: unknown = await response.json();

    if (!response.ok) {
      return `IPstack tidak dapat memproses permintaan (HTTP ${response.status}). Coba lagi nanti.`;
    }

    const apiError = getApiErrorCode(payload);
    if (apiError !== undefined) {
      if (apiError === 101 || apiError === 102) {
        return 'API key IPstack tidak valid atau belum aktif. Periksa IPSTACK_ACCESS_KEY di .env.';
      }
      if (apiError === 104) {
        return 'Kuota bulanan IPstack sudah habis. Periksa akun atau coba lagi bulan depan.';
      }
      return `IPstack menolak lookup ini (kode ${apiError}).`;
    }

    if (!isIpstackLocation(payload)) {
      throw new Error('Respons IPstack tidak memiliki format lokasi yang dikenali.');
    }

    const coordinates =
      payload.latitude !== null && payload.longitude !== null
        ? `${payload.latitude}, ${payload.longitude}`
        : '-';
    const text = [
      `🌐 *Lokasi perkiraan IP: ${payload.ip}*`,
      `• Negara: ${display(payload.country_name)}`,
      `• Provinsi/region: ${display(payload.region_name)}`,
      `• Kota: ${display(payload.city)}`,
      `• Kode pos: ${display(payload.zip)}`,
      `• Koordinat: ${coordinates}`,
      '_Lokasi dari alamat IP hanya perkiraan, bukan lokasi pasti perangkat atau seseorang._',
    ].join('\n');

    if (this.cache.size >= MAX_CACHE_ENTRIES) {
      const oldest = this.cache.keys().next();
      if (!oldest.done) this.cache.delete(oldest.value);
    }
    this.cache.set(ip, { expiresAt: this.now() + CACHE_TTL_MS, text });
    return text;
  }
}

export const ipstackViewModel = new IpstackViewModel(config.ipstackAccessKey);
