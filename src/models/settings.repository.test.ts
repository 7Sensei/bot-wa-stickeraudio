import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Sequelize } from 'sequelize';
import { SequelizeSettingsRepository } from './settings.repository.js';

test('settings persist across SQLite repository reconnects', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'bot-settings-'));
  const databasePath = path.join(directory, 'settings.db');
  const repository = new SequelizeSettingsRepository();
  const reopenedRepository = new SequelizeSettingsRepository();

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

test('Sequelize opens existing settings schema without losing stored values', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'legacy-settings-'));
  const databasePath = path.join(directory, 'settings.db');
  const legacyDatabase = new Sequelize({
    dialect: 'sqlite',
    storage: databasePath,
    logging: false,
  });
  const repository = new SequelizeSettingsRepository();
  let legacyDatabaseClosed = false;

  t.after(async () => {
    await repository.close();
    if (!legacyDatabaseClosed) await legacyDatabase.close();
    await rm(directory, { recursive: true, force: true });
  });

  await legacyDatabase.query(`
    CREATE TABLE users (
      jid TEXT PRIMARY KEY,
      banned INTEGER NOT NULL DEFAULT 0,
      moderator INTEGER NOT NULL DEFAULT 0
    )
  `);
  await legacyDatabase.query(`
    CREATE TABLE groups (
      group_id TEXT PRIMARY KEY,
      welcome_enabled INTEGER NOT NULL DEFAULT 0
    )
  `);
  await legacyDatabase.query(`
    CREATE TABLE system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )
  `);
  await legacyDatabase.query(
    'INSERT INTO users (jid, banned, moderator) VALUES (:jid, 1, 1)',
    { replacements: { jid: '6283333333333@s.whatsapp.net' } }
  );
  await legacyDatabase.query(
    'INSERT INTO groups (group_id, welcome_enabled) VALUES (:groupId, 1)',
    { replacements: { groupId: 'legacy-group@g.us' } }
  );
  await legacyDatabase.query(
    "INSERT INTO system_settings (key, value) VALUES ('mode', 'private')"
  );
  await legacyDatabase.close();
  legacyDatabaseClosed = true;

  await repository.connect(databasePath);
  assert.equal(await repository.isBanned('6283333333333'), true);
  assert.equal(await repository.isModerator('6283333333333'), true);
  assert.equal(await repository.isWelcomeEnabled('legacy-group@g.us'), true);
  assert.equal(await repository.getMode(), 'private');
});
