import assert from 'node:assert/strict';
import test from 'node:test';
import type { ParsedCommand } from '../utils/message-extractor.js';
import {
  GroupViewModel,
  type GroupActions,
  type GroupMetadata,
  type GroupSetting,
  type ParticipantAction,
} from './group.vm.js';

class MockGroupActions implements GroupActions {
  setting?: GroupSetting;
  participants: string[] = [];
  participantAction?: ParticipantAction;
  inviteCode?: string;
  deletedMessage?: string;
  acceptedCode?: string;

  async getGroupMetadata(): Promise<GroupMetadata> {
    return {
      subject: 'Test Group',
      participants: [{ id: '6281111111111@s.whatsapp.net', admin: 'admin' }],
    };
  }
  async updateGroupSetting(_groupId: string, setting: GroupSetting): Promise<void> {
    this.setting = setting;
  }
  async updateGroupSubject(): Promise<void> {}
  async updateGroupDescription(): Promise<void> {}
  async getGroupInviteCode(): Promise<string | undefined> {
    return 'abcdefghijklmnopqrstuv';
  }
  async revokeGroupInvite(): Promise<string | undefined> {
    return 'zyxwvutsrqponmlkjihgfe';
  }
  async acceptGroupInvite(code: string): Promise<string | undefined> {
    this.acceptedCode = code;
    return '12345@g.us';
  }
  async updateGroupParticipants(
    _groupId: string,
    participants: string[],
    action: ParticipantAction
  ): Promise<Array<{ status: string; jid: string | undefined }>> {
    this.participants = participants;
    this.participantAction = action;
    return participants.map((jid) => ({ status: '200', jid }));
  }
  async deleteGroupMessage(_groupId: string, messageId: string): Promise<void> {
    this.deletedMessage = messageId;
  }
  isBotJid(jid: string): boolean {
    return jid === '6289999999999@s.whatsapp.net';
  }
}

function context(overrides: Partial<ParsedCommand> = {}): ParsedCommand {
  return {
    chatId: '12345@g.us',
    senderId: '6281111111111@s.whatsapp.net',
    messageId: 'message',
    command: '',
    args: [],
    rawText: '',
    isGroup: true,
    isGroupAdmin: true,
    isBotAdmin: true,
    ...overrides,
  };
}

test('group setting commands require both admin roles and apply the requested setting', async () => {
  const actions = new MockGroupActions();
  const viewModel = new GroupViewModel(actions);

  assert.match(
    (await viewModel.handle(context({ command: 'gc-close', isBotAdmin: false }))) || '',
    /Bot harus menjadi admin/
  );
  assert.equal(actions.setting, undefined);

  assert.match(
    (await viewModel.handle(context({ command: 'gc-close', isGroupAdmin: false }))) || '',
    /Hanya admin grup/
  );
  assert.equal(actions.setting, undefined);

  assert.equal(
    await viewModel.handle(context({ command: 'gc-close' })),
    '🔒 Grup ditutup. Hanya admin yang dapat mengirim pesan.'
  );
  assert.equal(actions.setting, 'announcement');
});

test('participant actions normalize targets and reject the bot account', async () => {
  const actions = new MockGroupActions();
  const viewModel = new GroupViewModel(actions);

  assert.match(
    (await viewModel.handle(context({
      command: 'kick',
      mentionedJids: ['6289999999999@s.whatsapp.net'],
    }))) || '',
    /tidak dapat menargetkan/
  );
  assert.deepEqual(actions.participants, []);

  assert.match(
    (await viewModel.handle(context({ command: 'promote', args: ['+62 812-3456-7890'] }))) || '',
    /Berhasil menjalankan aksi/
  );
  assert.deepEqual(actions.participants, ['6281234567890@s.whatsapp.net']);
  assert.equal(actions.participantAction, 'promote');
});

test('joining is owner-only and invite links are parsed before use', async () => {
  const actions = new MockGroupActions();
  const viewModel = new GroupViewModel(actions);

  assert.match(
    (await viewModel.handle(context({
      command: 'join',
      isGroup: false,
      isOwner: false,
      args: ['https://chat.whatsapp.com/abcdefghijklmnopqrstuv'],
    }))) || '',
    /Hanya owner/
  );
  assert.equal(actions.acceptedCode, undefined);
  assert.match(
    (await viewModel.handle(context({
      command: 'join',
      isGroup: false,
      isOwner: true,
      args: ['https://evilchat.whatsapp.com/abcdefghijklmnopqrstuv'],
    }))) || '',
    /tautan undangan/
  );
  assert.equal(actions.acceptedCode, undefined);

  assert.match(
    (await viewModel.handle(context({
      command: 'join',
      isGroup: false,
      isOwner: true,
      args: ['https://chat.whatsapp.com/abcdefghijklmnopqrstuv'],
    }))) || '',
    /berhasil bergabung/
  );
  assert.equal(actions.acceptedCode, 'abcdefghijklmnopqrstuv');
});

test('delete command requires a quoted message', async () => {
  const actions = new MockGroupActions();
  const viewModel = new GroupViewModel(actions);

  assert.match(
    (await viewModel.handle(context({ command: 'del' }))) || '',
    /Balas pesan/
  );
  assert.equal(actions.deletedMessage, undefined);

  await viewModel.handle(context({ command: 'del', quotedMessageId: 'quoted-id' }));
  assert.equal(actions.deletedMessage, 'quoted-id');
});
