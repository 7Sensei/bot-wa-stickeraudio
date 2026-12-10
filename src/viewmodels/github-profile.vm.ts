interface GitHubProfile {
  login: string;
  name: string | null;
  bio: string | null;
  company: string | null;
  location: string | null;
  blog: string;
  public_repos: number;
  public_gists: number;
  followers: number;
  following: number;
  created_at: string;
  html_url: string;
}

function isGitHubProfile(value: unknown): value is GitHubProfile {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const profile = value as Record<string, unknown>;
  return typeof profile.login === 'string' &&
    (typeof profile.name === 'string' || profile.name === null) &&
    (typeof profile.bio === 'string' || profile.bio === null) &&
    (typeof profile.company === 'string' || profile.company === null) &&
    (typeof profile.location === 'string' || profile.location === null) &&
    typeof profile.blog === 'string' &&
    typeof profile.public_repos === 'number' &&
    typeof profile.public_gists === 'number' &&
    typeof profile.followers === 'number' &&
    typeof profile.following === 'number' &&
    typeof profile.created_at === 'string' &&
    typeof profile.html_url === 'string';
}

export function normalizeGitHubUsername(input: string): string | null {
  let username = input.trim();
  const profileUrl = username.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/?#]+)/i);
  if (profileUrl?.[1]) username = profileUrl[1];

  if (
    username.length < 1 ||
    username.length > 39 ||
    !/^[a-z0-9-]+$/i.test(username) ||
    username.startsWith('-') ||
    username.endsWith('-') ||
    username.includes('--')
  ) {
    return null;
  }
  return username;
}

function display(value: string | null | undefined): string {
  return value?.replace(/\s+/g, ' ').trim().slice(0, 160) || '-';
}

export class GitHubProfileViewModel {
  constructor(private readonly fetchProfile: typeof fetch = fetch) {}

  async getProfile(input: string): Promise<string> {
    const username = normalizeGitHubUsername(input);
    if (!username) return 'Nama pengguna GitHub tidak valid. Gunakan .ghstalk <username>.';

    const response = await this.fetchProfile(
      `https://api.github.com/users/${encodeURIComponent(username)}`,
      {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'bot-wa-stickeraudio',
        },
        signal: AbortSignal.timeout(10_000),
      }
    );
    if (response.status === 404) return `Pengguna GitHub @${username} tidak ditemukan.`;
    if (!response.ok) {
      throw new Error(`GitHub API merespons HTTP ${response.status}.`);
    }

    const payload: unknown = await response.json();
    if (!isGitHubProfile(payload)) {
      throw new Error('Respons GitHub API tidak memiliki format profil yang dikenali.');
    }
    const joined = new Date(payload.created_at);
    const joinedDate = Number.isNaN(joined.getTime())
      ? '-'
      : joined.toLocaleDateString('id-ID', { timeZone: 'UTC' });

    return [
      `🐙 *Profil GitHub: ${display(payload.name)} (@${payload.login})*`,
      `• Bio: ${display(payload.bio)}`,
      `• Perusahaan: ${display(payload.company)}`,
      `• Lokasi: ${display(payload.location)}`,
      `• Repositori publik: ${payload.public_repos}`,
      `• Gist publik: ${payload.public_gists}`,
      `• Pengikut: ${payload.followers} | Mengikuti: ${payload.following}`,
      `• Bergabung: ${joinedDate}`,
      `• Blog: ${display(payload.blog)}`,
      `🔗 ${payload.html_url}`,
    ].join('\n');
  }
}
