import assert from 'node:assert/strict';
import test from 'node:test';
import { MyAnimeListViewModel } from './myanimelist.vm.js';

const animeSearchResponse = {
  data: [
    {
      node: {
        id: 5114,
        title: 'Fullmetal Alchemist: Brotherhood',
        start_date: '2009-04-05',
        mean: 9.1,
        rank: 1,
        num_episodes: 64,
        status: 'finished_airing',
        media_type: 'tv',
        genres: [{ id: 1, name: 'Action' }, { id: 2, name: 'Adventure' }],
      },
    },
  ],
};

test('requires a title and MAL client ID before making a request', async () => {
  let requests = 0;
  const viewModel = new MyAnimeListViewModel('test-client-id', async () => {
    requests++;
    return Response.json(animeSearchResponse);
  });

  assert.match(await viewModel.searchAnime(''), /Gunakan \.anime/);
  assert.match(await new MyAnimeListViewModel('').searchAnime('Naruto'), /MAL_CLIENT_ID/);
  assert.equal(requests, 0);
});

test('searches the official MAL v2 endpoint and formats anime metadata', async () => {
  let requestedUrl: URL | undefined;
  let requestedClientId: string | null = null;
  const viewModel = new MyAnimeListViewModel('test-client-id', async (input, init) => {
    requestedUrl = new URL(
      typeof input === 'string' || input instanceof URL ? input : input.url
    );
    requestedClientId = new Headers(init?.headers).get('X-MAL-CLIENT-ID');
    return Response.json(animeSearchResponse);
  });

  const result = await viewModel.searchAnime('Fullmetal Alchemist');

  assert.equal(requestedUrl?.origin, 'https://api.myanimelist.net');
  assert.equal(requestedUrl?.pathname, '/v2/anime');
  assert.equal(requestedUrl?.searchParams.get('q'), 'Fullmetal Alchemist');
  assert.equal(requestedUrl?.searchParams.get('limit'), '5');
  assert.equal(requestedClientId, 'test-client-id');
  assert.match(result, /Fullmetal Alchemist: Brotherhood/);
  assert.match(result, /Skor: 9\.10 \| Peringkat: #1/);
  assert.match(result, /https:\/\/myanimelist\.net\/anime\/5114/);
  assert.doesNotMatch(result, /synopsis/i);
});

test('gets anime rankings with a documented ranking type', async () => {
  let requestedUrl: URL | undefined;
  const viewModel = new MyAnimeListViewModel('test-client-id', async (input) => {
    requestedUrl = new URL(
      typeof input === 'string' || input instanceof URL ? input : input.url
    );
    return Response.json({
      data: [
        {
          node: { id: 5114, title: 'Fullmetal Alchemist: Brotherhood', mean: 9.1 },
          ranking: { rank: 1 },
        },
      ],
    });
  });

  const result = await viewModel.getAnimeRanking('airing');

  assert.equal(requestedUrl?.pathname, '/v2/anime/ranking');
  assert.equal(requestedUrl?.searchParams.get('ranking_type'), 'airing');
  assert.match(result, /Ranking anime: airing/);
  assert.match(result, /Peringkat: #1/);
});

test('gets seasonal anime for the requested year and season', async () => {
  let requestedUrl: URL | undefined;
  const viewModel = new MyAnimeListViewModel('test-client-id', async (input) => {
    requestedUrl = new URL(
      typeof input === 'string' || input instanceof URL ? input : input.url
    );
    return Response.json(animeSearchResponse);
  });

  const result = await viewModel.getSeasonalAnime('summer 2026');

  assert.equal(requestedUrl?.pathname, '/v2/anime/season/2026/summer');
  assert.equal(requestedUrl?.searchParams.get('sort'), 'anime_score');
  assert.match(result, /Anime musim summer 2026/);
});

test('searches and ranks manga using the public MAL endpoints', async () => {
  const requestedUrls: URL[] = [];
  const viewModel = new MyAnimeListViewModel('test-client-id', async (input) => {
    const url = new URL(
      typeof input === 'string' || input instanceof URL ? input : input.url
    );
    requestedUrls.push(url);
    return Response.json({
      data: [
        {
          node: {
            id: 2,
            title: 'Berserk',
            start_date: '1989-08-25',
            mean: 9.5,
            num_volumes: 0,
            num_chapters: 0,
            status: 'currently_publishing',
            media_type: 'manga',
          },
          ranking: { rank: 1 },
        },
      ],
    });
  });

  assert.match(await viewModel.searchManga('Berserk'), /https:\/\/myanimelist\.net\/manga\/2/);
  assert.match(await viewModel.getMangaRanking('manhwa'), /Ranking manga: manhwa/);
  assert.equal(requestedUrls[0]?.pathname, '/v2/manga');
  assert.equal(requestedUrls[0]?.searchParams.get('q'), 'Berserk');
  assert.equal(requestedUrls[1]?.pathname, '/v2/manga/ranking');
  assert.equal(requestedUrls[1]?.searchParams.get('ranking_type'), 'manhwa');
});

test('gets anime details by MAL ID without requesting its synopsis', async () => {
  let requestedUrl: URL | undefined;
  const viewModel = new MyAnimeListViewModel('test-client-id', async (input) => {
    requestedUrl = new URL(
      typeof input === 'string' || input instanceof URL ? input : input.url
    );
    return Response.json({
      id: 5114,
      title: 'Fullmetal Alchemist: Brotherhood',
      start_date: '2009-04-05',
      end_date: '2010-07-04',
      mean: 9.1,
      rank: 1,
      num_list_users: 3000000,
      num_episodes: 64,
      status: 'finished_airing',
      media_type: 'tv',
      rating: 'r',
      average_episode_duration: 1440,
      start_season: { year: 2009, season: 'spring' },
      genres: [{ id: 1, name: 'Action' }],
      studios: [{ id: 4, name: 'Bones' }],
    });
  });

  const result = await viewModel.getAnimeDetails('5114');

  assert.equal(requestedUrl?.pathname, '/v2/anime/5114');
  assert.match(requestedUrl?.searchParams.get('fields') || '', /studios/);
  assert.doesNotMatch(requestedUrl?.searchParams.get('fields') || '', /synopsis/);
  assert.match(result, /Studio: Bones/);
  assert.match(result, /https:\/\/myanimelist\.net\/anime\/5114/);
});

test('gets manga details including authors and serialization by MAL ID', async () => {
  let requestedUrl: URL | undefined;
  const viewModel = new MyAnimeListViewModel('test-client-id', async (input) => {
    requestedUrl = new URL(
      typeof input === 'string' || input instanceof URL ? input : input.url
    );
    return Response.json({
      id: 2,
      title: 'Berserk',
      start_date: '1989-08-25',
      mean: 9.5,
      rank: 1,
      num_volumes: 0,
      num_chapters: 0,
      status: 'currently_publishing',
      media_type: 'manga',
      authors: [{ first_name: 'Kentaro', last_name: 'Miura' }],
      serialization: [{ name: 'Young Animal' }],
    });
  });

  const result = await viewModel.getMangaDetails('2');

  assert.equal(requestedUrl?.pathname, '/v2/manga/2');
  assert.match(requestedUrl?.searchParams.get('fields') || '', /authors\{first_name,last_name\}/);
  assert.match(result, /Penulis: Kentaro Miura/);
  assert.match(result, /Serialisasi: Young Animal/);
  assert.match(result, /https:\/\/myanimelist\.net\/manga\/2/);
});

test('validates MAL detail IDs and reports missing records', async () => {
  let requests = 0;
  const viewModel = new MyAnimeListViewModel('test-client-id', async () => {
    requests++;
    return new Response('', { status: 404 });
  });

  assert.match(await viewModel.getAnimeDetails('../2'), /Gunakan \.animeinfo/);
  assert.match(await viewModel.getMangaDetails('0'), /Gunakan \.mangainfo/);
  assert.equal(requests, 0);
  assert.match(await viewModel.getAnimeDetails('123'), /Anime dengan ID 123 tidak ditemukan/);
});

test('handles empty search results and service rate limits', async () => {
  const emptyResults = new MyAnimeListViewModel('test-client-id', async () =>
    Response.json({ data: [] })
  );
  const limited = new MyAnimeListViewModel('test-client-id', async () =>
    new Response('', { status: 429 })
  );

  assert.match(await emptyResults.searchAnime('no match'), /tidak ditemukan/);
  assert.match(await limited.searchAnime('Naruto'), /membatasi permintaan/);
});

test('surfaces malformed successful responses instead of formatting invalid data', async () => {
  const viewModel = new MyAnimeListViewModel('test-client-id', async () =>
    Response.json({ data: [{ node: { id: 'invalid', title: 'Anime' } }] })
  );

  await assert.rejects(viewModel.searchAnime('Anime'), /format daftar yang dikenali/);
});
