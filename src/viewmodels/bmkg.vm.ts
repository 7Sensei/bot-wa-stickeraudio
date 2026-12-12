import {
  bmkgService,
  type Earthquake,
  type WeatherForecast,
  type WeatherForecastSlot,
  type WeatherWarning,
} from '../models/bmkg.service.js';

export interface BmkgServiceContract {
  getLatestEarthquake(): Promise<Earthquake>;
  getRecentEarthquakes(): Promise<Earthquake[]>;
  getFeltEarthquakes(): Promise<Earthquake[]>;
  getWeatherForecast(locationOrAdm4: string): Promise<WeatherForecast>;
  getWeatherWarnings(provinceFilter?: string): Promise<WeatherWarning[]>;
}

export interface BmkgCommandResult {
  text: string;
  imageUrl?: string;
}

const SOURCE = 'Sumber: BMKG (Badan Meteorologi, Klimatologi, dan Geofisika)';

function getLocalDate(timezone: string, now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function datePart(value: string): string {
  return value.slice(0, 10);
}

function timePart(value: string): string {
  const match = /(?:T|\s)(\d{2}:\d{2})/.exec(value);
  return match?.[1] || value;
}

function formatForecastDate(date: string): string {
  const parsed = new Date(`${date}T00:00:00Z`);
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(parsed);
}

function formatValue(value: number | null): string {
  return value === null ? '-' : String(value);
}

function wind(slot: WeatherForecastSlot): string {
  const speed = slot.windSpeed === null ? '-' : `${slot.windSpeed} km/jam`;
  return `${speed}${slot.windDirection ? ` ${slot.windDirection}` : ''}`;
}

function groupByLocalDate(forecasts: WeatherForecastSlot[]): Map<string, WeatherForecastSlot[]> {
  const groups = new Map<string, WeatherForecastSlot[]>();
  for (const forecast of forecasts) {
    const date = datePart(forecast.localDatetime);
    const day = groups.get(date) || [];
    day.push(forecast);
    groups.set(date, day);
  }
  return groups;
}

function summarizeDay(date: string, forecasts: WeatherForecastSlot[]): string {
  const temperatures = forecasts.flatMap((forecast) =>
    forecast.temperature === null ? [] : [forecast.temperature]
  );
  const minTemperature = temperatures.length ? Math.min(...temperatures) : null;
  const maxTemperature = temperatures.length ? Math.max(...temperatures) : null;
  const conditions = [...new Set(forecasts.map((forecast) => forecast.weatherDescription))].slice(0, 3);
  const temperature = minTemperature === null || maxTemperature === null
    ? 'suhu tidak tersedia'
    : `${minTemperature}–${maxTemperature}°C`;
  return `• ${formatForecastDate(date)}: ${conditions.join(', ') || 'kondisi tidak tersedia'}; ${temperature}`;
}

function formatLatestEarthquake(earthquake: Earthquake): string {
  return [
    '🌏 *Informasi Gempa Bumi Terbaru BMKG*',
    `• Waktu: ${earthquake.tanggal}, ${earthquake.jam}`,
    `• Magnitudo: M ${earthquake.magnitude}`,
    `• Kedalaman: ${earthquake.kedalaman || '-'}`,
    `• Koordinat: ${earthquake.coordinates || `${earthquake.lintang}, ${earthquake.bujur}`}`,
    `• Lokasi: ${earthquake.wilayah}`,
    `• Potensi tsunami: ${earthquake.potensi || 'Tidak ada informasi'}`,
    `• Dirasakan: ${earthquake.dirasakan || 'Tidak ada laporan'}`,
    ...(earthquake.shakemapUrl ? ['Peta guncangan terlampir.'] : []),
    SOURCE,
  ].join('\n');
}

function formatEarthquakeList(
  earthquakes: Earthquake[],
  title: string,
  felt = false
): string {
  if (earthquakes.length === 0) {
    return 'Tidak ada data gempa yang tersedia saat ini.';
  }
  return [
    `🌏 *${title}*`,
    ...earthquakes.slice(0, 7).map((earthquake, index) => [
      `${index + 1}. *M ${earthquake.magnitude}* — ${earthquake.tanggal}, ${earthquake.jam}`,
      `   ${earthquake.wilayah}`,
      `   Kedalaman ${earthquake.kedalaman || '-'}${felt ? ` | Dirasakan: ${earthquake.dirasakan || '-'}` : ''}`,
    ].join('\n')),
  ].join('\n');
}

export class BmkgViewModel {
  constructor(private readonly service: BmkgServiceContract = bmkgService) {}

  async handleCommand(rawInput: string): Promise<string> {
    return (await this.handleCommandResult(rawInput)).text;
  }

  async handleCommandResult(rawInput: string): Promise<BmkgCommandResult> {
    const { command, args } = this.parseInput(rawInput);
    try {
      switch (command) {
        case '':
        case 'help':
          return { text: this.help() };
        case 'gempa':
        case 'infogempa':
          return await this.handleEarthquake(args);
        case 'cuaca':
        case 'prakiraancuaca':
          return await this.handleWeather(args);
        case 'nowcast':
        case 'peringatancuaca':
          return await this.handleWarnings(args);
        default:
          return { text: this.withSource(`Sub-perintah "${command}" tidak dikenal. Ketik .bmkg untuk panduan.`) };
      }
    } catch (error) {
      const message = error instanceof Error
        ? error.message
        : 'Terjadi kesalahan saat menghubungi layanan BMKG.';
      return { text: this.withSource(`❌ ${message}`) };
    }
  }

  private parseInput(rawInput: string): { command: string; args: string[] } {
    const input = rawInput.trim().replace(/^[.!/]+/, '');
    if (!input) return { command: '', args: [] };
    const [first, ...rest] = input.split(/\s+/);
    const normalizedFirst = first!.toLocaleLowerCase('id-ID');
    let command = normalizedFirst;
    let args = rest;
    if (normalizedFirst === 'bmkg') {
      command = rest[0]?.toLocaleLowerCase('id-ID') || '';
      args = rest.slice(1);
    }
    const aliases: Record<string, string> = {
      infogempa: 'gempa',
      prakiraancuaca: 'cuaca',
      peringatancuaca: 'nowcast',
    };
    return { command: aliases[command] || command, args };
  }

  private async handleEarthquake(args: string[]): Promise<BmkgCommandResult> {
    const subcommand = args[0]?.toLocaleLowerCase('id-ID');
    if (subcommand === 'terkini' || subcommand === 'm5') {
      const earthquakes = await this.service.getRecentEarthquakes();
      return {
        text: this.withSource(formatEarthquakeList(earthquakes, '7 Gempa M 5.0+ Terkini')),
      };
    }
    if (subcommand === 'dirasakan') {
      const earthquakes = await this.service.getFeltEarthquakes();
      return {
        text: this.withSource(formatEarthquakeList(earthquakes, '7 Gempa Dirasakan Terkini', true)),
      };
    }
    if (subcommand) {
      return { text: this.withSource('Gunakan .gempa, .gempa terkini, .gempa m5, atau .gempa dirasakan.') };
    }
    const earthquake = await this.service.getLatestEarthquake();
    return {
      text: formatLatestEarthquake(earthquake),
      ...(earthquake.shakemapUrl ? { imageUrl: earthquake.shakemapUrl } : {}),
    };
  }

  private async handleWeather(args: string[]): Promise<BmkgCommandResult> {
    const locationQuery = args.join(' ').trim();
    if (!locationQuery) {
      return {
        text: this.withSource('Gunakan .cuaca <nama kota/kelurahan atau kode adm4>, contoh: .cuaca Kudus atau .cuaca Kemayoran.'),
      };
    }
    const forecast = await this.service.getWeatherForecast(locationQuery);
    const groups = groupByLocalDate(forecast.forecasts);
    const today = getLocalDate(forecast.location.timezone);
    const availableDays = [...groups.keys()].sort();
    const todaySlots = groups.get(today) || [];
    const nextDays = availableDays.filter((date) => date > today).slice(0, 2);
    const lines = [
      `🌦️ *Prakiraan Cuaca 3 Hari*`,
      `📍 ${forecast.location.desa}, Kecamatan ${forecast.location.kecamatan}`,
      `   ${forecast.location.kotkab}, ${forecast.location.provinsi}`,
      `Zona waktu: ${forecast.location.timezone}`,
      '',
      `*Hari ini — ${formatForecastDate(today)}*`,
      ...(todaySlots.length
        ? todaySlots.map((slot) =>
          `• ${timePart(slot.localDatetime)} — ${slot.weatherDescription}, ${formatValue(slot.temperature)}°C, kelembapan ${formatValue(slot.humidity)}%, angin ${wind(slot)}`
        )
        : ['Prakiraan hari ini tidak tersedia.']),
      '',
      '*Ringkasan 2 hari berikutnya:*',
      ...(nextDays.length
        ? nextDays.map((date) => summarizeDay(date, groups.get(date) || []))
        : ['Data prakiraan untuk dua hari berikutnya belum tersedia.']),
    ];
    return { text: this.withSource(lines.join('\n')) };
  }

  private async handleWarnings(args: string[]): Promise<BmkgCommandResult> {
    const province = args.join(' ').trim();
    const warnings = await this.service.getWeatherWarnings(province || undefined);
    if (warnings.length === 0) {
      const message = province
        ? `Tidak ada peringatan dini cuaca aktif yang cocok untuk ${province}.`
        : 'Tidak ada peringatan dini cuaca aktif yang tersedia saat ini.';
      return { text: this.withSource(`⛈️ ${message}`) };
    }
    const entries = warnings.slice(0, 15).map((warning, index) => [
      `${index + 1}. *${warning.title}*`,
      warning.pubDate ? `• Diterbitkan: ${warning.pubDate}` : '',
      warning.description,
      warning.link ? `🔗 ${warning.link}` : '',
    ].filter(Boolean).join('\n'));
    if (warnings.length > 15) entries.push(`… dan ${warnings.length - 15} peringatan lainnya.`);
    return {
      text: this.withSource([
        province ? `⛈️ *Peringatan Dini Cuaca — ${province}*` : '⛈️ *Peringatan Dini Cuaca Aktif Indonesia*',
        ...entries,
      ].join('\n\n')),
    };
  }

  private withSource(text: string): string {
    return `${text}\n${SOURCE}`;
  }

  private help(): string {
    return [
      '🌦️ *Informasi Cuaca & Gempa BMKG*',
      '• Gempa terbaru + peta: .gempa atau .bmkg gempa',
      '• Gempa M 5.0+: .gempa terkini atau .gempa m5',
      '• Gempa dirasakan: .gempa dirasakan',
      '• Prakiraan 3 hari: .cuaca Kudus atau .cuaca Kemayoran',
      '• Peringatan dini: .nowcast atau .peringatancuaca Jawa Barat',
      SOURCE,
    ].join('\n');
  }
}

export const bmkgViewModel = new BmkgViewModel();
