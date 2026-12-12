import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AutoSholatStore, type PrayerTimezone } from '../models/auto-sholat.store.js';
import type { IslamService } from '../models/islam.service.js';
import type { ParsedCommand } from '../utils/message-extractor.js';
import { AutoSholatViewModel } from './auto-sholat.vm.js';

type Service = Pick<IslamService, 'searchCities' | 'getSholatToday'>;

const groupJid = '120363000000000001@g.us';
const baseContext: ParsedCommand = {
  chatId: groupJid,
  senderId: '6281111111111@s.whatsapp.net',
  messageId: 'message-id',
  command: 'autosholat',
  args: [],
  rawText: '.autosholat',
  isGroup: true,
};

const schedule = {
  imsak: '04:10',
  subuh: '04:20',
  dzuhur: '12:00',
  ashar: '15:15',
  maghrib: '17:50',
  isya: '19:00',
};

function createService(
  overrides: Partial<Service> = {}
): Service {
  return {
    searchCities: async () => [{ id: 'eda80a3d5b344bc40f3bc04f65b7a357', name: 'Kudus' }],
    getSholatToday: async () => ({
      kabko: 'Kabupaten Kudus',
      prov: 'Jawa Tengah',
      jadwal: { ...schedule },
    }),
    ...overrides,
  };
}

async function createFixture(t: test.TestContext) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'auto-sholat-vm-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const store = new AutoSholatStore(path.join(directory, 'autosholat.json'));
  return { directory, store };
}

function createVM(
  service: Service,
  store: AutoSholatStore,
  now: Date = new Date('2026-12-12T03:00:00.000Z')
): AutoSholatViewModel {
  return new AutoSholatViewModel(service, store, undefined, () => now);
}

function subscription(
  group: string,
  timezone: PrayerTimezone,
  cityName = 'Kudus',
  includeImsak = false
) {
  return {
    groupJid: group,
    cityId: 'eda80a3d5b344bc40f3bc04f65b7a357',
    cityName,
    province: 'Jawa Tengah',
    timezone,
    enabled: true,
    includeImsak,
  };
}

test('shows help and activates a group subscription with city, timezone, and imsak option', async (t) => {
  const { store } = await createFixture(t);
  const calls: unknown[][] = [];
  const vm = createVM(createService({
    searchCities: async (query) => {
      assert.equal(query, 'Kudus');
      return [
        { id: 'city-1', name: 'Kota Kudus' },
        { id: 'city-2', name: 'Kudus' },
      ];
    },
    getSholatToday: async (cityId, timezone) => {
      calls.push([cityId, timezone]);
      return {
        kabko: 'Kabupaten Kudus',
        prov: 'Jawa Tengah',
        jadwal: { ...schedule },
      };
    },
  }), store);

  assert.match(await vm.handleCommand({ ...baseContext, args: ['help'] }), /Pengingat Sholat Otomatis/);
  const reply = await vm.handleCommand({
    ...baseContext,
    isGroupAdmin: true,
    args: ['on', 'Kudus', 'wita', 'imsak'],
  });
  assert.match(reply, /Kabupaten Kudus, Jawa Tengah/);
  assert.match(reply, /WITA \(termasuk Imsak\)/);
  assert.match(reply, /Subuh: 04:20/);
  assert.match(reply, /Sumber: MyQuran API v3/);
  assert.deepEqual(calls, [['city-2', 'Asia/Makassar']]);

  const saved = await store.getSubscription(groupJid);
  assert.equal(saved?.cityId, 'city-2');
  assert.equal(saved?.includeImsak, true);
});

test('rejects private and unauthorized activation without calling the API', async (t) => {
  const { store } = await createFixture(t);
  let requests = 0;
  const vm = createVM(createService({
    searchCities: async () => {
      requests += 1;
      return [];
    },
  }), store);

  const privateReply = await vm.handleCommand({
    ...baseContext,
    chatId: '6281111111111@s.whatsapp.net',
    isGroup: false,
    args: ['on', 'Kudus'],
  });
  assert.match(privateReply, /hanya dapat digunakan di dalam grup/i);

  const unauthorizedReply = await vm.handleCommand({
    ...baseContext,
    isGroupAdmin: false,
    isOwner: false,
    args: ['on', 'Kudus'],
  });
  assert.match(unauthorizedReply, /admin grup atau owner/i);
  assert.equal(requests, 0);
});

test('does not save a subscription when today’s prayer schedule is incomplete', async (t) => {
  const { store } = await createFixture(t);
  const vm = createVM(createService({
    getSholatToday: async () => ({ kabko: 'Kudus', jadwal: { subuh: '04:20' } }),
  }), store);
  const result = await vm.handleCommand({
    ...baseContext,
    isGroupAdmin: true,
    args: ['on', 'Kudus'],
  });
  assert.match(result, /Jadwal hari ini belum lengkap/);
  assert.equal(await store.getSubscription(groupJid), null);
});

test('reports status and test reminder, then disables the group subscription', async (t) => {
  const { store } = await createFixture(t);
  await store.upsertSubscription(subscription(groupJid, 'Asia/Jakarta'));
  const vm = createVM(createService(), store);
  const adminContext = { ...baseContext, isGroupAdmin: true };

  const status = await vm.handleCommand({ ...adminContext, args: ['status'] });
  assert.match(status, /Aktif — \*Kudus, Jawa Tengah\* \(WIB\)/);
  assert.match(status, /Waktu berikutnya: Dzuhur pukul 12:00/);
  assert.match(status, /Maghrib: 17:50/);

  const simulation = await vm.handleCommand({ ...adminContext, args: ['test'] });
  assert.match(simulation, /Simulasi pengingat jadwal sholat/);
  assert.match(simulation, /Dzuhur/);
  assert.match(simulation, /Sumber: MyQuran API v3/);

  const disabled = await vm.handleCommand({ ...adminContext, args: ['off'] });
  assert.match(disabled, /dinonaktifkan/);
  assert.equal((await store.getSubscription(groupJid))?.enabled, false);
});

test('requires a group for status and limits private subscription listing to owners', async (t) => {
  const { store } = await createFixture(t);
  await store.upsertSubscription(subscription(groupJid, 'Asia/Jakarta'));
  const vm = createVM(createService(), store);

  const privateStatus = await vm.handleCommand({
    ...baseContext,
    chatId: '6281111111111@s.whatsapp.net',
    args: ['status'],
  });
  assert.match(privateStatus, /hanya dapat digunakan di dalam grup/i);

  const deniedList = await vm.handleCommand({
    ...baseContext,
    chatId: '6281111111111@s.whatsapp.net',
    args: ['list'],
  });
  assert.match(deniedList, /hanya dapat dilihat oleh owner/i);

  const ownerList = await vm.handleCommand({
    ...baseContext,
    chatId: '6281111111111@s.whatsapp.net',
    isOwner: true,
    args: ['list'],
  });
  assert.match(ownerList, /Kudus.*WIB.*120363000000000001@g\.us/);

  const compactGroupList = await vm.handleCommand({ ...baseContext, args: ['list'] });
  assert.match(compactGroupList, /Ada 1 grup/);
  assert.doesNotMatch(compactGroupList, /120363000000000001@g\.us/);
});

test('matches prayer times in WIB, WITA, and WIT and includes the full schedule at Subuh', async (t) => {
  const { store } = await createFixture(t);
  const subscriptions = [
    subscription('group-wib@g.us', 'Asia/Jakarta', 'Kudus'),
    subscription('group-wita@g.us', 'Asia/Makassar', 'Makassar'),
    subscription('group-wit@g.us', 'Asia/Jayapura', 'Jayapura'),
  ];
  await Promise.all(subscriptions.map((entry) => store.upsertSubscription(entry)));
  const vm = createVM(createService({
    getSholatToday: async (_cityId, timezone) => {
      const localTime = {
        'Asia/Jakarta': { ...schedule, subuh: '10:00' },
        'Asia/Makassar': { ...schedule, dzuhur: '11:00' },
        'Asia/Jayapura': { ...schedule, ashar: '12:00' },
      }[timezone as PrayerTimezone];
      return { jadwal: localTime };
    },
  }), store);

  const first = await vm.checkDueNotifications(new Date('2026-12-12T03:00:00.000Z'));
  assert.deepEqual(first.map(({ jid }) => jid).sort(), [
    'group-wib@g.us',
    'group-wit@g.us',
    'group-wita@g.us',
  ]);
  const subuh = first.find(({ jid }) => jid === 'group-wib@g.us')?.text || '';
  assert.match(subuh, /Jadwal sholat hari ini/);
  assert.match(subuh, /Dzuhur: 12:00/);
  assert.match(subuh, /Sumber: MyQuran API v3/);
  assert.equal((await vm.checkDueNotifications(new Date('2026-12-12T03:00:00.000Z'))).length, 0);
});

test('sends an Imsak reminder only when the subscription opts in', async (t) => {
  const { store } = await createFixture(t);
  await store.upsertSubscription(subscription('group-yes@g.us', 'Asia/Jakarta', 'Kudus', true));
  await store.upsertSubscription(subscription('group-no@g.us', 'Asia/Jakarta', 'Kudus', false));
  const vm = createVM(createService({
    getSholatToday: async () => ({
      jadwal: { imsak: '10:00', subuh: '10:05', dzuhur: '12:00' },
    }),
  }), store);

  const result = await vm.checkDueNotifications(new Date('2026-12-12T03:00:00.000Z'));
  assert.deepEqual(result.map(({ jid }) => jid), ['group-yes@g.us']);
  assert.match(result[0]!.text, /Waktunya Imsak/);
});
