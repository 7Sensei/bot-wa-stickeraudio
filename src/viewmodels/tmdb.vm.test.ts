import assert from 'node:assert/strict';
import test from 'node:test';
import {
  TmdbServiceError,
  type TmdbMediaSummary,
  type TmdbMovieDetail,
  type TmdbPersonDetail,
  type TmdbProviderGroups,
  type TmdbTvDetail,
} from '../models/tmdb.service.js';
import { TmdbViewModel } from './tmdb.vm.js';

const providers: TmdbProviderGroups = {
  flatrate: ['Netflix'],
  rent: ['Google Play'],
  buy: ['Apple TV'],
};

const movie: TmdbMovieDetail = {
  id: 872585,
  title: 'Oppenheimer',
  originalTitle: 'Oppenheimer',
  releaseDate: '2023-07-21',
  runtime: 180,
  voteAverage: 8.7,
  voteCount: 9000,
  genres: ['Drama', 'History'],
  tagline: 'A story',
  overview: 'Kisah seorang ilmuwan.',
  budget: 100_000_000,
  revenue: 250_000_000,
  cast: ['Cillian Murphy', 'Emily Blunt'],
  director: 'Christopher Nolan',
  trailerUrl: 'https://www.youtube.com/watch?v=trailer',
  providers,
  posterUrl: 'https://image.tmdb.org/t/p/w342/poster.jpg',
};

const tv: TmdbTvDetail = {
  id: 1399,
  title: 'Game of Thrones',
  originalTitle: 'Game of Thrones',
  firstAirDate: '2011-04-17',
  status: 'Ended',
  seasonCount: 8,
  episodeCount: 73,
  voteAverage: 8.5,
  genres: ['Drama', 'Fantasy'],
  overview: 'Kisah serial.',
  cast: ['Actor'],
  trailerUrl: 'https://www.youtube.com/watch?v=tv',
  providers,
  posterUrl: 'https://image.tmdb.org/t/p/w342/tv.jpg',
};

const person: TmdbPersonDetail = {
  id: 525,
  name: 'Christopher Nolan',
  knownForDepartment: 'Directing',
  birthday: '1970-07-30',
  placeOfBirth: 'London',
  biography: 'Sutradara film.',
  profileUrl: 'https://image.tmdb.org/t/p/w342/person.jpg',
  popularWorks: [{
    id: 872585,
    mediaType: 'movie',
    title: 'Oppenheimer',
    year: '2023',
    voteAverage: 8.7,
    popularity: 30,
  }],
};

const results: TmdbMediaSummary[] = [{
  id: 872585,
  mediaType: 'movie',
  title: 'Oppenheimer',
  year: '2023',
  overview: 'Sinopsis',
  voteAverage: 8.7,
  popularity: 25,
  imageUrl: 'https://image.tmdb.org/t/p/w342/poster.jpg',
}];

function makeViewModel(overrides: {
  searchMulti?: (query: string) => Promise<TmdbMediaSummary[]>;
  getMovieDetail?: (id: number) => Promise<TmdbMovieDetail>;
  getTvDetail?: (id: number) => Promise<TmdbTvDetail>;
  getPersonDetail?: (id: number) => Promise<TmdbPersonDetail>;
  getTrending?: (category: 'trending' | 'now_playing' | 'upcoming' | 'on_the_air') => Promise<TmdbMediaSummary[]>;
  getRecommendations?: (type: 'movie' | 'tv', id: number) => Promise<TmdbMediaSummary[]>;
  getRate?: (currency: string) => Promise<{ baseCode: string; idrRate: number; lastUpdateUtc: string }>;
} = {}): TmdbViewModel {
  return new TmdbViewModel(
    {
      searchMulti: overrides.searchMulti || (async () => results),
      getMovieDetail: overrides.getMovieDetail || (async () => movie),
      getTvDetail: overrides.getTvDetail || (async () => tv),
      getPersonDetail: overrides.getPersonDetail || (async () => person),
      getTrending: overrides.getTrending || (async () => results),
      getRecommendations: overrides.getRecommendations || (async () => results),
    },
    {
      getRate: overrides.getRate || (async () => ({
        baseCode: 'USD',
        idrRate: 15_000,
        lastUpdateUtc: 'Fri, 11 Dec 2026 00:00:00 +0000',
      })),
    }
  );
}

test('shows usage help and searches movies, TV, and people with IDs and types', async () => {
  const viewModel = makeViewModel();
  const help = await viewModel.handleCommand([]);
  assert.match(help, /\.tmdb movie <id>/);
  assert.match(help, /\.tmdb rekomen/);
  assert.match(help, /Sumber: TMDB \(The Movie Database\)/);

  const search = await viewModel.handleCommand(['search', 'Oppenheimer']);
  assert.match(search, /Oppenheimer/);
  assert.match(search, /movie/);
  assert.match(search, /ID: 872585/);

  const implicitSearch = await viewModel.handleCommand(['Christopher', 'Nolan']);
  assert.match(implicitSearch, /Hasil TMDB: Christopher Nolan/);
});

test('formats movie budget, revenue, and gross difference in USD and IDR and returns poster URL', async () => {
  let currency = '';
  const result = await makeViewModel({
    getRate: async (code) => {
      currency = code;
      return { baseCode: 'USD', idrRate: 15_000, lastUpdateUtc: 'today' };
    },
  }).handleCommandResult(['movie', '872585']);

  assert.equal(currency, 'USD');
  assert.equal(result.imageUrl, movie.posterUrl);
  assert.match(result.text, /\$100,000,000 \(± Rp\s1\.500\.000\.000\.000\)/);
  assert.match(result.text, /\$250,000,000 \(± Rp\s3\.750\.000\.000\.000\)/);
  assert.match(result.text, /\+\$150,000,000 \(± Rp\s2\.250\.000\.000\.000\)/);
  assert.match(result.text, /Pemeran: Cillian Murphy, Emily Blunt/);
  assert.match(result.text, /Sutradara: Christopher Nolan/);
  assert.match(result.text, /Netflix/);
  assert.match(result.text, /https:\/\/www\.youtube\.com\/watch\?v=trailer/);
  assert.match(result.text, /Sumber: TMDB \(The Movie Database\)/);
});

test('falls back to USD when exchange-rate lookup fails', async () => {
  const result = await makeViewModel({
    getRate: async () => { throw new Error('offline'); },
  }).handleCommandResult(['movie', '872585']);

  assert.match(result.text, /\$100,000,000/);
  assert.doesNotMatch(result.text, /Rp/);
  assert.equal(result.imageUrl, movie.posterUrl);
});

test('formats TV and person details with w342 media URLs', async () => {
  const viewModel = makeViewModel();
  const tvResult = await viewModel.handleCommandResult(['tv', '1399']);
  assert.equal(tvResult.imageUrl, tv.posterUrl);
  assert.match(tvResult.text, /Game of Thrones/);
  assert.match(tvResult.text, /Season: 8 \| Episode: 73/);
  assert.match(tvResult.text, /Platform legal di Indonesia/);

  const personResult = await viewModel.handleCommandResult(['person', '525']);
  assert.equal(personResult.imageUrl, person.profileUrl);
  assert.match(personResult.text, /Christopher Nolan/);
  assert.match(personResult.text, /Oppenheimer/);
});

test('supports trending aliases, recommendations, and image-free lists', async () => {
  const categories: string[] = [];
  let recommendationArgs: [string, number] | null = null;
  const viewModel = makeViewModel({
    getTrending: async (category) => {
      categories.push(category);
      return results;
    },
    getRecommendations: async (type, id) => {
      recommendationArgs = [type, id];
      return results;
    },
  });

  for (const command of ['trending', 'bioskop', 'upcoming', 'airing']) {
    const result = await viewModel.handleCommandResult([command]);
    assert.match(result.text, /Oppenheimer/);
    assert.equal(result.imageUrl, undefined);
  }
  const recommendations = await viewModel.handleCommand(['rekomen', 'tv', '1399']);
  assert.match(recommendations, /Oppenheimer/);
  assert.deepEqual(categories, ['trending', 'now_playing', 'upcoming', 'on_the_air']);
  assert.deepEqual(recommendationArgs, ['tv', 1399]);
});

test('reports TMDB service errors and validates detail arguments', async () => {
  const failed = makeViewModel({
    searchMulti: async () => {
      throw new TmdbServiceError('rate-limit', 'TMDB membatasi jumlah permintaan.');
    },
  });
  assert.match(await failed.handleCommand(['Dune']), /TMDB membatasi jumlah permintaan/);

  const invalid = await makeViewModel().handleCommandResult(['movie', '0']);
  assert.match(invalid.text, /Gunakan \.tmdb movie <id>/);
  assert.equal(invalid.imageUrl, undefined);
});
