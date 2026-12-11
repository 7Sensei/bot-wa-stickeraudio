import assert from 'node:assert/strict';
import test from 'node:test';
import {
  TmdbService,
  TmdbServiceError,
  type TmdbTrendingCategory,
} from './tmdb.service.js';

function response(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function summary(id: number, mediaType: 'movie' | 'tv' | 'person' = 'movie') {
  return {
    id,
    media_type: mediaType,
    title: `Film ${id}`,
    name: `Serial ${id}`,
    release_date: '2025-01-02',
    first_air_date: '2024-02-03',
    poster_path: '/poster.jpg',
    profile_path: '/profile.jpg',
    overview: 'Sinopsis',
    vote_average: 8.2,
    popularity: 15,
  };
}

test('uses v3 API key query parameter and searches six localized results', async () => {
  const requests: URL[] = [];
  const service = new TmdbService({
    apiKey: 'v3-test-key',
    fetcher: async (input) => {
      requests.push(new URL(String(input)));
      return response({ results: Array.from({ length: 9 }, (_, index) => summary(index + 1)) });
    },
  });

  const results = await service.searchMulti('Dune & Arrakis');
  assert.equal(results.length, 6);
  assert.equal(results[0]?.mediaType, 'movie');
  assert.equal(results[0]?.imageUrl, 'https://image.tmdb.org/t/p/w342/poster.jpg');
  assert.equal(requests[0]?.searchParams.get('api_key'), 'v3-test-key');
  assert.equal(requests[0]?.searchParams.get('query'), 'Dune & Arrakis');
  assert.equal(requests[0]?.searchParams.get('language'), 'id-ID');
  assert.equal(requests[0]?.searchParams.get('include_adult'), 'false');
});

test('uses Bearer authentication for JWT tokens', async () => {
  let authorization = '';
  let url = new URL('https://invalid.example');
  const service = new TmdbService({
    apiKey: 'eyJhbGciOi.test-token',
    fetcher: async (input, init) => {
      url = new URL(String(input));
      authorization = new Headers(init?.headers).get('authorization') || '';
      return response({ results: [] });
    },
  });

  await service.searchMulti('Arrival');
  assert.equal(authorization, 'Bearer eyJhbGciOi.test-token');
  assert.equal(url.searchParams.has('api_key'), false);
});

test('parses movie details, w342 poster, credits, official trailer, providers, and English overview fallback', async () => {
  const requests: URL[] = [];
  const service = new TmdbService({
    apiKey: 'test',
    fetcher: async (input) => {
      const url = new URL(String(input));
      requests.push(url);
      if (url.searchParams.get('language') === 'en-US') {
        return response({ overview: 'English overview' });
      }
      return response({
        title: 'Film Indonesia',
        original_title: 'Original title',
        release_date: '2024-05-06',
        runtime: 120,
        vote_average: 8.4,
        vote_count: 1000,
        genres: [{ name: 'Drama' }],
        tagline: 'Tagline',
        overview: '',
        budget: 200_000_000,
        revenue: 450_000_000,
        poster_path: '/movie.jpg',
        credits: {
          cast: Array.from({ length: 7 }, (_, index) => ({ name: `Aktor ${index}` })),
          crew: [{ name: 'Sutradara', job: 'Director' }],
        },
        videos: {
          results: [
            { site: 'YouTube', type: 'Trailer', key: 'unofficial' },
            { site: 'YouTube', type: 'Trailer', key: 'official', official: true },
            { site: 'Vimeo', type: 'Trailer', key: 'ignored' },
          ],
        },
        'watch/providers': {
          results: {
            ID: {
              flatrate: [{ provider_name: 'Netflix' }],
              rent: [{ provider_name: 'Google Play' }],
              buy: [{ provider_name: 'Apple TV' }],
            },
          },
        },
      });
    },
  });

  const movie = await service.getMovieDetail(872585);
  assert.equal(movie.title, 'Film Indonesia');
  assert.equal(movie.overview, 'English overview');
  assert.equal(movie.budget, 200_000_000);
  assert.equal(movie.revenue, 450_000_000);
  assert.equal(movie.cast.length, 5);
  assert.equal(movie.director, 'Sutradara');
  assert.equal(movie.trailerUrl, 'https://www.youtube.com/watch?v=official');
  assert.deepEqual(movie.providers, {
    flatrate: ['Netflix'],
    rent: ['Google Play'],
    buy: ['Apple TV'],
  });
  assert.equal(movie.posterUrl, 'https://image.tmdb.org/t/p/w342/movie.jpg');
  assert.equal(requests.length, 2);
  assert.equal(requests[0]?.searchParams.get('language'), 'id-ID');
  assert.equal(requests[0]?.searchParams.get('append_to_response'), 'credits,videos,watch/providers');
  assert.equal(requests[1]?.searchParams.get('language'), 'en-US');
});

test('parses TV details and person profile with w342 media and popular credits', async () => {
  const service = new TmdbService({
    apiKey: 'test',
    fetcher: async (input) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith('/tv/1399')) {
        return response({
          name: 'Serial Indonesia',
          original_name: 'Original series',
          first_air_date: '2020-01-01',
          status: 'Returning Series',
          number_of_seasons: 3,
          number_of_episodes: 24,
          vote_average: 8.9,
          genres: [{ name: 'Drama' }],
          overview: 'Ringkasan serial',
          poster_path: '/tv.jpg',
          credits: { cast: [{ name: 'Pemeran TV' }] },
          'watch/providers': { results: { ID: { flatrate: [{ provider_name: 'Vidio' }] } } },
        });
      }
      return response({
        name: 'Aktor Populer',
        known_for_department: 'Acting',
        birthday: '1980-03-04',
        place_of_birth: 'Jakarta',
        biography: 'Biografi',
        profile_path: '/person.jpg',
        combined_credits: {
          cast: [
            { id: 2, media_type: 'movie', title: 'Film kedua', popularity: 20, vote_average: 7 },
            { id: 1, media_type: 'tv', name: 'Serial pertama', popularity: 50, vote_average: 8 },
          ],
          crew: [{ id: 3, media_type: 'movie', title: 'Film ketiga', popularity: 10, vote_average: 9 }],
        },
      });
    },
  });

  const tv = await service.getTvDetail(1399);
  assert.equal(tv.title, 'Serial Indonesia');
  assert.equal(tv.seasonCount, 3);
  assert.equal(tv.episodeCount, 24);
  assert.equal(tv.posterUrl, 'https://image.tmdb.org/t/p/w342/tv.jpg');
  assert.deepEqual(tv.providers.flatrate, ['Vidio']);

  const person = await service.getPersonDetail(31);
  assert.equal(person.profileUrl, 'https://image.tmdb.org/t/p/w342/person.jpg');
  assert.equal(person.knownForDepartment, 'Acting');
  assert.equal(person.popularWorks[0]?.title, 'Serial pertama');
  assert.equal(person.popularWorks.length, 3);
});

test('fetches all trending variants and limits recommendations', async () => {
  const requested: URL[] = [];
  const service = new TmdbService({
    apiKey: 'test',
    fetcher: async (input) => {
      requested.push(new URL(String(input)));
      return response({ results: Array.from({ length: 8 }, (_, index) => summary(index + 1)) });
    },
  });

  const categories: TmdbTrendingCategory[] = [
    'trending',
    'now_playing',
    'upcoming',
    'on_the_air',
  ];
  for (const category of categories) {
    assert.equal((await service.getTrending(category)).length, 6);
  }
  assert.equal((await service.getRecommendations('movie', 10)).length, 5);
  assert.deepEqual(
    requested.map((url) => url.pathname),
    [
      '/3/trending/all/day',
      '/3/movie/now_playing',
      '/3/movie/upcoming',
      '/3/tv/on_the_air',
      '/3/movie/10/recommendations',
    ]
  );
  assert.equal(requested[1]?.searchParams.get('region'), 'ID');
  assert.equal(requested[3]?.searchParams.get('language'), 'id-ID');
});

test('caches successful endpoint responses for three hours', async () => {
  let now = 0;
  let calls = 0;
  const service = new TmdbService({
    apiKey: 'test',
    now: () => now,
    fetcher: async () => {
      calls += 1;
      return response({ results: [summary(calls)] });
    },
  });

  assert.equal((await service.searchMulti('Dune'))[0]?.id, 1);
  assert.equal((await service.searchMulti('Dune'))[0]?.id, 1);
  now += 3 * 60 * 60 * 1000;
  assert.equal((await service.searchMulti('Dune'))[0]?.id, 2);
  assert.equal(calls, 2);
});

test('reports missing credentials, unauthorized, missing ID, and rate-limit errors', async () => {
  let calls = 0;
  const missingKey = new TmdbService({
    apiKey: '',
    fetcher: async () => {
      calls += 1;
      return response({});
    },
  });
  await assert.rejects(
    missingKey.searchMulti('Dune'),
    (error: unknown) => error instanceof TmdbServiceError && error.code === 'missing-api-key'
  );
  assert.equal(calls, 0);

  for (const [status, code] of [[401, 'unauthorized'], [404, 'not-found'], [429, 'rate-limit']] as const) {
    const service = new TmdbService({
      apiKey: 'test',
      fetcher: async () => response({}, status),
    });
    await assert.rejects(
      service.getMovieDetail(1),
      (error: unknown) => error instanceof TmdbServiceError && error.code === code
    );
  }
});
