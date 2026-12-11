import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeTcgSlug, TcgService, TcgServiceError } from './tcg.service.js';

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status });
}

const product = {
  _id: 253325,
  name: 'Monkey D. Luffy',
  code: 'OP03-070',
  type: 'Character',
  tcg: { name: 'One Piece Card Game' },
  set: { name: 'Pillars of Strength' },
  markets: {
    tcgplayer: {
      prices: {
        Normal: { low: 1.1, mid: 1.5, high: 2, market: 1.4 },
      },
    },
  },
  images: [{ large: 'https://cards.example/luffy-large.jpg', medium: 'https://cards.example/luffy.jpg' }],
};

test('normalizes popular TCG aliases and preserves official slugs', () => {
  assert.equal(normalizeTcgSlug('op'), 'one-piece');
  assert.equal(normalizeTcgSlug('onepiece'), 'one-piece');
  assert.equal(normalizeTcgSlug('pkmn'), 'pokemon');
  assert.equal(normalizeTcgSlug('ygo'), 'yugioh');
  assert.equal(normalizeTcgSlug('mtg'), 'magic');
  assert.equal(normalizeTcgSlug('naruto'), 'naruto-card-game');
  assert.equal(normalizeTcgSlug('dbs'), 'dragon-ball-super-fusion-world');
  assert.equal(normalizeTcgSlug('fab'), 'flesh-and-blood');
  assert.equal(normalizeTcgSlug('cardfight-vanguard'), 'cardfight-vanguard');
  assert.equal(normalizeTcgSlug('constructor'), 'constructor');
  assert.equal(normalizeTcgSlug('bad slug!'), null);
});

test('fetches all TCGs and sets with the API key and caches results for six hours', async () => {
  let now = 0;
  const requests: string[] = [];
  const service = new TcgService({
    apiKey: 'test-key',
    now: () => now,
    fetcher: async (input, init) => {
      const url = new URL(String(input));
      requests.push(url.toString());
      assert.equal(new Headers(init?.headers).get('x-api-key'), 'test-key');
      if (url.pathname === '/api/tcgs') {
        return jsonResponse({
          tcgs: Array.from({ length: 21 }, (_, index) => ({
            _id: `tcg-${index}`,
            name: `Game ${index + 1}`,
          })),
        });
      }
      return jsonResponse({
        sets: [{
          _id: 'op03',
          name: 'Pillars of Strength',
          code: 'OP03',
          release_date: '2023-06-30',
        }],
      });
    },
  });

  const tcgs = await service.getTcgs();
  assert.equal(tcgs.length, 21);
  assert.deepEqual(tcgs[0], { name: 'Game 1', slug: 'tcg-0' });
  assert.equal(await service.getTcgs(), tcgs);
  const sets = await service.getSets('op');
  assert.deepEqual(sets, [{
    id: 'op03',
    name: 'Pillars of Strength',
    code: 'OP03',
    releaseDate: '2023-06-30',
  }]);
  assert.equal(await service.getSets('one-piece'), sets);
  assert.equal(requests.length, 2);
  assert.ok(requests.some((url) => new URL(url).pathname === '/api/one-piece/sets'));

  now += 6 * 60 * 60 * 1000 + 1;
  await service.getTcgs();
  await service.getSets('one-piece');
  assert.equal(requests.length, 4);
});

test('searches by exact card code or name and normalizes TCG aliases', async () => {
  const urls: URL[] = [];
  const service = new TcgService({
    apiKey: 'test-key',
    fetcher: async (input) => {
      urls.push(new URL(String(input)));
      return jsonResponse({ products: [product] });
    },
  });

  const codeResult = await service.searchProducts({ tcg: 'op', query: 'OP03-070', type: 'card' });
  const nameResult = await service.searchProducts({ tcg: 'onepiece', query: 'Luffy' });

  assert.equal(codeResult[0]?.id, '253325');
  assert.equal(codeResult[0]?.prices[0]?.market, 1.4);
  assert.equal(codeResult[0]?.imageUrl, 'https://cards.example/luffy-large.jpg');
  assert.equal(urls[0]?.pathname, '/api/products');
  assert.equal(urls[0]?.searchParams.get('code'), 'OP03-070');
  assert.equal(urls[0]?.searchParams.get('name'), null);
  assert.equal(urls[0]?.searchParams.get('tcg'), 'one-piece');
  assert.equal(urls[0]?.searchParams.get('type'), 'card');
  assert.equal(urls[1]?.searchParams.get('name'), 'Luffy');
  assert.equal(urls[1]?.searchParams.get('limit'), '5');
  assert.equal(urls[1]?.searchParams.get('tcg'), 'one-piece');
  assert.equal(nameResult[0]?.tcgName, 'One Piece Card Game');
});

test('parses detail printings, attributes, image silhouette, and latest history', async () => {
  const requests: string[] = [];
  const service = new TcgService({
    apiKey: 'test-key',
    fetcher: async (input) => {
      const url = new URL(String(input));
      requests.push(url.pathname);
      if (url.pathname.endsWith('/products/253325')) {
        return jsonResponse({
          product: {
            ...product,
            attributes: {
              Description: '<b>Rush</b><br><i>When played</i>',
              Artist: 'Akira Toriyama',
              Level: '5',
            },
            images: [{ large: 'https://api.apitcg.com/api/silhouettes/card.png' }],
            markets: {
              tcgplayer: {
                printings: {
                  Normal: { low: 1, mid: 2, high: 3, market: 2.2 },
                  Foil: { low: 5, mid: 6, high: 7, market: 6.2 },
                },
              },
            },
          },
        });
      }
      return jsonResponse(Array.from({ length: 12 }, (_, index) => ({
        date: `2026-12-${String(index + 1).padStart(2, '0')}`,
        printing: 'Normal',
        market: index + 1,
        mid: index + 1.1,
      })));
    },
  });

  const detail = await service.getProductDetail(253325);
  const history = await service.getPriceHistory('253325');

  assert.equal(detail.prices.length, 2);
  assert.equal(detail.prices[1]?.printing, 'Foil');
  assert.equal(detail.attributes.Description, '<b>Rush</b><br><i>When played</i>');
  assert.equal(detail.isSilhouette, true);
  assert.equal(history.length, 10);
  assert.equal(history[0]?.date, '2026-12-03');
  assert.equal(history[9]?.market, 12);
  assert.ok(requests.some((path) => path === '/api/products/253325'));
  assert.ok(requests.some((path) => path === '/api/history-prices/253325'));
});

test('caches search, detail, and price-history endpoints for six hours', async () => {
  let now = 0;
  const requests = new Map<string, number>();
  const service = new TcgService({
    apiKey: 'test-key',
    now: () => now,
    fetcher: async (input) => {
      const url = new URL(String(input));
      requests.set(url.pathname, (requests.get(url.pathname) || 0) + 1);
      if (url.pathname === '/api/products') return jsonResponse({ products: [product] });
      if (url.pathname === '/api/products/253325') return jsonResponse(product);
      return jsonResponse([{ date: '2026-12-11', printing: 'Normal', market: 1, mid: 1.1 }]);
    },
  });

  await service.searchProducts({ query: 'Luffy' });
  await service.searchProducts({ query: 'Luffy' });
  await service.getProductDetail('253325');
  await service.getProductDetail('253325');
  await service.getPriceHistory('253325');
  await service.getPriceHistory('253325');
  assert.deepEqual([...requests.values()], [1, 1, 1]);

  now += 6 * 60 * 60 * 1000 + 1;
  await service.searchProducts({ query: 'Luffy' });
  await service.getProductDetail('253325');
  await service.getPriceHistory('253325');
  assert.deepEqual([...requests.values()], [2, 2, 2]);
});

test('reports missing keys, unauthorized keys, missing products, and rate limits', async () => {
  const noKey = new TcgService({ apiKey: '', fetcher: async () => jsonResponse([]) });
  await assert.rejects(
    () => noKey.getTcgs(),
    (error: unknown) => error instanceof TcgServiceError && error.code === 'missing-api-key'
  );

  for (const [status, code, message] of [
    [401, 'unauthorized', 'APITCG_API_KEY tidak valid'],
    [404, 'not-found', 'tidak ditemukan'],
    [429, 'rate-limit', '1.000 request/bulan'],
  ] as const) {
    const service = new TcgService({
      apiKey: 'bad-key',
      fetcher: async () => new Response(null, { status }),
    });
    await assert.rejects(
      () => service.getProductDetail('253325'),
      (error: unknown) => error instanceof TcgServiceError &&
        error.code === code && error.message.includes(message)
    );
  }
});

test('marks silhouette images without treating their URL as a card image', async () => {
  const service = new TcgService({
    apiKey: 'test-key',
    fetcher: async () => jsonResponse({ products: [{
      ...product,
      images: [{ large: 'https://api.apitcg.com/api/silhouettes/card.png' }],
    }] }),
  });

  const [result] = await service.searchProducts({ query: 'Luffy' });
  assert.equal(result?.isSilhouette, true);
});
