const RESET = '\x1b[0m';
const CYAN = '\x1b[36m';
const BOLD = '\x1b[1m';
const DIM = '\x1b[2m';

// Penutup backtick sengaja di baris baru. replace() membuang baris kosong di tepi.
// Jangan taruh karakter backtick atau urutan dollar+kurung-kurawal di dalam logo.
const trimEdges = (s: string): string => s.replace(/^\n|\n$/g, '');

const LOGO: string[] = trimEdges(String.raw`
###                      ###     /####    ##  ##   ####   ######
 #####*                  %%%%%=   ##      ##  ##  ##  ##    ##  
 ####%%%*              %%%%%%%=   ##      ##  ##  ##  ##    ##  
  *********           %%%%%%%%_   ##      ######  ######    ##  
##############################=   ##      ##  ##  ##  ##    ##  
###@@@@@@@@@@@@@@@@@@@@@@@@@##    ##      ##  ##  ##  ##    ##  
### . * . . . . . . . . = ##¯      \####  ##  ##  ##  ##    ##  
###   . . . . . . . . : : #@@#                                  
#@@ . : [###] . [###] : : #@@#    #### #   # #### ###  #   # ##### #  # ### #   #  ###
##@ . : [###] . [###] : : #@@#    #    #   # #    #  #  # #    #   #  #  #  ##  # #   
##@ . : . . . . . . . : : #@@#    #    #   # #    #  #   #     #   #  #  #  # # # #   
#@@@@@@@@@@@@@@@@@@@@@@@@@@@@#    ###   # #  ###  ###    #     #   ####  #  # # # # ##
##############################    #     # #  #    #  #   #     #   #  #  #  #  ## #  #
  ==========================      #      #   #    #  #   #     #   #  #  #  #   # #  #
#==============================#  ####   #   #### #  #   #     #   #  # ### #   #  ###
#==============================#
`).split('\n');

const width = (lines: string[]): number => Math.max(...lines.map((l) => l.length));
const LOGO_WIDTH = width(LOGO);
const MIN_SCALED_WIDTH = 48; // lebar minimum agar logo + nama masih terbaca saat di-scale

// Kepadatan tiap karakter logo (perkiraan). Dipakai untuk mengecilkan logo.
const DENSITY: Record<string, number> = {
  ' ': 0, '.': 0.1, '-': 0.2, '_': 0.2, '¯': 0.2, ':': 0.2,
  '/': 0.3, '\\': 0.3, '=': 0.35, '+': 0.4, '*': 0.45,
  '[': 0.5, ']': 0.5, i: 0.5, '#': 0.7, H: 0.75, '%': 0.8, '@': 0.9, M: 1,
};
const RAMP = Object.entries(DENSITY).sort((a, b) => a[1] - b[1]);

// Mengecilkan seni ASCII ke lebar target dengan merata-ratakan kepadatan per blok
// (campuran rata-rata dan nilai maksimum agar garis tepi tetap terlihat).
function scaleArt(lines: string[], targetWidth: number): string[] {
  const srcW = width(lines);
  if (targetWidth >= srcW) return lines;
  const srcH = lines.length;
  const scale = targetWidth / srcW;
  const outH = Math.max(1, Math.round(srcH * scale));
  const out: string[] = [];
  for (let oy = 0; oy < outH; oy++) {
    const y0 = Math.floor((oy * srcH) / outH);
    const y1 = Math.max(y0 + 1, Math.ceil(((oy + 1) * srcH) / outH));
    let row = '';
    for (let ox = 0; ox < targetWidth; ox++) {
      const x0 = Math.floor((ox * srcW) / targetWidth);
      const x1 = Math.max(x0 + 1, Math.ceil(((ox + 1) * srcW) / targetWidth));
      let sum = 0, max = 0, n = 0;
      for (let y = y0; y < Math.min(y1, srcH); y++) {
        for (let x = x0; x < x1; x++) {
          const d = DENSITY[lines[y]?.[x] ?? ' '] ?? 0.5;
          sum += d; max = Math.max(max, d); n++;
        }
      }
      const v = n ? 0.5 * (sum / n) + 0.5 * max * 0.8 : 0;
      row += v < 0.12 ? ' ' : RAMP.reduce((best, c) => (Math.abs(c[1] - v) < Math.abs(best[1] - v) ? c : best))[0];
    }
    out.push(row.trimEnd());
  }
  return out;
}

// Memilih ukuran sesuai lebar terminal: logo+nama otomatis mengecil atau jadi teks biasa.
function layout(cols: number): string[] {
  if (cols >= LOGO_WIDTH) return LOGO;
  if (cols >= MIN_SCALED_WIDTH) return scaleArt(LOGO, cols);
  return ['CHAT EVERYTHING'];
}

export function renderBanner(): string {
  const version = process.env.npm_package_version ?? '';
  const cols = process.stdout.columns ?? 80;
  const useColor = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
  const paint = (s: string, c: string): string => (useColor ? `${c}${s}${RESET}` : s);

  const subtitle = cols >= 40
    ? `  Bot WhatsApp Stiker & Audio${version ? `  v${version}` : ''}`
    : '  Stiker & Audio';
  return [paint(layout(cols).join('\n'), BOLD + CYAN), paint(subtitle, DIM)].join('\n');
}
