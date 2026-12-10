import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { SQLiteSettingsRepository } from './settings.repository.js';

test('settings persist across SQLite repository reconnects', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'bot-settings-'));
  const databasePath = path.join(directory, 'settings.db');
  const repository = new SQLiteSettingsRepository();
  const reopenedRepository = new SQLiteSettingsRepository();

  t.after(async () => {
    await repository.close();
    await reopenedRepository.close();
    await rm(directory, { recursive: true, force: true });
  });

  await repository.connect(databasePath);
  await repository.setBanned('6283333333333', true);
  await repository.setModerator('6283333333333@s.whatsapp.net', true);
  await repository.setMode('private');
  await repository.setWelcomeEnabled('group@g.us', true);
  await repository.close();

  await reopenedRepository.connect(databasePath);
  assert.equal(await reopenedRepository.isBanned('6283333333333@s.whatsapp.net'), true);
  assert.equal(await reopenedRepository.isModerator('6283333333333'), true);
  assert.equal(await reopenedRepository.getMode(), 'private');
  assert.equal(await reopenedRepository.isWelcomeEnabled('group@g.us'), true);
});
