import assert from 'node:assert/strict';
import test from 'node:test';
import { config } from '../config/index.js';
import {
  FreeFireService,
  FreeFireServiceError,
  type FreeFireServiceOptions,
} from './freefire.service.js';

function jsonResponse(
  payload: unknown,
  status = 200,
  headers: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(payload), { status, headers });
}

function serviceWith(
  respond: (url: URL) => Response | Promise<Response>,
  options: Omit<FreeFireServiceOptions, 'fetcher'> = {}
): {
  service: FreeFireService;
  requests: Array<{ url: URL; headers: Headers }>;
} {
  const requests: Array<{ url: URL; headers: Headers }> = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    requests.push({ url, headers: new Headers(init?.headers) });
    return respond(url);
  };
  return { service: new FreeFireService({ apiKey: 'ffc-test-key', ...options, fetcher }), requests };
}

const playerInfo = {
  basicInfo: {
    accountId: '10000001',
    nickname: 'Player One',
    level: 72,
    rank: 306,
    maxRank: 320,
    csRank: 18,
    csMaxRank: 20,
    rankingPoints: 4500,
    region: 'SG',
    liked: 1234,
    title: 'Champion',
    badgeId: 'badge-1',
    bannerId: 'banner-1',
  },
  clanBasicInfo: {
    clanId: 'guild-1',
    clanName: 'Guild One',
    clanLevel: 5,
    memberNum: 48,
    capacity: 50,
  },
  petInfo: {
    id: 'pet-1',
    skinId: 'skin-1',
    selectedSkillId: 'skill-1',
    level: 5,
    exp: 1400,
    isSelected: true,
  },
  creditScoreInfo: { creditScore: 100 },
  socialInfo: { signature: 'Ready to play' },
};

test('keeps FREEFIRE_API_KEY non-enumerable and immutable on config', () => {
  const descriptor = Object.getOwnPropertyDescriptor(config, 'freefireApiKey');
  assert.equal(typeof config.freefireApiKey, 'string');
  assert.equal(descriptor?.enumerable, false);
  assert.equal(descriptor?.writable, false);
  assert.equal(descriptor?.configurable, false);
  assert.equal(Object.keys(config).includes('freefireApiKey'), false);
  assert.equal(JSON.stringify(config).includes('"freefireApiKey"'), false);
});

test('sends the API key and documented User-Agent, defaults to sg, and maps id to sg', async () => {
  const { service, requests } = serviceWith(() => jsonResponse(playerInfo));
  const result = await service.getPlayerInfo('10000001');
  await service.getPlayerInfo('10000002', 'id');

  assert.equal(result.basicInfo.nickname, 'Player One');
  assert.equal(result.basicInfo.region, 'SG');
  assert.equal(result.clanBasicInfo?.clanName, 'Guild One');
  assert.equal(result.petInfo?.selectedSkillId, 'skill-1');
  assert.equal(result.creditScoreInfo?.creditScore, 100);
  assert.equal(result.socialInfo?.signature, 'Ready to play');
  assert.equal(requests.length, 2);
  assert.equal(requests[0]?.url.href, 'https://developers.freefirecommunity.com/api/v1/info?region=sg&uid=10000001');
  assert.equal(requests[1]?.url.searchParams.get('region'), 'sg');
  for (const request of requests) {
    assert.equal(request.headers.get('x-api-key'), 'ffc-test-key');
    assert.equal(
      request.headers.get('User-Agent'),
      'StickeraudioCompanion/1.0 (+https://github.com/7Sensei)'
    );
    assert.ok((request.headers.get('User-Agent') || '').length >= 10);
  }
});

test('validates UID and region before making a request', async () => {
  const { service, requests } = serviceWith(() => jsonResponse(playerInfo));
  await assert.rejects(service.getPlayerInfo('1234'), (error: unknown) =>
    error instanceof FreeFireServiceError && error.code === 'invalid-uid'
  );
  await assert.rejects(service.getPlayerInfo('1234567890123456'), (error: unknown) =>
    error instanceof FreeFireServiceError && error.code === 'invalid-uid'
  );
  await assert.rejects(service.getPlayerInfo('10000001', 'eu' as 'sg'), (error: unknown) =>
    error instanceof FreeFireServiceError && error.code === 'invalid-region'
  );
  assert.equal(requests.length, 0);
});

test('normalizes Solo, Duo, and Squad career statistics and safely calculates K/D', async () => {
  const { service, requests } = serviceWith(() => jsonResponse({
    brCareer_solo: {
      games: 10,
      wins: 2,
      kills: 18,
      deaths: 5,
      headshotKills: 8,
      top3: 3,
      top5: 6,
      top10: 9,
    },
    brCareer_duo: {
      matches: '20',
      booyahs: 4,
      eliminations: 30,
      deaths: 0,
      headshots: 11,
      top3Placements: 7,
      top5Placements: 13,
      top10Placements: 18,
    },
    brCareer_squad: {
      gamesPlayed: 40,
      winCount: 6,
      totalKills: 54,
      deathCount: 27,
      headshotCount: 22,
    },
  }));
  const result = await service.getPlayerStats('10000001', 'id');

  assert.equal(result.brCareer_solo.gamesPlayed, 10);
  assert.equal(result.brCareer_solo.kdRatio, 3.6);
  assert.equal(result.brCareer_solo.top10, 9);
  assert.equal(result.brCareer_duo.gamesPlayed, 20);
  assert.equal(result.brCareer_duo.kdRatio, null);
  assert.equal(result.brCareer_duo.top5, 13);
  assert.equal(result.brCareer_squad.wins, 6);
  assert.equal(result.brCareer_squad.kdRatio, 2);
  assert.equal(requests[0]?.url.searchParams.get('region'), 'sg');
});

test('parses ban status from data or root and requests English output', async () => {
  const { service, requests } = serviceWith((url) =>
    url.searchParams.get('uid') === '10000001'
      ? jsonResponse({ status: 'ok', data: { is_banned: 1, period: 90 } })
      : jsonResponse({ is_banned: 0, period: 0 })
  );
  const banned = await service.checkBanStatus('10000001');
  const safe = await service.checkBanStatus('10000002');

  assert.deepEqual(banned, { isBanned: true, period: 90, status: 'ok' });
  assert.equal(safe.isBanned, false);
  assert.equal(requests[0]?.url.pathname, '/api/v1/bancheck');
  assert.equal(requests[0]?.url.searchParams.get('lang'), 'en');
});

test('parses wishlist entries and Craftland map_info while encoding map codes', async () => {
  const { service, requests } = serviceWith((url) =>
    url.pathname.endsWith('/wishlist')
      ? jsonResponse({
        wishlist_items: [
          { itemId: 'skin-1', itemName: 'Dragon AK', itemType: 'Weapon', imageUrl: 'https://img.test/ak.png' },
        ],
      })
      : jsonResponse({
        map_info: { mapName: 'Training Arena', creator: 'Map Maker', likes: 42 },
      })
  );
  const wishlist = await service.getPlayerWishlist('10000001');
  const map = await service.getCraftlandMap('MAP CODE/42', 'br');

  assert.deepEqual(wishlist, [{
    id: 'skin-1',
    name: 'Dragon AK',
    type: 'Weapon',
    imageUrl: 'https://img.test/ak.png',
  }]);
  assert.equal(map.mapName, 'Training Arena');
  assert.equal(requests[0]?.url.searchParams.get('region'), 'sg');
  assert.equal(requests[1]?.url.searchParams.get('code'), 'MAP CODE/42');
  assert.equal(requests[1]?.url.searchParams.get('region'), 'br');
});

test('uses 15-minute caches for player endpoints and a one-hour cache for Craftland', async () => {
  let now = 0;
  const calls = new Map<string, number>();
  const { service } = serviceWith(
    (url) => {
      calls.set(url.pathname, (calls.get(url.pathname) || 0) + 1);
      return url.pathname.endsWith('/craftland')
        ? jsonResponse({ map_info: { mapName: 'Arena' } })
        : jsonResponse(playerInfo);
    },
    { now: () => now }
  );

  await service.getPlayerInfo('10000001');
  await service.getPlayerInfo('10000001');
  await service.getCraftlandMap('MAP42');
  await service.getCraftlandMap('MAP42');
  assert.equal(calls.get('/api/v1/info'), 1);
  assert.equal(calls.get('/api/v1/craftland'), 1);

  now += 15 * 60 * 1000 + 1;
  await service.getPlayerInfo('10000001');
  await service.getCraftlandMap('MAP42');
  assert.equal(calls.get('/api/v1/info'), 2);
  assert.equal(calls.get('/api/v1/craftland'), 1);

  now += 45 * 60 * 1000;
  await service.getCraftlandMap('MAP42');
  assert.equal(calls.get('/api/v1/craftland'), 2);
});

test('reports an empty API key without making a network request', async () => {
  let called = false;
  const service = new FreeFireService({
    apiKey: '',
    fetcher: async () => {
      called = true;
      return jsonResponse(playerInfo);
    },
  });
  await assert.rejects(service.getPlayerInfo('10000001'), (error: unknown) =>
    error instanceof FreeFireServiceError &&
    error.code === 'AUTH_001' &&
    /FREEFIRE_API_KEY belum diisi/.test(error.message)
  );
  assert.equal(called, false);
});

test('maps documented API errors and includes Retry-After for rate limits', async () => {
  const cases: Array<{
    code: string;
    status: number;
    message: string;
    headers?: Record<string, string>;
    expectedCode?: string;
  }> = [
    { code: 'AUTH_001', status: 401, message: 'FREEFIRE_API_KEY belum diisi' },
    { code: 'AUTH_002', status: 401, message: 'tidak valid' },
    { code: 'AUTH_003', status: 403, message: 'nonaktif' },
    { code: 'AUTH_004', status: 403, message: 'kedaluwarsa' },
    { code: 'FW_001', status: 403, message: 'User-Agent' },
    { code: 'FW_002', status: 403, message: 'firewall' },
    { code: 'FW_003', status: 403, message: 'firewall' },
    { code: 'FW_004', status: 429, message: 'setelah 30 detik', headers: { 'Retry-After': '30' } },
    { code: 'RATE_001', status: 429, message: 'setelah 45 detik', headers: { 'Retry-After': '45' } },
    { code: 'QUOTA_001', status: 429, message: 'Kuota bulanan' },
    { code: 'PARAM_001', status: 400, message: 'Parameter' },
    { code: 'RES_001', status: 404, message: 'tidak ditemukan' },
    { code: 'SYS_001', status: 500, message: 'gangguan internal' },
    { code: 'SYS_002', status: 502, message: 'tidak tersedia' },
    { code: 'SYS_003', status: 504, message: 'terlalu lama' },
  ];

  for (const item of cases) {
    const { service } = serviceWith(() =>
      jsonResponse({ success: false, code: item.code, message: 'API error' }, item.status, item.headers)
    );
    await assert.rejects(service.getPlayerInfo('10000001'), (error: unknown) =>
      error instanceof FreeFireServiceError &&
      error.code === item.code &&
      error.message.includes(item.message)
    );
  }
});

test('reports network failures in Indonesian', async () => {
  const { service } = serviceWith(() => {
    throw new Error('offline');
  });
  await assert.rejects(service.getPlayerInfo('10000001'), (error: unknown) =>
    error instanceof FreeFireServiceError &&
    error.code === 'network-error' &&
    /Tidak dapat menghubungi Free Fire Community API/.test(error.message)
  );
});
