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
const IPV4_PATTERN = /(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])/g;
const IPV6_PATTERN = /(?<![0-9a-f:])(?:[0-9a-f]{0,4}:){2,7}[0-9a-f]{0,4}(?![0-9a-f:])/gi;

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

function isPublicIpv4(ip: string): boolean {
  const octets = ip.split('.').map(Number);
  if (octets.length !== 4 || octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) {
    return false;
  }

  const [first, second, third] = octets;
  if (first === undefined || second === undefined || third === undefined) return false;

  return !(
    first === 0 ||
    first === 10 ||
    first === 127 ||
    first >= 224 ||
    (first === 100 && second >= 64 && second <= 127) ||
    (first === 169 && second === 254) ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 0 && third === 0) ||
    (first === 192 && second === 0 && third === 2) ||
    (first === 192 && second === 88 && third === 99) ||
    (first === 192 && second === 168) ||
    (first === 198 && (second === 18 || second === 19)) ||
    (first === 198 && second === 51 && third === 100) ||
    (first === 203 && second === 0 && third === 113)
  );
}

function expandIpv6(ip: string): number[] | null {
  if (ip.includes('.')) return null;
  const halves = ip.toLowerCase().split('::');
  if (halves.length > 2) return null;

  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const leftWords = left.map((word) => Number.parseInt(word, 16));
  const rightWords = right.map((word) => Number.parseInt(word, 16));
  if ([...leftWords, ...rightWords].some((word) => !Number.isInteger(word) || word < 0 || word > 0xffff)) {
    return null;
  }

  const missingWords = 8 - leftWords.length - rightWords.length;
  if ((halves.length === 1 && missingWords !== 0) || (halves.length === 2 && missingWords < 1)) {
    return null;
  }
  return [...leftWords, ...Array<number>(missingWords).fill(0), ...rightWords];
}

function isPublicIp(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) return isPublicIpv4(ip);
  if (version !== 6) return false;

  const words = expandIpv6(ip);
  const first = words?.[0];
  const second = words?.[1];
  if (first === undefined || second === undefined) return false;

  const isGlobalUnicast = first >= 0x2000 && first <= 0x3fff;
  const isSpecial2001Range = first === 0x2001 && (second <= 0x01ff || second === 0x0db8);
  return isGlobalUnicast && !isSpecial2001Range;
}

export function extractPublicIps(text: string): string[] {
  const candidates = [
    ...(text.match(IPV4_PATTERN) || []),
    ...(text.match(IPV6_PATTERN) || []),
  ];
  return [...new Set(candidates.map((ip) => ip.toLowerCase()).filter(isPublicIp))];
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

  async lookup(input: string, quotedText = ''): Promise<string> {
    const suppliedIp = input.trim().toLowerCase();
    let ip = suppliedIp;

    if (!ip) {
      const quotedIps = extractPublicIps(quotedText);
      if (quotedIps.length === 0) {
        return 'Gunakan .ip <alamat IP publik>, atau reply pesan yang berisi satu IP publik lalu ketik .ip.';
      }
      if (quotedIps.length > 1) {
        return `Pesan yang di-reply berisi beberapa IP publik: ${quotedIps.join(', ')}.\nGunakan .ip <alamat IP> untuk memilih salah satunya.`;
      }
      ip = quotedIps[0]!;
    }

    if (isIP(ip) === 0) {
      return 'Alamat IP tidak valid. Gunakan .ip <alamat IPv4 atau IPv6>.';
    }
    if (!isPublicIp(ip)) {
      return 'Alamat tersebut bukan IP publik yang dapat dicari lokasinya.';
    }

    return this.fetchLocation(ip, ip);
  }

  async lookupRequester(): Promise<string> {
    return this.fetchLocation('check', 'requester');
  }

  private async fetchLocation(endpoint: string, cacheKey: string): Promise<string> {
    if (!this.accessKey.trim()) {
      return 'Fitur lookup IP belum dikonfigurasi. Isi IPSTACK_ACCESS_KEY di file .env.';
    }

    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > this.now()) return cached.text;
    if (cached) this.cache.delete(cacheKey);

    const url = new URL(`https://api.ipstack.com/${encodeURIComponent(endpoint)}`);
    url.searchParams.set('access_key', this.accessKey);
    url.searchParams.set(
      'fields',
      'ip,country_name,region_name,city,zip,latitude,longitude'
    );

    const response = await this.fetcher(url, { signal: AbortSignal.timeout(10_000) });
    if (response.status === 429) {
      return 'Kuota permintaan bulanan IPstack sudah habis. Lookup belum bisa digunakan lagi sampai kuota diperbarui. Periksa pemakaian di dashboard IPstack.';
    }

    const payload: unknown = await response.json();

    const apiError = getApiErrorCode(payload);
    if (apiError !== undefined) {
      if (apiError === 101 || apiError === 102) {
        return 'API key IPstack tidak valid atau belum aktif. Periksa IPSTACK_ACCESS_KEY di .env.';
      }
      if (apiError === 104) {
        return 'Kuota permintaan bulanan IPstack sudah habis. Lookup belum bisa digunakan lagi sampai kuota diperbarui. Periksa pemakaian di dashboard IPstack.';
      }
      return `IPstack menolak lookup ini (kode ${apiError}).`;
    }

    if (!response.ok) {
      return `IPstack tidak dapat memproses permintaan (HTTP ${response.status}). Coba lagi nanti.`;
    }

    if (!isIpstackLocation(payload)) {
      throw new Error('Respons IPstack tidak memiliki format lokasi yang dikenali.');
    }
    if (!isPublicIp(payload.ip)) {
      return 'IPstack tidak menemukan alamat IP publik yang dapat dicari lokasinya.';
    }

    const coordinates =
      payload.latitude !== null && payload.longitude !== null
        ? `${payload.latitude}, ${payload.longitude}`
        : null;
    const mapLink = coordinates
      ? `https://www.google.com/maps?q=${encodeURIComponent(coordinates)}`
      : null;
    const title = endpoint === 'check' ? 'Lokasi perkiraan IP bot' : 'Lokasi perkiraan IP';
    const text = [
      `🌐 *${title}: ${payload.ip}*`,
      `• Negara: ${display(payload.country_name)}`,
      `• Provinsi/region: ${display(payload.region_name)}`,
      `• Kota: ${display(payload.city)}`,
      `• Kode pos: ${display(payload.zip)}`,
      `• Koordinat: ${coordinates || '-'}`,
      mapLink ? `🗺️ Peta: ${mapLink}` : null,
      '_Lokasi dari alamat IP hanya perkiraan, bukan lokasi pasti perangkat atau seseorang._',
    ].filter((line): line is string => line !== null).join('\n');

    if (this.cache.size >= MAX_CACHE_ENTRIES) {
      const oldest = this.cache.keys().next();
      if (!oldest.done) this.cache.delete(oldest.value);
    }
    this.cache.set(cacheKey, { expiresAt: this.now() + CACHE_TTL_MS, text });
    return text;
  }
}

export const ipstackViewModel = new IpstackViewModel(config.ipstackAccessKey);
