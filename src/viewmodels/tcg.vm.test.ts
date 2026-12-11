import assert from 'node:assert/strict';
import test from 'node:test';
import {
  TcgServiceError,
  type TcgPriceHistoryEntry,
  type TcgProduct,
  type TcgProductDetail,
  type TcgSet,
  type TcgSummary,
} from '../models/tcg.service.js';
import { TcgViewModel } from './tcg.vm.js';

const products: TcgProduct[] = [{
  id: '253325',
  name: 'Monkey D. Luffy',
  code: 'OP03-070',
  type: 'Character',
  tcgName: 'One Piece Card Game',
  setName: 'Pillars of Strength',
  prices: [{ printing: 'Normal', low: 1.1, mid: 1.5, high: 2, market: 1.4 }],
  imageUrl: 'https://cards.example/luffy.jpg',
  isSilhouette: false,
}];

const detail: TcgProductDetail = {
  ...products[0]!,
  prices: [
    { printing: 'Normal', low: 1, mid: 2, high: 3, market: 2 },
    { printing: 'Foil', low: 5, mid: 6, high: 7, market: 6 },
  ],
  attributes: {
    Description: '<b>Rush</b><br><i>When played</i>',
    Artist: 'Eiichiro Oda',
    Color: 'Red',
    Level: 5,
  },
};

const sets: TcgSet[] = [{
  id: 'op03',
  name: 'Pillars of Strength',
  code: 'OP03',
  releaseDate: '2023-06-30',
}];

const history: TcgPriceHistoryEntry[] = [{
  date: '2026-12-11',
  printing: 'Normal',
  market: 1.5,
  mid: 1.6,
}];

function makeViewModel(overrides: {
  getTcgs?: () => Promise<TcgSummary[]>;
  getSets?: (tcg: string) => Promise<TcgSet[]>;
  searchProducts?: (params: { tcg?: string; query: string; type?: 'card' | 'sealed' }) => Promise<TcgProduct[]>;
  getProductDetail?: (id: string | number) => Promise<TcgProductDetail>;
  getPriceHistory?: (id: string | number) => Promise<TcgPriceHistoryEntry[]>;
} = {}): TcgViewModel {
  return new TcgViewModel({
    getTcgs: overrides.getTcgs || (async () => [{ name: 'One Piece Card Game', slug: 'one-piece' }]),
    getSets: overrides.getSets || (async () => sets),
    searchProducts: overrides.searchProducts || (async () => products),
    getProductDetail: overrides.getProductDetail || (async () => detail),
    getPriceHistory: overrides.getPriceHistory || (async () => history),
  });
}

test('shows command guide and lists all available TCG names and slugs', async () => {
  const guide = await makeViewModel().execute([]);
  assert.match(guide, /\.tcg list/);
  assert.match(guide, /pokemon \(pkmn\)/);

  const tcgs = Array.from({ length: 21 }, (_, index) => ({
    name: `Game ${index + 1}`,
    slug: `game-${index + 1}`,
  }));
  const list = await makeViewModel({ getTcgs: async () => tcgs }).execute(['games']);
  assert.match(list, /Game 1 — `game-1`/);
  assert.match(list, /Game 21 — `game-21`/);
  assert.match(list, /Sumber: API TCG \(TCGplayer\)/);
});

test('shows sets, codes, and release dates for normalized TCG slugs', async () => {
  const requested: string[] = [];
  const viewModel = makeViewModel({
    getSets: async (tcg) => {
      requested.push(tcg);
      return sets;
    },
  });

  const result = await viewModel.execute(['sets', 'one-piece']);
  assert.deepEqual(requested, ['one-piece']);
  assert.match(result, /Pillars of Strength \(OP03\) — 2023-06-30/);
});

test('searches by TCG alias, official slug, and across all games', async () => {
  const queries: Array<{ tcg?: string; query: string; type?: 'card' | 'sealed' }> = [];
  const viewModel = makeViewModel({
    getTcgs: async () => [{ name: 'Custom TCG', slug: 'custom-game' }],
    searchProducts: async (params) => {
      queries.push(params);
      return products;
    },
  });

  const aliasResult = await viewModel.execute(['op', 'OP03-070']);
  const officialSlugResult = await viewModel.execute(['custom-game', 'Luffy']);
  const globalResult = await viewModel.execute(['search', 'Luffy']);

  assert.deepEqual(queries, [
    { tcg: 'one-piece', query: 'OP03-070' },
    { tcg: 'custom-game', query: 'Luffy' },
    { query: 'Luffy' },
  ]);
  assert.match(aliasResult, /Monkey D\. Luffy/);
  assert.match(aliasResult, /Market \$1\.40 \| Low–High \$1\.10–\$2\.00/);
  assert.match(aliasResult, /\.tcg detail <id>/);
  assert.match(officialSlugResult, /Custom TCG|Luffy/);
  assert.match(globalResult, /Sumber: API TCG \(TCGplayer\)/);
});

test('formats detail attributes, cleans light HTML, printings, and image links', async () => {
  const viewModel = makeViewModel();
  const commandResult = await viewModel.handleCommandResult(['detail', '253325']);
  const result = commandResult.text;

  assert.equal(commandResult.imageUrl, 'https://cards.example/luffy.jpg');
  assert.match(result, /Normal \| Market \$2\.00/);
  assert.match(result, /Foil \| Market \$6\.00/);
  assert.match(result, /Teks: Rush\nWhen played/);
  assert.match(result, /Ilustrator: Eiichiro Oda/);
  assert.match(result, /Color: Red/);
  assert.match(result, /Level: 5/);
  assert.match(result, /https:\/\/cards\.example\/luffy\.jpg/);
  assert.match(result, /Sumber: API TCG \(TCGplayer\)/);

  const silhouette = await makeViewModel({
    getProductDetail: async () => ({ ...detail, isSilhouette: true }),
  });
  const silhouetteResult = await silhouette.handleCommandResult(['id', '253325']);
  assert.match(silhouetteResult.text, /gambar placeholder/);
  assert.equal(silhouetteResult.imageUrl, undefined);
  assert.doesNotMatch(silhouetteResult.text, /cards\.example/);

  assert.equal(await viewModel.handleCommand(['detail', '253325']), result);
  assert.equal(await viewModel.execute(['detail', '253325']), result);
});

test('only returns image URLs for detail commands', async () => {
  const viewModel = makeViewModel();

  assert.equal((await viewModel.handleCommandResult(['search', 'luffy'])).imageUrl, undefined);
  assert.equal((await viewModel.handleCommandResult(['history', '253325'])).imageUrl, undefined);
});

test('formats recent price history and handles empty data', async () => {
  const result = await makeViewModel().execute(['harga', '253325']);
  assert.match(result, /2026-12-11 \| Normal \| Market \$1\.50 \| Mid \$1\.60/);
  assert.match(result, /Sumber: API TCG \(TCGplayer\)/);

  const empty = await makeViewModel({
    getPriceHistory: async () => [],
    searchProducts: async () => [],
  });
  assert.match(await empty.execute(['history', '1']), /Riwayat harga harian tidak tersedia/);
  assert.match(await empty.execute(['search', 'no-card']), /Tidak ada kartu\/produk/);
});

test('returns user-facing messages for API key, authorization, not-found, and quota errors', async () => {
  const cases: Array<[TcgServiceError, string[]]> = [
    [new TcgServiceError('missing-api-key', 'APITCG_API_KEY belum diisi.'), ['list']],
    [new TcgServiceError('unauthorized', 'APITCG_API_KEY tidak valid.'), ['list']],
    [new TcgServiceError('not-found', 'Produk tidak ditemukan.'), ['detail', '123']],
    [new TcgServiceError('rate-limit', 'Kuota request tercapai.'), ['sets', 'pokemon']],
  ];

  for (const [error, args] of cases) {
    const viewModel = makeViewModel({
      getTcgs: async () => { throw error; },
      getProductDetail: async () => { throw error; },
      getSets: async () => { throw error; },
    });
    assert.match(await viewModel.execute(args), new RegExp(error.message.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
});
